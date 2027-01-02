import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { dbAll, dbGet, dbRun } from '../db/adapter';
import { audit, fail, type Access } from '../platform/auth';
import { deriveUsername, getUserAvatarProfiles } from '../platform/profile-avatar';
import {
  getMemberAccessOverride,
  getWorkspaceMemberOverrides,
  memberCanUseApp,
  resolveWorkspaceUsernames,
} from '../platform/member-access';
import { all, change, create, get } from '../operations/store';
import { financialSnapshot } from '../operations/intelligence';
import { notify } from '../operations/automation';
import { authorize, insert, read, update as updateErp, visible } from './store';
import { calendarEvents } from '../apps/phase3';
import { workProjects } from './work';
import { getAgentPolicy, runAgent } from '../agent/engine';
import { runPythonAgent } from '../agent/python-bridge';

async function ensureChatAccess(a: Access, write = false): Promise<string> {
  if (a.api) return fail(403, 'Human workspace session required for team chat');
  const m = await dbGet('SELECT role FROM ac_memberships WHERE org_id=? AND user_id=?', [
    a.org,
    a.actor,
  ]);
  if (!m) return fail(403, 'Current workspace membership required');
  if (write && m.role === 'viewer') return fail(403, 'Write permission required to post in chat');
  return String(m.role);
}

export const workChannelCreateInput = z
  .object({
    name: z.string().trim().min(2).max(50),
    category: z.string().trim().min(2).max(32).default('DISCUSSIONS'),
    topic: z.string().trim().max(300).default(''),
    icon: z
      .enum(['hash', 'megaphone', 'book', 'lifebuoy', 'bolt', 'grid', 'layers', 'users'])
      .default('hash'),
  })
  .strict();

export const workChannelUpdateInput = z
  .object({
    name: z.string().trim().min(2).max(50).optional(),
    category: z.string().trim().min(2).max(32).optional(),
    topic: z.string().trim().max(300).optional(),
    icon: z
      .enum(['hash', 'megaphone', 'book', 'lifebuoy', 'bolt', 'grid', 'layers', 'users'])
      .optional(),
  })
  .strict();

export const workChannelAttachmentInput = z
  .object({
    name: z.string().trim().min(1).max(160),
    mime: z.string().trim().min(3).max(80),
    size_bytes: z.number().int().min(0).max(700_000),
    data_url: z
      .string()
      .max(950_000)
      .refine(
        (v) =>
          v.startsWith('data:image/') ||
          v.startsWith('data:application/pdf') ||
          v.startsWith('data:text/') ||
          v.startsWith('https://'),
        'Unsupported attachment URL scheme',
      ),
  })
  .strict();

export const workChannelMessageInput = z
  .object({
    body: z.string().trim().min(1).max(6000),
    reply_to: z.string().uuid().nullable().default(null),
    mentions: z.array(z.string().uuid()).max(30).default([]),
    attachments: z.array(workChannelAttachmentInput).max(4).default([]),
    currency: z.enum(['KES', 'USD', 'EUR', 'GBP', 'UGX', 'TZS', 'RWF']).default('KES'),
  })
  .strict();

const DEFAULT_CHANNELS: {
  slug: string;
  name: string;
  category: string;
  topic: string;
  icon: string;
  position: number;
}[] = [
  {
    slug: 'announcements',
    name: 'announcements',
    category: 'INFO',
    topic: 'Company-wide updates, launches, and leadership notices.',
    icon: 'megaphone',
    position: 1,
  },
  {
    slug: 'workspace-guidelines',
    name: 'workspace-guidelines',
    category: 'INFO',
    topic: 'Team communication standards, working hours, and agent collaboration tips.',
    icon: 'book',
    position: 2,
  },
  {
    slug: 'faq-resources',
    name: 'faq-resources',
    category: 'INFO',
    topic: 'Common operational questions, playbooks, and quick answers.',
    icon: 'lifebuoy',
    position: 3,
  },
  {
    slug: 'general',
    name: 'general',
    category: 'DISCUSSIONS',
    topic: 'Team-wide conversation, coordination, and daily check-ins.',
    icon: 'hash',
    position: 4,
  },
  {
    slug: 'general-questions',
    name: 'general-questions',
    category: 'DISCUSSIONS',
    topic: 'Ask operational questions or mention the workspace agent for instant answers.',
    icon: 'bolt',
    position: 5,
  },
  {
    slug: 'project-updates',
    name: 'project-updates',
    category: 'DISCUSSIONS',
    topic: 'Progress highlights, blockers, and milestones across Work projects.',
    icon: 'grid',
    position: 6,
  },
  {
    slug: 'feedback',
    name: 'feedback',
    category: 'DISCUSSIONS',
    topic: 'Share ideas, workflow improvements, and team feedback.',
    icon: 'layers',
    position: 7,
  },
];

function slugifyChannel(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug.length >= 2 ? slug : 'channel-' + Date.now().toString().slice(-4);
}

async function ensureDefaultChannels(a: Access) {
  const existing = await all(a, 'work_channel');
  if (existing.length > 0) return existing;

  const created = [];
  for (const ch of DEFAULT_CHANNELS) {
    const row = await create(a, 'work_channel', {
      slug: ch.slug,
      name: ch.name,
      category: ch.category,
      topic: ch.topic,
      icon: ch.icon,
      position: ch.position,
      created_by: a.actor,
    });
    created.push(row);
  }
  return created;
}

async function loadWorkspaceMembersWithAvatars(orgId: string, agentHandle?: string) {
  const [rows, overrides] = await Promise.all([
    dbAll(
      'SELECT u.id, u.email, m.role, p.display_name FROM ac_memberships m JOIN ac_users u ON u.id=m.user_id LEFT JOIN ac_profiles p ON p.user_id=u.id WHERE m.org_id=? ORDER BY u.email',
      [orgId],
    ),
    getWorkspaceMemberOverrides(orgId),
  ]);
  const avatarMap = await getUserAvatarProfiles(rows.map((r: any) => String(r.id)));
  const usernameMap = resolveWorkspaceUsernames(
    rows.map((r: any) => ({
      id: String(r.id),
      email: String(r.email || ''),
      display_name: String(r.display_name || ''),
    })),
    overrides,
    avatarMap,
    agentHandle,
  );
  return rows.map((r: any) => {
    const uid = String(r.id);
    const extra = avatarMap.get(uid);
    const displayName = String(r.display_name || r.email?.split('@')[0] || 'Member');
    return {
      id: uid,
      email: String(r.email || ''),
      role: String(r.role || 'member'),
      display_name: displayName,
      username: usernameMap.get(uid) || deriveUsername(displayName, r.email),
      avatar_url: extra?.avatar_url || '',
    };
  });
}

async function buildProjectChannels(a: Access, countsByChannel: Map<string, number>) {
  const projects = await visible(a, 'work_project');
  const projectIds = projects.slice(0, 100).map((p) => p.id);
  const erpMsgCounts = projectIds.length
    ? await dbAll(
        "SELECT root_id, COUNT(*) AS total FROM ac_erp_objects WHERE org_id=? AND environment=? AND kind='work_message' AND root_id IN (" +
          projectIds.map(() => '?').join(',') +
          ') GROUP BY root_id',
        [a.org, a.environment, ...projectIds],
      )
    : [];
  const erpCountMap = new Map(erpMsgCounts.map((r: any) => [String(r.root_id), Number(r.total || 0)]));

  return projects.slice(0, 100).map((p, idx) => {
    const cid = 'project:' + p.id;
    const slug = slugifyChannel(p.data?.name || 'project');
    const totalCount = (erpCountMap.get(p.id) || 0) + (countsByChannel.get(cid) || 0);
    return {
      id: cid,
      project_id: p.id,
      slug,
      name: slug,
      category: 'PROJECTS',
      topic: p.data?.description || `Project channel for ${p.data?.name || 'Work project'}.`,
      icon: 'grid',
      message_count: totalCount,
      position: 100 + idx,
      created_at: p.created_at,
    };
  });
}

export async function listWorkChannels(a: Access) {
  await ensureChatAccess(a, false);
  const policy = await getAgentPolicy(a);
  const [channels, allMessages, readRows, orgRow, members, eventsCountRow] = await Promise.all([
    ensureDefaultChannels(a),
    all(a, 'work_channel_message'),
    all(a, 'work_channel_read'),
    dbGet('SELECT id, name FROM ac_organizations WHERE id=?', [a.org]),
    loadWorkspaceMembersWithAvatars(a.org, policy.agent_handle),
    dbGet(
      "SELECT COUNT(*) AS n FROM ac_erp_objects WHERE org_id=? AND environment=? AND kind='calendar_event' AND status='active'",
      [a.org, a.environment],
    ).catch(() => ({ n: 0 })),
  ]);

  const readCursorByChannel = new Map<string, string>();
  for (const r of readRows) {
    if (String(r.user_id || '') === a.actor && r.channel_id) {
      readCursorByChannel.set(String(r.channel_id), String(r.last_read_at || ''));
    }
  }

  const countsByChannel = new Map<string, number>();
  const unreadByChannel = new Map<string, number>();
  for (const msg of allMessages) {
    if (msg.deleted) continue;
    const cid = String(msg.channel_id || '');
    countsByChannel.set(cid, (countsByChannel.get(cid) || 0) + 1);
    const lastRead = readCursorByChannel.get(cid) || '';
    if (String(msg.author_id || '') !== a.actor && (!lastRead || String(msg.created_at || '') > lastRead)) {
      unreadByChannel.set(cid, (unreadByChannel.get(cid) || 0) + 1);
    }
  }

  const projectChannels = (await buildProjectChannels(a, countsByChannel).catch(() => [])).map(
    (pc: any) => ({
      ...pc,
      unread_count: unreadByChannel.get(pc.id) || 0,
    }),
  );

  // Build 1:1 Direct Message channels for teammates with active DM history or quick DM access
  const dmChannels: any[] = [];
  const otherMembers = members.filter((m) => m.id !== a.actor);
  for (let idx = 0; idx < otherMembers.length; idx++) {
    const peer = otherMembers[idx];
    const pair = [a.actor, peer.id].sort();
    const dmId = `dm:${pair[0]}:${pair[1]}`;
    dmChannels.push({
      id: dmId,
      slug: `dm-${peer.username}`,
      name: peer.display_name,
      category: 'DIRECT MESSAGES',
      topic: `Direct message with @${peer.username} (${peer.role})`,
      icon: 'users',
      peer_id: peer.id,
      peer_username: peer.username,
      peer_role: peer.role,
      peer_avatar_url: peer.avatar_url || '',
      message_count: countsByChannel.get(dmId) || 0,
      unread_count: unreadByChannel.get(dmId) || 0,
      position: 200 + idx,
      created_at: new Date().toISOString(),
    });
  }

  const sortedChannels = [...channels]
    .sort(
      (x, y) =>
        Number(x.position || 99) - Number(y.position || 99) ||
        String(x.created_at).localeCompare(String(y.created_at)),
    )
    .map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      category: c.category || 'DISCUSSIONS',
      topic: c.topic || '',
      icon: c.icon || 'hash',
      message_count: countsByChannel.get(c.id) || 0,
      unread_count: unreadByChannel.get(c.id) || 0,
      created_at: c.created_at,
    }))
    .concat(projectChannels)
    .concat(dmChannels);

  const currentMember = members.find((m) => m.id === a.actor) || null;

  return {
    workspace: {
      id: a.org,
      name: String(orgRow?.name || 'Workspace'),
      events_count: Number(eventsCountRow?.n || 0),
      members_count: members.length,
    },
    agent: {
      handle: policy.agent_handle,
      display_name: policy.agent_display_name,
      autonomy_mode: policy.autonomy_mode,
      can_configure: !a.api && ['owner', 'admin'].includes(a.role),
    },
    current_user: currentMember,
    members,
    channels: sortedChannels,
  };
}

export async function createWorkChannel(a: Access, input: unknown) {
  await ensureChatAccess(a, true);
  const d = workChannelCreateInput.parse(input);
  const existing = await ensureDefaultChannels(a);
  const slug = slugifyChannel(d.name);
  if (existing.some((c) => c.slug === slug)) {
    return fail(409, `Channel #${slug} already exists in this workspace`);
  }
  const row = await create(a, 'work_channel', {
    slug,
    name: slug,
    category: d.category.toUpperCase(),
    topic: d.topic || `Team discussions for #${slug}.`,
    icon: d.icon,
    position: existing.length + 1,
    created_by: a.actor,
  });
  await audit(a.org, a.actor, 'work.channel.created', row.id);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    topic: row.topic,
    icon: row.icon,
    message_count: 0,
    unread_count: 0,
    created_at: row.created_at,
  };
}

export async function updateWorkChannel(a: Access, channelId: string, input: unknown) {
  const role = await ensureChatAccess(a, true);
  if (!['owner', 'admin', 'operations'].includes(role)) {
    return fail(403, 'Owner, admin, or operations role required to edit channel settings');
  }
  if (channelId.startsWith('dm:') || channelId.startsWith('project:')) {
    return fail(400, 'Direct message and project channels cannot be edited here');
  }
  const d = workChannelUpdateInput.parse(input);
  const existing = await ensureDefaultChannels(a);
  const target = existing.find((c) => c.id === channelId || c.slug === channelId);
  if (!target) return fail(404, 'Discussion channel not found');
  const nextSlug = d.name ? slugifyChannel(d.name) : target.slug;
  if (d.name && existing.some((c) => c.id !== target.id && c.slug === nextSlug)) {
    return fail(409, `Channel #${nextSlug} already exists`);
  }
  const updated = await change(a, target, {
    ...(d.name ? { slug: nextSlug, name: nextSlug } : {}),
    ...(d.category ? { category: d.category.toUpperCase() } : {}),
    ...(d.topic !== undefined ? { topic: d.topic } : {}),
    ...(d.icon ? { icon: d.icon } : {}),
  });
  await audit(a.org, a.actor, 'work.channel.updated', updated.id);
  return {
    id: updated.id,
    slug: updated.slug,
    name: updated.name,
    category: updated.category,
    topic: updated.topic,
    icon: updated.icon,
  };
}

export async function markWorkChannelRead(a: Access, channelId: string) {
  await ensureChatAccess(a, false);
  const channel = await resolveChannelOrProject(a, channelId);
  if (!channel) return fail(404, 'Discussion channel not found');
  const stamp = new Date().toISOString();
  const rows = await all(a, 'work_channel_read');
  const existing = rows.find((r) => r.user_id === a.actor && r.channel_id === channel.id);
  if (existing) {
    await change(a, existing, { last_read_at: stamp });
  } else {
    await create(a, 'work_channel_read', {
      user_id: a.actor,
      channel_id: channel.id,
      last_read_at: stamp,
    });
  }
  await dbRun(
    "UPDATE ac2_notifications SET read_at=? WHERE org_id=? AND environment=? AND user_id=? AND category='work' AND resource_id IN (?,?) AND read_at IS NULL AND dismissed_at IS NULL",
    [stamp, a.org, a.environment, a.actor, channel.id, channel.project_id || channel.id],
  ).catch(() => {});
  return { channel_id: channel.id, last_read_at: stamp };
}

async function resolveChannelOrProject(a: Access, channelId: string, agentHandle?: string) {
  if (channelId.startsWith('dm:')) {
    const parts = channelId.split(':');
    if (parts.length !== 3) return null;
    const [, u1, u2] = parts;
    const sorted = [u1, u2].sort();
    if (!sorted.includes(a.actor) || u1 === u2) {
      return fail(403, 'Direct message channel is private to its two participants');
    }
    const members = await loadWorkspaceMembersWithAvatars(a.org, agentHandle);
    const peerId = sorted[0] === a.actor ? sorted[1] : sorted[0];
    const peer = members.find((m) => m.id === peerId);
    if (!peer) return fail(404, 'Direct message participant not found in this workspace');
    return {
      id: `dm:${sorted[0]}:${sorted[1]}`,
      project_id: null as string | null,
      project_obj: null as any,
      dm_peer: peer,
      slug: `dm-${peer.username}`,
      name: peer.display_name,
      category: 'DIRECT MESSAGES',
      topic: `Direct message with @${peer.username} (${peer.role})`,
      icon: 'users',
    };
  }
  if (channelId.startsWith('project:')) {
    const projectId = channelId.slice('project:'.length);
    const p = await read(a, projectId, 'work_project');
    await authorize(a, 'work', p.id);
    const slug = slugifyChannel(p.data?.name || 'project');
    return {
      id: 'project:' + p.id,
      project_id: p.id,
      project_obj: p,
      slug,
      name: slug,
      category: 'PROJECTS',
      topic: p.data?.description || `Project discussion channel for ${p.data?.name || 'project'}.`,
      icon: 'grid',
    };
  }
  const channels = await ensureDefaultChannels(a);
  const found = channels.find((c) => c.id === channelId || c.slug === channelId);
  if (!found) return null;
  return {
    id: found.id,
    project_id: null as string | null,
    project_obj: null as any,
    slug: found.slug,
    name: found.name,
    category: found.category,
    topic: found.topic,
    icon: found.icon,
  };
}

async function loadCombinedChannelHistory(a: Access, resolved: NonNullable<Awaited<ReturnType<typeof resolveChannelOrProject>>>) {
  const allChannelMsgs = (await all(a, 'work_channel_message')).filter(
    (m) => m.channel_id === resolved.id,
  );
  if (!resolved.project_id) {
    return allChannelMsgs.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
  }

  // Merge legacy/canonical project `work_message` records seamlessly into the Discord stream!
  const erpMsgs = await visible(a, 'work_message', resolved.project_id, 0);
  const converted = erpMsgs.map((em) => ({
    id: em.id,
    channel_id: resolved.id,
    body: String(em.data?.body || ''),
    is_agent: false,
    author_id: String(em.data?.author_id || em.owner_id || ''),
    author_name: '',
    author_username: '',
    reply_to: em.data?.reply_to || null,
    mentions: Array.isArray(em.data?.mentions) ? em.data.mentions : [],
    attachments: Array.isArray(em.data?.attachments) ? em.data.attachments : [],
    reactions: em.data?.reactions && typeof em.data.reactions === 'object' ? em.data.reactions : {},
    pinned: !!em.data?.pinned,
    edited_at: em.data?.edited_at || null,
    deleted: !!em.data?.deleted,
    agent_run: null,
    created_at: em.created_at,
  }));

  return [...converted, ...allChannelMsgs].sort((x, y) =>
    String(x.created_at).localeCompare(String(y.created_at)),
  );
}

export async function listWorkChannelMessages(
  a: Access,
  channelId: string,
  opts?: { q?: string; before?: string; limit?: number },
) {
  await ensureChatAccess(a, false);
  const policy = await getAgentPolicy(a);
  const channel = await resolveChannelOrProject(a, channelId, policy.agent_handle);
  if (!channel) return fail(404, 'Discussion channel not found');

  const [channelMsgsRaw, members] = await Promise.all([
    loadCombinedChannelHistory(a, channel),
    loadWorkspaceMembersWithAvatars(a.org, policy.agent_handle),
  ]);

  const memberById = new Map(members.map((m) => [m.id, m]));
  const visibleMsgs = channelMsgsRaw.filter((m: any) => !m.deleted);
  const byId = new Map(visibleMsgs.map((m) => [m.id, m]));

  const query = String(opts?.q || '').trim().toLowerCase();
  const beforeIso = String(opts?.before || '').trim();
  const limit = Math.max(10, Math.min(200, Number(opts?.limit || 150)));

  let filtered = visibleMsgs;
  if (query) {
    filtered = filtered.filter((m: any) => {
      const author = memberById.get(String(m.author_id || ''));
      const hay = `${m.body || ''} ${author?.display_name || ''} ${author?.username || ''}`.toLowerCase();
      return hay.includes(query);
    });
  }
  if (beforeIso) {
    filtered = filtered.filter((m: any) => String(m.created_at || '') < beforeIso);
  }
  const hasMore = filtered.length > limit;
  const page = filtered.slice(-limit);
  const formatted = page.map((m) =>
    formatChannelMessage(m, memberById, byId, policy, a.actor),
  );

  return {
    channel: {
      id: channel.id,
      slug: channel.slug,
      name: channel.name,
      category: channel.category,
      topic: channel.topic,
      icon: channel.icon,
    },
    agent: {
      handle: policy.agent_handle,
      display_name: policy.agent_display_name,
    },
    has_more: hasMore,
    total_count: visibleMsgs.length,
    data: formatted,
  };
}

function formatChannelMessage(
  m: any,
  memberById: Map<string, any>,
  byId: Map<string, any>,
  policy: { agent_handle: string; agent_display_name: string },
  viewerActorId = '',
) {
  const isAgent = !!m.is_agent;
  const member = !isAgent ? memberById.get(String(m.author_id || '')) : null;
  const replySource = m.reply_to ? byId.get(String(m.reply_to)) : null;
  const replyMember =
    replySource && !replySource.is_agent
      ? memberById.get(String(replySource.author_id || ''))
      : null;
  const rawReactions: Record<string, string[]> =
    m.reactions && typeof m.reactions === 'object' ? m.reactions : {};
  const reactions = Object.entries(rawReactions)
    .filter(([, users]) => Array.isArray(users) && users.length > 0)
    .map(([emoji, users]) => ({
      emoji,
      count: users.length,
      reacted: viewerActorId ? users.includes(viewerActorId) : false,
      reactors: users
        .slice(0, 12)
        .map((uid) => memberById.get(uid)?.display_name || 'Member'),
    }));

  return {
    id: m.id,
    channel_id: m.channel_id,
    body: String(m.body || ''),
    is_agent: isAgent,
    author_id: isAgent ? 'agent' : String(m.author_id || ''),
    author_name: isAgent
      ? String(m.author_name || policy.agent_display_name)
      : member?.display_name || String(m.author_name || 'Member'),
    author_username: isAgent
      ? String(m.author_username || policy.agent_handle)
      : member?.username || 'member',
    author_avatar_url: isAgent ? '' : member?.avatar_url || '',
    author_role: isAgent ? 'AGENT' : member?.role || 'member',
    reply_to: m.reply_to || null,
    reply_preview: replySource
      ? {
          id: replySource.id,
          author_name: replySource.is_agent
            ? String(replySource.author_name || policy.agent_display_name)
            : replyMember?.display_name || String(replySource.author_name || 'Member'),
          author_username: replySource.is_agent
            ? String(replySource.author_username || policy.agent_handle)
            : replyMember?.username || 'member',
          author_avatar_url: replySource.is_agent ? '' : replyMember?.avatar_url || '',
          is_agent: !!replySource.is_agent,
          body: String(replySource.body || '').slice(0, 140),
        }
      : null,
    mentions: Array.isArray(m.mentions) ? m.mentions : [],
    attachments: Array.isArray(m.attachments) ? m.attachments : [],
    reactions,
    pinned: !!m.pinned,
    edited_at: m.edited_at || null,
    agent_run: m.agent_run || null,
    created_at: m.created_at,
  };
}

function expandSlashCommand(rawBody: string, agentHandle: string): string {
  const trimmed = rawBody.trim();
  const match = trimmed.match(/^\/(recap|summary|meeting|task|lead|invoice|stock|brief)\b(.*)$/i);
  if (!match) return rawBody;
  const cmd = match[1].toLowerCase();
  const rest = match[2].trim();
  if (cmd === 'recap' || cmd === 'summary') {
    return `@${agentHandle} summarize this channel${rest ? ` (${rest})` : ''}`;
  }
  if (cmd === 'brief') {
    return `@${agentHandle} give me a business briefing${rest ? ` focused on ${rest}` : ''}`;
  }
  if (cmd === 'meeting') {
    return `@${agentHandle} schedule a meeting ${rest || 'tomorrow at 10:00'}`;
  }
  if (cmd === 'task') {
    return `@${agentHandle} create a task ${rest || 'follow up on team action items'}`;
  }
  if (cmd === 'lead') {
    return `@${agentHandle} create a CRM lead ${rest || ''}`.trim();
  }
  if (cmd === 'invoice') {
    return `@${agentHandle} draft an invoice ${rest || ''}`.trim();
  }
  if (cmd === 'stock') {
    return `@${agentHandle} analyze inventory stock ${rest || ''}`.trim();
  }
  return rawBody;
}

function messageMentionsAgent(body: string, agentHandle: string): boolean {
  const escaped = agentHandle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[\\s(])@(?:${escaped}|agent)\\b`, 'i').test(body);
}

export async function postWorkChannelMessage(a: Access, channelId: string, input: unknown) {
  await ensureChatAccess(a, true);
  const d = workChannelMessageInput.parse(input);
  const policy = await getAgentPolicy(a);
  const channel = await resolveChannelOrProject(a, channelId, policy.agent_handle);
  if (!channel) return fail(404, 'Discussion channel not found');

  if (channel.project_id) {
    await authorize(a, 'work', channel.project_id, true);
  }

  const [members, channelHistory] = await Promise.all([
    loadWorkspaceMembersWithAvatars(a.org, policy.agent_handle),
    loadCombinedChannelHistory(a, channel),
  ]);
  const memberById = new Map(members.map((m) => [m.id, m]));
  const author = memberById.get(a.actor);

  if (d.reply_to && !channelHistory.some((m) => m.id === d.reply_to)) {
    return fail(400, 'Reply target message not found in this channel');
  }

  const mentionedMemberIds = new Set<string>(d.mentions);
  for (const m of members) {
    const escapedUser = m.username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`@${escapedUser}\\b`, 'i').test(d.body)) {
      mentionedMemberIds.add(m.id);
    }
  }

  // If inside a project channel and NOT replying to an agent-only message, also persist as canonical work_message!
  let savedUserMsg: any;
  const replyTarget = d.reply_to ? channelHistory.find((m) => m.id === d.reply_to) : null;
  if (channel.project_id && (!replyTarget || !replyTarget.is_agent)) {
    const validProjMentions = [...mentionedMemberIds].filter((uid) =>
      (channel.project_obj?.data?.members || []).some((pm: any) => pm.user_id === uid),
    );
    const erpMsg = await insert(
      a,
      'work_message',
      {
        body: d.body,
        task_id: null,
        reply_to: d.reply_to,
        mentions: validProjMentions,
        attachments: d.attachments,
        reactions: {},
        pinned: false,
        author_id: a.actor,
      },
      { root: channel.project_id, parent: d.reply_to },
    );
    savedUserMsg = {
      id: erpMsg.id,
      channel_id: channel.id,
      body: d.body,
      is_agent: false,
      author_id: a.actor,
      author_name: author?.display_name || 'Team member',
      author_username: author?.username || 'member',
      reply_to: d.reply_to,
      mentions: [...mentionedMemberIds],
      attachments: d.attachments,
      reactions: {},
      pinned: false,
      agent_run: null,
      created_at: erpMsg.created_at,
    };
  } else {
    savedUserMsg = await create(a, 'work_channel_message', {
      channel_id: channel.id,
      body: d.body,
      is_agent: false,
      author_id: a.actor,
      author_name: author?.display_name || 'Team member',
      author_username: author?.username || 'member',
      reply_to: d.reply_to,
      mentions: [...mentionedMemberIds],
      attachments: d.attachments,
      agent_run: null,
    });
  }

  // Notify DM recipient automatically
  if ((channel as any).dm_peer && (channel as any).dm_peer.id !== a.actor) {
    mentionedMemberIds.add((channel as any).dm_peer.id);
  }

  for (const uid of mentionedMemberIds) {
    if (uid === a.actor) continue;
    await notify(a, {
      category: 'work',
      title: (channel as any).dm_peer
        ? `Direct message from ${author?.display_name || 'a teammate'}`
        : `Mentioned in #${channel.name}`,
      body: `${author?.display_name || 'A teammate'}: "${d.body.slice(0, 120)}"`,
      user_id: uid,
      resource_id: channel.project_id || channel.id,
      key: `work-channel-mention:${savedUserMsg.id}:${uid}`,
      action_data: { app_id: 'work', section: 'discussions', record_id: channel.project_id || channel.id },
    }).catch(() => {});
  }

  const byId = new Map<string, any>([
    ...channelHistory.map((m) => [m.id, m] as [string, any]),
    [savedUserMsg.id, savedUserMsg],
  ]);

  let agentReplyRow: any = null;
  const effectiveBody = expandSlashCommand(d.body, policy.agent_handle);

  if (messageMentionsAgent(effectiveBody, policy.agent_handle)) {
    try {
      // Strictly gate workspace context by caller's role & app access so @agent in channels never leaks restricted financials or CRM deals
      const callerOverride = await getMemberAccessOverride(a.org, a.actor);
      const canSeeFinance =
        memberCanUseApp(a.role, 'finance', 'business', callerOverride) ||
        memberCanUseApp(a.role, 'accounting', 'business', callerOverride);
      const canSeeCrm = memberCanUseApp(a.role, 'crm', 'business', callerOverride);
      const canSeeSalesOrInv =
        memberCanUseApp(a.role, 'sales', 'business', callerOverride) ||
        memberCanUseApp(a.role, 'inventory', 'business', callerOverride);
      const canSeeCal = memberCanUseApp(a.role, 'calendar', 'business', callerOverride);

      const [snapshot, workList, calList, rawCrmRows, customerRowsRaw, productRowsRaw, quoteRowsRaw, orderRowsRaw, allAgentRuns] = await Promise.all([
        canSeeFinance ? financialSnapshot(a, { currency: d.currency }).catch(() => null) : Promise.resolve(null),
        workProjects(a).catch(() => ({ data: [] })),
        canSeeCal ? calendarEvents(a).catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
        canSeeCrm
          ? dbAll(
              "SELECT id, kind, status, data FROM ac_crm_entries WHERE org_id=? AND environment=? AND status<>'archived'",
              [a.org, a.environment],
            ).catch(() => [])
          : Promise.resolve([]),
        canSeeFinance || canSeeCrm || canSeeSalesOrInv
          ? dbAll(
              "SELECT id, data FROM ac_records WHERE org_id=? AND environment=? AND kind='customers'",
              [a.org, a.environment],
            ).catch(() => [])
          : Promise.resolve([]),
        canSeeSalesOrInv
          ? dbAll(
              'SELECT id FROM ac_products WHERE org_id=? AND environment=?',
              [a.org, a.environment],
            ).catch(() => [])
          : Promise.resolve([]),
        canSeeSalesOrInv
          ? dbAll(
              'SELECT id FROM ac_sales_quotes WHERE org_id=? AND environment=?',
              [a.org, a.environment],
            ).catch(() => [])
          : Promise.resolve([]),
        canSeeSalesOrInv || canSeeFinance
          ? dbAll(
              "SELECT id FROM ac_records WHERE org_id=? AND environment=? AND kind='orders'",
              [a.org, a.environment],
            ).catch(() => [])
          : Promise.resolve([]),
        all(a, 'agent_run').catch(() => []),
      ]);
      const customerRows = customerRowsRaw.map((c: any) => {
        try {
          const parsed = JSON.parse(c.data || '{}');
          return { id: c.id, name: parsed.name || parsed.company_name || '' };
        } catch {
          return { id: c.id, name: '' };
        }
      });
      const actorLatestRun = allAgentRuns
        .filter((r: any) => r.actor === a.actor)
        .sort((x: any, y: any) => String(y.created_at).localeCompare(String(x.created_at)))[0];
      const hasPendingIntent = !!(
        actorLatestRun &&
        actorLatestRun.status === 'needs_input' &&
        actorLatestRun.result?.pending_intent &&
        Date.now() - Date.parse(String(actorLatestRun.created_at || '')) < 30 * 60_000
      );

      const crmRows = rawCrmRows.map((r: any) => {
        let parsed: any = {};
        try {
          parsed = JSON.parse(r.data || '{}');
        } catch {
          /* ignore */
        }
        return {
          id: r.id,
          kind: r.kind,
          status: r.status,
          title: parsed.title || 'Lead',
          stage: parsed.stage || 'new',
          amount_minor: Number(parsed.amount_minor || 0),
          currency: parsed.currency || d.currency,
        };
      });

      const projects = (workList.data || []).map((p: any) => ({
        id: p.id,
        name: p.data?.name || p.name,
        status: p.status,
        deadline: p.due_on || p.data?.deadline || null,
      }));
      const tasks = (workList.data || []).flatMap((p: any) =>
        (p.tasks || []).map((t: any) => ({
          id: t.id,
          title: t.data?.title || t.title,
          stage: t.stage,
          status: t.status,
          priority: t.data?.priority || 'normal',
        })),
      );
      const events = (calList.data || []).slice(0, 10).map((e: any) => ({
        id: e.id,
        title: e.data?.title || e.title,
        start: e.data?.start || e.start,
        timezone: e.data?.timezone || 'Africa/Nairobi',
        location: e.data?.location || '',
      }));

      const recentForPy = channelHistory.slice(-12).map((m) => ({
        author_name: m.is_agent
          ? policy.agent_display_name
          : memberById.get(String(m.author_id || ''))?.display_name || m.author_name || 'Member',
        is_agent: !!m.is_agent,
        body: String(m.body || '').slice(0, 400),
      }));

      const pyDecision = await runPythonAgent<{
        mode: 'delegate_action' | 'direct_reply';
        clean_prompt: string;
        reply_body: string;
      }>({
        op: 'handle_discussion_mention',
        message_body: effectiveBody,
        agent_handle: policy.agent_handle,
        agent_display_name: policy.agent_display_name,
        channel_name: channel.name,
        author_name: author?.display_name || 'Team member',
        currency: d.currency,
        has_pending_intent: hasPendingIntent,
        recent_messages: recentForPy,
        workspace_context: {
          totals: snapshot?.totals || {},
          period: snapshot?.period || {},
          invoices: snapshot?.invoices || [],
          expenses: snapshot?.inputs?.expenses || [],
          obligations: snapshot?.inputs?.obligations || [],
          crm_entries: crmRows,
          projects,
          tasks,
          calendar_events: events,
          customers: customerRows,
          products: productRowsRaw,
          quotations: quoteRowsRaw,
          orders: orderRowsRaw,
          members: members.map((m) => ({
            display_name: m.display_name,
            username: m.username,
            role: m.role,
          })),
        },
        consent_to_provider: false,
      });

      let replyText = pyDecision.reply_body;
      let runSummaryObj: Record<string, unknown> | null = null;

      if (pyDecision.mode === 'delegate_action' && pyDecision.clean_prompt) {
        try {
          const run = await runAgent(
            a,
            {
              prompt: pyDecision.clean_prompt,
              currency: d.currency,
              computer_use: true,
              stage_in_sandbox: false,
            },
            'channel-agent-' + randomUUID(),
            { source: 'work_discussion' },
          );
          replyText = run.summary;
          runSummaryObj = {
            run_id: run.id,
            status: run.status,
            tool_name: run.tool_name,
            approval_id: run.result?.approval_id || null,
            destination: run.result?.destination || null,
            credits_used: run.credits_used,
          };
        } catch (err) {
          replyText = `I couldn't execute that action right now: ${(err as Error).message}`;
        }
      }

      if (replyText) {
        agentReplyRow = await create(a, 'work_channel_message', {
          channel_id: channel.id,
          body: replyText,
          is_agent: true,
          author_id: 'agent',
          author_name: policy.agent_display_name,
          author_username: policy.agent_handle,
          reply_to: savedUserMsg.id,
          mentions: [a.actor],
          agent_run: runSummaryObj,
        });
        byId.set(agentReplyRow.id, agentReplyRow);
      }
    } catch (err) {
      agentReplyRow = await create(a, 'work_channel_message', {
        channel_id: channel.id,
        body: `I ran into an issue answering that mention: ${(err as Error).message}`,
        is_agent: true,
        author_id: 'agent',
        author_name: policy.agent_display_name,
        author_username: policy.agent_handle,
        reply_to: savedUserMsg.id,
        mentions: [a.actor],
        agent_run: null,
      });
      byId.set(agentReplyRow.id, agentReplyRow);
    }
  }

  return {
    message: formatChannelMessage(savedUserMsg, memberById, byId, policy, a.actor),
    agent_reply: agentReplyRow
      ? formatChannelMessage(agentReplyRow, memberById, byId, policy, a.actor)
      : null,
  };
}

async function resolveEditableChannelMessage(
  a: Access,
  channel: NonNullable<Awaited<ReturnType<typeof resolveChannelOrProject>>>,
  messageId: string,
): Promise<
  | { store: 'ac2'; msg: any }
  | { store: 'erp'; erpObj: any; msg: any }
  | null
> {
  try {
    const msg = await get(a, messageId, 'work_channel_message');
    if (msg.channel_id === channel.id && !msg.deleted) {
      return { store: 'ac2', msg };
    }
  } catch {
    // Fall through to project work_message lookup
  }
  if (channel.project_id) {
    try {
      const erpObj = await read(a, messageId, 'work_message');
      if (erpObj.root_id === channel.project_id && !erpObj.data?.deleted) {
        return {
          store: 'erp',
          erpObj,
          msg: {
            id: erpObj.id,
            channel_id: channel.id,
            body: String(erpObj.data?.body || ''),
            is_agent: false,
            author_id: String(erpObj.data?.author_id || erpObj.owner_id || ''),
            reply_to: erpObj.data?.reply_to || null,
            mentions: Array.isArray(erpObj.data?.mentions) ? erpObj.data.mentions : [],
            attachments: Array.isArray(erpObj.data?.attachments) ? erpObj.data.attachments : [],
            reactions:
              erpObj.data?.reactions && typeof erpObj.data.reactions === 'object'
                ? erpObj.data.reactions
                : {},
            pinned: !!erpObj.data?.pinned,
            edited_at: erpObj.data?.edited_at || null,
            created_at: erpObj.created_at,
          },
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function toggleWorkChannelReaction(
  a: Access,
  channelId: string,
  messageId: string,
  input: unknown,
) {
  await ensureChatAccess(a, true);
  const d = z.object({ emoji: z.string().trim().min(1).max(16) }).strict().parse(input);
  const policy = await getAgentPolicy(a);
  const channel = await resolveChannelOrProject(a, channelId, policy.agent_handle);
  if (!channel) return fail(404, 'Discussion channel not found');
  const found = await resolveEditableChannelMessage(a, channel, messageId);
  if (!found) return fail(404, 'Channel message not found');

  const reactions: Record<string, string[]> =
    found.msg.reactions && typeof found.msg.reactions === 'object' ? { ...found.msg.reactions } : {};
  const list = Array.isArray(reactions[d.emoji]) ? [...reactions[d.emoji]] : [];
  const idx = list.indexOf(a.actor);
  if (idx >= 0) list.splice(idx, 1);
  else list.push(a.actor);
  if (list.length === 0) delete reactions[d.emoji];
  else reactions[d.emoji] = list;

  let updatedMsg: any;
  if (found.store === 'ac2') {
    updatedMsg = await change(a, found.msg, { reactions });
  } else {
    const saved = await updateErp(
      a,
      found.erpObj,
      { ...found.erpObj.data, reactions },
      {},
      'work_message_reacted',
    );
    updatedMsg = { ...found.msg, reactions: saved.data.reactions };
  }

  const [members, history] = await Promise.all([
    loadWorkspaceMembersWithAvatars(a.org, policy.agent_handle),
    loadCombinedChannelHistory(a, channel),
  ]);
  const memberById = new Map(members.map((m) => [m.id, m]));
  const byId = new Map(history.map((m) => [m.id, m]));
  return formatChannelMessage(updatedMsg, memberById, byId, policy, a.actor);
}

export async function updateWorkChannelMessage(
  a: Access,
  channelId: string,
  messageId: string,
  input: unknown,
) {
  await ensureChatAccess(a, true);
  const d = z
    .object({
      body: z.string().trim().min(1).max(6000).optional(),
      pinned: z.boolean().optional(),
    })
    .strict()
    .parse(input);
  const policy = await getAgentPolicy(a);
  const channel = await resolveChannelOrProject(a, channelId, policy.agent_handle);
  if (!channel) return fail(404, 'Discussion channel not found');
  const found = await resolveEditableChannelMessage(a, channel, messageId);
  if (!found) return fail(404, 'Channel message not found');

  const isAdmin = ['owner', 'admin'].includes(a.role);
  if (d.body !== undefined && found.msg.author_id !== a.actor) {
    return fail(403, 'Only the original author can edit a message');
  }
  if (d.pinned !== undefined && found.msg.author_id !== a.actor && !isAdmin) {
    return fail(403, 'Author or workspace owner/admin required to pin messages');
  }
  const patch = {
    ...(d.body !== undefined ? { body: d.body, edited_at: new Date().toISOString() } : {}),
    ...(d.pinned !== undefined ? { pinned: d.pinned } : {}),
  };

  let updatedMsg: any;
  if (found.store === 'ac2') {
    updatedMsg = await change(a, found.msg, patch);
  } else {
    const saved = await updateErp(
      a,
      found.erpObj,
      { ...found.erpObj.data, ...patch },
      {},
      'work_message_updated',
    );
    updatedMsg = { ...found.msg, ...patch, body: saved.data.body };
  }

  const [members, history] = await Promise.all([
    loadWorkspaceMembersWithAvatars(a.org, policy.agent_handle),
    loadCombinedChannelHistory(a, channel),
  ]);
  const memberById = new Map(members.map((m) => [m.id, m]));
  const byId = new Map(history.map((m) => [m.id, m]));
  return formatChannelMessage(updatedMsg, memberById, byId, policy, a.actor);
}

export async function deleteWorkChannelMessage(
  a: Access,
  channelId: string,
  messageId: string,
) {
  await ensureChatAccess(a, true);
  const policy = await getAgentPolicy(a);
  const channel = await resolveChannelOrProject(a, channelId, policy.agent_handle);
  if (!channel) return fail(404, 'Discussion channel not found');
  const found = await resolveEditableChannelMessage(a, channel, messageId);
  if (!found) return fail(404, 'Channel message not found');

  const isAdmin = ['owner', 'admin'].includes(a.role);
  if (found.msg.author_id !== a.actor && !isAdmin) {
    return fail(403, 'Author or workspace owner/admin required to delete a message');
  }
  if (found.store === 'ac2') {
    await change(a, found.msg, { deleted: true, pinned: false });
  } else {
    await updateErp(
      a,
      found.erpObj,
      { ...found.erpObj.data, deleted: true, pinned: false },
      { status: 'deleted' },
      'work_message_deleted',
    );
  }
  await audit(a.org, a.actor, 'work.channel_message.deleted', messageId);
  return { deleted: true, id: messageId };
}
