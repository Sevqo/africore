import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { navigate } from '../lib/navigation';
import type { API } from '../operations/UI';
import './work-discussions.css';

interface ChannelItem {
  id: string;
  slug: string;
  name: string;
  category: string;
  topic: string;
  icon: string;
  message_count: number;
  unread_count?: number;
  peer_id?: string;
  peer_username?: string;
  peer_role?: string;
  peer_avatar_url?: string;
}

interface MemberProfile {
  id: string;
  email: string;
  role: string;
  display_name: string;
  username: string;
  avatar_url: string;
}

interface MessageAttachment {
  name: string;
  mime: string;
  size_bytes: number;
  data_url: string;
}

interface ChannelMessage {
  id: string;
  channel_id: string;
  body: string;
  is_agent: boolean;
  author_id: string;
  author_name: string;
  author_username: string;
  author_avatar_url: string;
  author_role: string;
  reply_to: string | null;
  reply_preview: {
    id: string;
    author_name: string;
    author_username: string;
    author_avatar_url: string;
    is_agent: boolean;
    body: string;
  } | null;
  mentions: string[];
  attachments?: MessageAttachment[];
  reactions?: { emoji: string; count: number; reacted: boolean; reactors?: string[] }[];
  pinned?: boolean;
  edited_at?: string | null;
  agent_run: {
    run_id: string;
    status: string;
    tool_name: string;
    approval_id: string | null;
    credits_used?: number;
  } | null;
  created_at: string;
}

const QUICK_REACTIONS = ['👍', '✅', '🔥', '👀', '🎉', '❤️'];

const SLASH_COMMANDS = [
  { cmd: '/recap', desc: 'Summarize recent messages in this channel' },
  { cmd: '/brief', desc: 'Get an executive business briefing' },
  { cmd: '/meeting', desc: 'Schedule a workspace calendar meeting' },
  { cmd: '/task', desc: 'Create a Work project task' },
  { cmd: '/lead', desc: 'Log a new CRM lead' },
  { cmd: '/invoice', desc: 'Draft a customer invoice' },
  { cmd: '/stock', desc: 'Check inventory stock levels' },
];

function initialsOf(name: string): string {
  return (name || 'M')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}

function formatDayDivider(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today at ${timeStr}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return `Yesterday at ${timeStr}`;
  }
  return `${d.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' })} ${timeStr}`;
}

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function channelIcon(icon: string): IconName | null {
  if (icon === 'megaphone') return 'megaphone';
  if (icon === 'book') return 'book';
  if (icon === 'lifebuoy') return 'lifebuoy';
  if (icon === 'bolt') return 'bolt';
  if (icon === 'grid') return 'grid';
  if (icon === 'layers') return 'layers';
  if (icon === 'users') return 'users';
  return null;
}

function encodeChannelPath(channelId: string): string {
  return encodeURIComponent(channelId).replace(/%3A/gi, ':');
}

function renderInlineTokens(text: string, agentHandle: string) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s]+|@[a-zA-Z0-9._-]+)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="dc-rich-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^https?:\/\/[^\s]+$/i.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noreferrer noopener"
          className="dc-rich-link"
        >
          {part}
        </a>
      );
    }
    if (part.startsWith('@') && part.length > 2) {
      const isAgent = part.slice(1).toLowerCase() === agentHandle.toLowerCase();
      return (
        <span
          key={idx}
          className={isAgent ? 'dc-mention dc-mention-agent' : 'dc-mention'}
        >
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderFormattedBody(body: string, agentHandle: string) {
  return (
    <div className="dc-rich-body">
      {String(body || '')
        .split('\n')
        .map((rawLine, lIdx) => {
          const trimmed = rawLine.trim();
          if (!trimmed) return <div key={lIdx} className="dc-rich-spacer" />;

          const mdHeading = trimmed.match(/^#{1,3}\s+(.+)$/);
          if (mdHeading) {
            return (
              <h4 key={lIdx} className="dc-rich-heading">
                {renderInlineTokens(mdHeading[1], agentHandle)}
              </h4>
            );
          }

          const boldHeading = trimmed.match(/^\*\*([^*]+)\*\*:?$/);
          if (boldHeading && trimmed.length <= 90) {
            return (
              <h4 key={lIdx} className="dc-rich-heading">
                {boldHeading[1].replace(/:$/, '')}
              </h4>
            );
          }

          const bullet = trimmed.match(/^(?:•|-|\*)\s+(.+)$/);
          if (bullet) {
            return (
              <div key={lIdx} className="dc-rich-bullet">
                <span className="dc-rich-bullet-dot" aria-hidden="true" />
                <div className="dc-rich-bullet-text">
                  {renderInlineTokens(bullet[1], agentHandle)}
                </div>
              </div>
            );
          }

          const numbered = trimmed.match(/^(\d+)\.\s+(.+)$/);
          if (numbered) {
            return (
              <div key={lIdx} className="dc-rich-step">
                <span className="dc-rich-step-num">{numbered[1]}</span>
                <div className="dc-rich-bullet-text">
                  {renderInlineTokens(numbered[2], agentHandle)}
                </div>
              </div>
            );
          }

          return (
            <p key={lIdx} className="dc-rich-p">
              {renderInlineTokens(trimmed, agentHandle)}
            </p>
          );
        })}
    </div>
  );
}

export function WorkDiscussions({
  api,
  scope,
  currency = 'KES',
  initialChannelId,
}: {
  api: API;
  scope: string;
  currency?: string;
  initialChannelId?: string;
}) {
  const [directory, setDirectory] = useState<{
    workspace: { id: string; name: string; events_count: number; members_count: number };
    agent: { handle: string; display_name: string; autonomy_mode: string; can_configure: boolean };
    current_user: MemberProfile | null;
    members: MemberProfile[];
    channels: ChannelItem[];
  } | null>(null);
  const [activeChannelId, setActiveChannelId] = useState<string>('');
  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [replyTo, setReplyTo] = useState<ChannelMessage | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showMembers, setShowMembers] = useState(false);
  const [showPinned, setShowPinned] = useState(false);
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [showEditChannel, setShowEditChannel] = useState(false);
  const [editChannelName, setEditChannelName] = useState('');
  const [editChannelTopic, setEditChannelTopic] = useState('');
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelCategory, setNewChannelCategory] = useState('DISCUSSIONS');
  const [newChannelTopic, setNewChannelTopic] = useState('');
  const [showAgentSetup, setShowAgentSetup] = useState(false);
  const [agentHandleInput, setAgentHandleInput] = useState('');
  const [agentNameInput, setAgentNameInput] = useState('');
  const [showGuide, setShowGuide] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [menuHighlight, setMenuHighlight] = useState(0);

  const feedScrollRef = useRef<HTMLDivElement | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const shouldStickBottom = useRef(true);
  const activeChannelRef = useRef(activeChannelId);
  activeChannelRef.current = activeChannelId;

  async function loadDirectory(keepSelection = true) {
    setError('');
    try {
      const res = await api('/work/channels');
      const nonDmChannels = ((res.channels || []) as ChannelItem[]).filter(
        (c) => !c.id.startsWith('dm:'),
      );
      setDirectory({ ...res, channels: nonDmChannels });
      setAgentHandleInput(res.agent?.handle || 'workspace-agent');
      setAgentNameInput(res.agent?.display_name || 'Workspace Agent');
      if (!keepSelection || !activeChannelRef.current) {
        const preferred =
          (initialChannelId &&
            !initialChannelId.startsWith('dm:') &&
            nonDmChannels.find((c) => c.id === initialChannelId)) ||
          nonDmChannels.find((c) => c.slug === 'general') ||
          nonDmChannels.find((c) => c.slug === 'general-questions') ||
          nonDmChannels[0];
        if (preferred) setActiveChannelId(preferred.id);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingChannels(false);
    }
  }

  async function loadMessages(channelId: string, silent = false, opts?: { before?: string; append?: boolean }) {
    if (!channelId) return;
    if (!silent) setLoadingMessages(true);
    try {
      const qs = new URLSearchParams();
      if (opts?.before) qs.set('before', opts.before);
      const qStr = qs.toString() ? `?${qs.toString()}` : '';
      const res = await api(`/work/channels/${encodeChannelPath(channelId)}/messages${qStr}`);
      if (activeChannelRef.current !== channelId) return;
      setError('');
      setHasMore(!!res.has_more);
      if (opts?.append) {
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const older = (res.data || []).filter((m: ChannelMessage) => !existingIds.has(m.id));
          return [...older, ...prev];
        });
      } else {
        setMessages(res.data || []);
      }
      if (!opts?.before) {
        void api(`/work/channels/${encodeChannelPath(channelId)}/read`, 'POST', {})
          .then(() => {
            setDirectory((prev) =>
              prev
                ? {
                    ...prev,
                    channels: prev.channels.map((c) =>
                      c.id === channelId ? { ...c, unread_count: 0 } : c,
                    ),
                  }
                : prev,
            );
          })
          .catch(() => undefined);
      }
    } catch (e) {
      if (!silent && activeChannelRef.current === channelId) {
        setError((e as Error).message);
      }
    } finally {
      if (!silent && activeChannelRef.current === channelId) {
        setLoadingMessages(false);
      }
    }
  }

  async function toggleReaction(msg: ChannelMessage, emoji: string) {
    if (!activeChannelId) return;
    try {
      const updated = await api(
        `/work/channels/${encodeChannelPath(activeChannelId)}/messages/${encodeURIComponent(msg.id)}/reactions`,
        'POST',
        { emoji },
      );
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, ...updated } : m)));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function togglePin(msg: ChannelMessage) {
    if (!activeChannelId) return;
    try {
      const updated = await api(
        `/work/channels/${encodeChannelPath(activeChannelId)}/messages/${encodeURIComponent(msg.id)}`,
        'PATCH',
        { pinned: !msg.pinned },
      );
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, ...updated } : m)));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function saveEditMessage(msg: ChannelMessage) {
    if (!activeChannelId || !editDraft.trim()) return;
    try {
      const updated = await api(
        `/work/channels/${encodeChannelPath(activeChannelId)}/messages/${encodeURIComponent(msg.id)}`,
        'PATCH',
        { body: editDraft.trim() },
      );
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, ...updated } : m)));
      setEditingMsgId(null);
      setEditDraft('');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function deleteMsg(msg: ChannelMessage) {
    if (!activeChannelId) return;
    if (!window.confirm('Delete this message? This cannot be undone.')) return;
    try {
      await api(
        `/work/channels/${encodeChannelPath(activeChannelId)}/messages/${encodeURIComponent(msg.id)}`,
        'DELETE',
      );
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    setLoadingChannels(true);
    setActiveChannelId('');
    setMessages([]);
    setError('');
    void loadDirectory(false);
  }, [scope, initialChannelId]);

  useEffect(() => {
    if (!activeChannelId) return;
    setMessages([]);
    setError('');
    setHasMore(false);
    setReplyTo(null);
    setEditingMsgId(null);
    setShowEditChannel(false);
    setSearchQuery('');
    shouldStickBottom.current = true;
    void loadMessages(activeChannelId, false);
    const id = window.setInterval(() => {
      if (!document.hidden) {
        void loadMessages(activeChannelId, true);
        void loadDirectory(true);
      }
    }, 10_000);
    return () => window.clearInterval(id);
  }, [activeChannelId]);

  useEffect(() => {
    if (shouldStickBottom.current) {
      feedEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }
  }, [messages.length]);

  const activeChannel = useMemo(
    () => directory?.channels.find((c) => c.id === activeChannelId) || null,
    [directory, activeChannelId],
  );
  const isProjectChannel = !!activeChannel?.id.startsWith('project:');
  const canManageChannels = ['owner', 'admin', 'operations'].includes(
    directory?.current_user?.role || '',
  );

  const categories = useMemo(() => {
    const groups = new Map<string, ChannelItem[]>();
    for (const ch of directory?.channels || []) {
      if (ch.id.startsWith('dm:')) continue;
      const cat = ch.category || 'DISCUSSIONS';
      const list = groups.get(cat) || [];
      list.push(ch);
      groups.set(cat, list);
    }
    return [...groups.entries()];
  }, [directory]);

  const agentHandle = directory?.agent.handle || 'workspace-agent';
  const agentDisplayName = directory?.agent.display_name || 'Workspace Agent';

  const mentionQuery = useMemo(() => {
    const m = draft.match(/(?:^|\s)@([a-zA-Z0-9._-]*)$/);
    return m ? m[1].toLowerCase() : null;
  }, [draft]);

  const slashQuery = useMemo(() => {
    if (!draft.startsWith('/') || draft.includes(' ')) return null;
    return draft.toLowerCase();
  }, [draft]);

  const slashCandidates = useMemo(() => {
    if (slashQuery === null) return [];
    return SLASH_COMMANDS.filter((c) => c.cmd.startsWith(slashQuery));
  }, [slashQuery]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const list: { handle: string; label: string; sub: string; isAgent?: boolean; avatar?: string }[] = [
      {
        handle: agentHandle,
        label: agentDisplayName,
        sub: 'Autonomous Agent · Responds live in channel',
        isAgent: true,
      },
      ...(directory?.members || []).map((m) => ({
        handle: m.username,
        label: m.display_name,
        sub: m.role,
        avatar: m.avatar_url,
      })),
    ];
    return list
      .filter(
        (c) =>
          !mentionQuery ||
          c.handle.toLowerCase().includes(mentionQuery) ||
          c.label.toLowerCase().includes(mentionQuery),
      )
      .slice(0, 6);
  }, [mentionQuery, agentHandle, agentDisplayName, directory]);

  useEffect(() => {
    setMenuHighlight(0);
  }, [mentionQuery, slashQuery]);

  function insertMention(handle: string) {
    setDraft((prev) => {
      if (/(?:^|\s)@[a-zA-Z0-9._-]*$/.test(prev)) {
        return prev.replace(/@[a-zA-Z0-9._-]*$/, `@${handle} `);
      }
      return `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${handle} `;
    });
    composerRef.current?.focus();
  }

  async function handleFileAttach(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    const mime = file.type || 'application/octet-stream';
    const readAsDataUrl = (f: File) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          typeof reader.result === 'string' && reader.result
            ? resolve(reader.result)
            : reject(new Error('Could not read file.'));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(f);
      });

    try {
      if (!mime.startsWith('image/')) {
        if (file.size > 650_000) {
          setError('Documents must be 650 KB or smaller.');
          return;
        }
        const dataUrl = await readAsDataUrl(file);
        setPendingAttachments((prev) =>
          prev.length >= 4 ? prev : [...prev, { name: file.name, mime, size_bytes: file.size, data_url: dataUrl }],
        );
        return;
      }

      if (file.size <= 380_000) {
        const dataUrl = await readAsDataUrl(file);
        if (dataUrl.length <= 880_000) {
          setPendingAttachments((prev) =>
            prev.length >= 4 ? prev : [...prev, { name: file.name, mime, size_bytes: file.size, data_url: dataUrl }],
          );
          return;
        }
      }

      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Could not decode image.'));
          el.src = objectUrl;
        });
        let compressed = '';
        for (const maxDim of [1440, 1120, 860, 640]) {
          const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
          canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) break;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          for (const q of [0.82, 0.7, 0.56, 0.44]) {
            const candidate = canvas.toDataURL('image/jpeg', q);
            if (candidate.length <= 880_000) {
              compressed = candidate;
              break;
            }
          }
          if (compressed) break;
        }
        if (!compressed) {
          setError('Could not compress image small enough to attach.');
          return;
        }
        const comma = compressed.indexOf(',');
        const estBytes = comma === -1 ? compressed.length : Math.round(((compressed.length - comma - 1) * 3) / 4);
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
        setPendingAttachments((prev) =>
          prev.length >= 4
            ? prev
            : [...prev, { name: `${baseName}.jpg`, mime: 'image/jpeg', size_bytes: estBytes, data_url: compressed }],
        );
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch (err) {
      setError((err as Error).message || 'Could not attach selected file.');
    }
  }

  async function sendMessage(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const clean = draft.trim();
    if (!clean || !activeChannelId || sending) return;
    setSending(true);
    setError('');
    shouldStickBottom.current = true;
    try {
      const res = await api(`/work/channels/${encodeChannelPath(activeChannelId)}/messages`, 'POST', {
        body: clean,
        reply_to: replyTo?.id || null,
        mentions: [],
        attachments: pendingAttachments,
        currency,
      });
      setDraft('');
      setPendingAttachments([]);
      setReplyTo(null);
      setMessages((prev) => {
        const next = [...prev];
        if (res.message && !next.some((m) => m.id === res.message.id)) next.push(res.message);
        if (res.agent_reply && !next.some((m) => m.id === res.agent_reply.id))
          next.push(res.agent_reply);
        return next;
      });
      void loadDirectory(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function createChannel(e: React.FormEvent) {
    e.preventDefault();
    if (!newChannelName.trim()) return;
    setError('');
    try {
      const created = await api('/work/channels', 'POST', {
        name: newChannelName.trim(),
        category: newChannelCategory,
        topic: newChannelTopic.trim(),
        icon: 'hash',
      });
      setNewChannelName('');
      setNewChannelTopic('');
      setShowCreateChannel(false);
      await loadDirectory(true);
      setActiveChannelId(created.id);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function saveChannelSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChannelId) return;
    setError('');
    try {
      await api(`/work/channels/${encodeChannelPath(activeChannelId)}`, 'PATCH', {
        name: editChannelName.trim() || undefined,
        topic: editChannelTopic.trim(),
      });
      setShowEditChannel(false);
      await loadDirectory(true);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function saveAgentIdentity(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/agent/permissions', 'PUT', {
        agent_handle: agentHandleInput.replace(/^@+/, '').trim().toLowerCase(),
        agent_display_name: agentNameInput.trim(),
      });
      setShowAgentSetup(false);
      await loadDirectory(true);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function decideChannelApproval(approvalId: string, decision: 'approve' | 'reject') {
    setDecidingId(approvalId);
    setError('');
    try {
      await api(`/agent/approvals/${approvalId}/decide`, 'POST', { decision, note: '' });
      await loadMessages(activeChannelId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDecidingId(null);
    }
  }

  const pinnedMessages = useMemo(() => messages.filter((m) => m.pinned), [messages]);

  const visibleMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.body.toLowerCase().includes(q) ||
        m.author_name.toLowerCase().includes(q) ||
        m.author_username.toLowerCase().includes(q),
    );
  }, [messages, searchQuery]);

  if (loadingChannels) {
    return (
      <div className="dc-loading" role="status">
        Loading workspace conversations…
      </div>
    );
  }

  return (
    <section className="dc-shell" aria-label="Workspace Team Chat">
      {/* Left Discord-Style Server & Channels Sidebar */}
      <aside className={mobileRailOpen ? 'dc-rail is-open' : 'dc-rail'}>
        <header className="dc-server-banner">
          <div className="dc-server-banner-top">
            <strong className="dc-server-name">{directory?.workspace.name || 'Workspace'}</strong>
            {canManageChannels && (
              <button
                type="button"
                className="dc-rail-icon-btn"
                title="Create channel"
                aria-label="Create channel"
                onClick={() => setShowCreateChannel((v) => !v)}
              >
                +
              </button>
            )}
          </div>
          <div className="dc-server-meta">
            <span>{directory?.workspace.members_count || 1} members</span>
            <span>·</span>
            <span>{directory?.workspace.events_count || 0} events</span>
          </div>
        </header>

        <div className="dc-rail-shortcuts">
          <button
            type="button"
            className={showGuide ? 'dc-shortcut-btn is-active' : 'dc-shortcut-btn'}
            onClick={() => setShowGuide((v) => !v)}
          >
            <Icon name="book" width={15} height={15} />
            <span>Workspace Guide</span>
          </button>
          <button
            type="button"
            className={showMembers ? 'dc-shortcut-btn is-active' : 'dc-shortcut-btn'}
            onClick={() => {
              setShowMembers((v) => !v);
              setShowPinned(false);
            }}
          >
            <Icon name="users" width={15} height={15} />
            <span>Members</span>
          </button>
          {directory?.agent.can_configure && (
            <button
              type="button"
              className={showAgentSetup ? 'dc-shortcut-btn is-active' : 'dc-shortcut-btn'}
              onClick={() => setShowAgentSetup((v) => !v)}
            >
              <Icon name="bolt" width={15} height={15} />
              <span>Agent: @{agentHandle}</span>
            </button>
          )}
        </div>

        {showCreateChannel && (
          <form className="dc-inline-form" onSubmit={createChannel}>
            <div className="dc-inline-form-title">New Channel</div>
            <input
              type="text"
              placeholder="e.g. sales-deals"
              value={newChannelName}
              onChange={(e) => setNewChannelName(e.target.value)}
              required
            />
            <select
              value={newChannelCategory}
              onChange={(e) => setNewChannelCategory(e.target.value)}
            >
              <option value="DISCUSSIONS">DISCUSSIONS</option>
              <option value="INFO">INFO</option>
              <option value="OPERATIONS">OPERATIONS</option>
              <option value="PROJECTS">PROJECTS</option>
            </select>
            <input
              type="text"
              placeholder="Channel topic (optional)"
              value={newChannelTopic}
              onChange={(e) => setNewChannelTopic(e.target.value)}
            />
            <div className="dc-inline-form-actions">
              <button type="submit" className="dc-btn-primary">Create</button>
              <button type="button" className="dc-btn-secondary" onClick={() => setShowCreateChannel(false)}>Cancel</button>
            </div>
          </form>
        )}

        {showAgentSetup && directory?.agent.can_configure && (
          <form className="dc-inline-form" onSubmit={saveAgentIdentity}>
            <div className="dc-inline-form-title">Customize Workspace Agent</div>
            <label>
              <span>Mention handle (without @)</span>
              <input
                type="text"
                value={agentHandleInput}
                onChange={(e) => setAgentHandleInput(e.target.value)}
                required
              />
            </label>
            <label>
              <span>Display name</span>
              <input
                type="text"
                value={agentNameInput}
                onChange={(e) => setAgentNameInput(e.target.value)}
                required
              />
            </label>
            <div className="dc-inline-form-actions">
              <button type="submit" className="dc-btn-primary">Save</button>
              <button type="button" className="dc-btn-secondary" onClick={() => setShowAgentSetup(false)}>Cancel</button>
            </div>
          </form>
        )}

        <nav className="dc-channel-list" aria-label="Workspace channels">
          {categories.map(([cat, list]) => {
            const collapsed = !!collapsedCategories[cat];
            return (
              <div className="dc-category-block" key={cat}>
                <button
                  type="button"
                  className="dc-category-header"
                  onClick={() =>
                    setCollapsedCategories((prev) => ({ ...prev, [cat]: !prev[cat] }))
                  }
                >
                  <span className="dc-cat-caret">{collapsed ? '▸' : '▾'}</span>
                  <span>{cat}</span>
                </button>
                {!collapsed && (
                  <ul className="dc-category-items">
                    {list.map((ch) => {
                      const active = ch.id === activeChannelId;
                      const ic = channelIcon(ch.icon);
                      const unread = Number(ch.unread_count || 0);
                      return (
                        <li key={ch.id}>
                          <button
                            type="button"
                            className={
                              active
                                ? 'dc-channel-row is-active'
                                : unread > 0
                                  ? 'dc-channel-row is-unread'
                                  : 'dc-channel-row'
                            }
                            onClick={() => {
                              setActiveChannelId(ch.id);
                              setMobileRailOpen(false);
                            }}
                          >
                            <span className="dc-channel-prefix" aria-hidden="true">
                              {ic ? <Icon name={ic} width={15} height={15} /> : '#'}
                            </span>
                            <span
                              className="dc-channel-name"
                              style={unread > 0 && !active ? { fontWeight: 700 } : undefined}
                            >
                              {ch.name}
                            </span>
                            {unread > 0 && !active ? (
                              <span
                                className="dc-channel-count"
                                style={{
                                  background: '#166534',
                                  color: '#ffffff',
                                  borderRadius: 999,
                                  padding: '1px 6px',
                                  fontWeight: 700,
                                }}
                              >
                                {unread}
                              </span>
                            ) : ch.message_count > 0 ? (
                              <span className="dc-channel-count">{ch.message_count}</span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        <footer className="dc-user-dock">
          <div className="dc-user-dock-identity">
            <div className="dc-avatar-wrap dc-avatar-sm">
              {directory?.current_user?.avatar_url ? (
                <img
                  src={directory.current_user.avatar_url}
                  alt={directory.current_user.display_name}
                  className="dc-avatar-img"
                />
              ) : (
                <span className="dc-avatar-fallback">
                  {initialsOf(directory?.current_user?.display_name || 'Me')}
                </span>
              )}
              <span className="dc-status-dot" aria-hidden="true" />
            </div>
            <div className="dc-user-dock-text">
              <strong>{directory?.current_user?.username || 'member'}</strong>
              <small>{directory?.current_user?.role || 'Member'}</small>
            </div>
          </div>
          <button
            type="button"
            className="dc-dock-gear"
            title="Profile picture & account settings"
            aria-label="Edit profile picture and account settings"
            onClick={() => navigate('/app/account')}
          >
            <Icon name="settings" width={16} height={16} />
          </button>
        </footer>
      </aside>

      {/* Main Discord-Style Channel Stream */}
      <div className="dc-main">
        <header className="dc-topbar">
          <div className="dc-topbar-left">
            <button
              type="button"
              className="dc-mobile-rail-btn"
              onClick={() => setMobileRailOpen((v) => !v)}
              aria-label="Toggle channels list"
            >
              <Icon name="menu" width={17} height={17} />
            </button>
            <span className="dc-topbar-hash" aria-hidden="true">
              #
            </span>
            <strong className="dc-topbar-title">{activeChannel?.name || 'general'}</strong>
            {activeChannel?.topic && (
              <>
                <span className="dc-topbar-divider" aria-hidden="true" />
                <span className="dc-topbar-topic">{activeChannel.topic}</span>
              </>
            )}
          </div>
          <div className="dc-topbar-right">
            {canManageChannels && activeChannel && !isProjectChannel && (
              <button
                type="button"
                className={showEditChannel ? 'dc-top-icon-btn is-active' : 'dc-top-icon-btn'}
                title="Edit channel name & topic"
                aria-label="Edit channel settings"
                onClick={() => {
                  setEditChannelName(activeChannel.name);
                  setEditChannelTopic(activeChannel.topic || '');
                  setShowEditChannel((v) => !v);
                }}
              >
                <Icon name="settings" width={15} height={15} />
              </button>
            )}
            <button
              type="button"
              className={showPinned ? 'dc-top-icon-btn is-active' : 'dc-top-icon-btn'}
              title={`Pinned messages (${pinnedMessages.length})`}
              aria-label="Toggle pinned messages"
              onClick={() => {
                setShowPinned((v) => !v);
                setShowMembers(false);
              }}
              style={{ gap: 4, padding: '0 8px', width: 'auto', fontSize: 12, fontWeight: 600 }}
            >
              <span>📌</span>
              {pinnedMessages.length > 0 && <span>{pinnedMessages.length}</span>}
            </button>
            <button
              type="button"
              className="dc-agent-ping-btn"
              onClick={() => insertMention(agentHandle)}
              title={`Mention @${agentHandle} in this channel`}
            >
              <Icon name="bolt" width={14} height={14} />
              <span>@{agentHandle}</span>
            </button>
            <button
              type="button"
              className={showMembers ? 'dc-top-icon-btn is-active' : 'dc-top-icon-btn'}
              title="Toggle workspace members"
              aria-label="Toggle workspace members"
              onClick={() => {
                setShowMembers((v) => !v);
                setShowPinned(false);
              }}
            >
              <Icon name="users" width={16} height={16} />
            </button>
            <div className="dc-search-box">
              <input
                type="search"
                aria-label="Search channel messages"
                placeholder={`Search #${activeChannel?.name || 'channel'}`}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <Icon name="search" width={14} height={14} />
            </div>
          </div>
        </header>

        {showEditChannel && activeChannel && (
          <form
            className="dc-guide-banner"
            onSubmit={saveChannelSettings}
            style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
          >
            <strong style={{ fontSize: 13 }}>Edit #{activeChannel.name}</strong>
            <input
              type="text"
              value={editChannelName}
              onChange={(e) => setEditChannelName(e.target.value)}
              placeholder="Channel name"
              style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #d1d5db' }}
            />
            <input
              type="text"
              value={editChannelTopic}
              onChange={(e) => setEditChannelTopic(e.target.value)}
              placeholder="Channel topic"
              style={{ flex: 1, minWidth: 180, padding: '4px 8px', borderRadius: 6, border: '1px solid #d1d5db' }}
            />
            <button type="submit" className="dc-btn-primary">Save</button>
            <button type="button" className="dc-btn-secondary" onClick={() => setShowEditChannel(false)}>Cancel</button>
          </form>
        )}

        {showGuide && (
          <div className="dc-guide-banner">
            <div>
              <strong>How Team Chat &amp; @{agentHandle} work</strong>
              <p>
                Collaborate across workspace channels and project streams—all strictly scoped to
                your Business workspace. Tag <code>@{agentHandle}</code> or type{' '}
                <code>/recap</code>, <code>/brief</code>, <code>/meeting</code>, <code>/task</code>,{' '}
                <code>/lead</code>, <code>/invoice</code>, or <code>/stock</code> for live workspace actions.
              </p>
            </div>
            <button type="button" className="dc-close-xs" onClick={() => setShowGuide(false)}>
              ×
            </button>
          </div>
        )}

        {error && (
          <div className="dc-error-bar" role="alert">
            {error}
          </div>
        )}

        <div className="dc-content-split">
          <div className="dc-stream-col">
            <div
              className="dc-messages-scroll"
              ref={feedScrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                shouldStickBottom.current = distFromBottom < 120;
              }}
            >
              <div className="dc-channel-welcome">
                <div className="dc-welcome-badge">#</div>
                <h3>{`Welcome to #${activeChannel?.name || 'general'}!`}</h3>
                <p>
                  {activeChannel?.topic || 'This is the start of this workspace conversation.'} Mention{' '}
                  <button
                    type="button"
                    className="dc-inline-mention-link"
                    onClick={() => insertMention(agentHandle)}
                  >
                    @{agentHandle}
                  </button>{' '}
                  or use <code>/recap</code> anytime for live operational answers.
                </p>
              </div>

              {hasMore && messages.length > 0 && (
                <div style={{ textAlign: 'center', margin: '8px 0 14px' }}>
                  <button
                    type="button"
                    className="dc-btn-secondary"
                    onClick={() =>
                      void loadMessages(activeChannelId, false, {
                        before: messages[0].created_at,
                        append: true,
                      })
                    }
                  >
                    Load earlier messages
                  </button>
                </div>
              )}

              {loadingMessages && <p className="dc-stream-status">Loading messages…</p>}

              {!loadingMessages && visibleMessages.length === 0 && (
                <div className="dc-empty-prompts">
                  <p>Start the conversation or try a slash command:</p>
                  <div className="dc-starter-row">
                    {[
                      `@${agentHandle} what needs our attention today?`,
                      '/brief',
                      '/recap',
                      `@${agentHandle} summarize active projects and open tasks`,
                    ].map((starter) => (
                      <button
                        key={starter}
                        type="button"
                        className="dc-starter-chip"
                        onClick={() => {
                          setDraft(starter);
                          composerRef.current?.focus();
                        }}
                      >
                        {starter}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {visibleMessages.map((msg, idx) => {
                const prev = idx > 0 ? visibleMessages[idx - 1] : null;
                const dayLabel = formatDayDivider(msg.created_at);
                const prevDayLabel = prev ? formatDayDivider(prev.created_at) : '';
                const showDay = dayLabel && dayLabel !== prevDayLabel;
                const prevMs = prev ? Date.parse(prev.created_at) : 0;
                const curMs = Date.parse(msg.created_at);
                const isSelf =
                  !msg.is_agent &&
                  !!directory?.current_user?.id &&
                  msg.author_id === directory.current_user.id;
                const isCompactFollowUp =
                  !showDay &&
                  !!prev &&
                  prev.author_id === msg.author_id &&
                  !msg.reply_preview &&
                  !msg.is_agent &&
                  !isSelf &&
                  curMs - prevMs < 5 * 60_000;
                const isEditing = editingMsgId === msg.id;

                return (
                  <div
                    key={msg.id}
                    id={`msg-${msg.id}`}
                    className={
                      msg.is_agent
                        ? 'dc-msg-slot is-agent'
                        : isSelf
                          ? 'dc-msg-slot is-self'
                          : 'dc-msg-slot is-peer'
                    }
                  >
                    {showDay && (
                      <div className="dc-date-divider" role="separator">
                        <span>{dayLabel}</span>
                      </div>
                    )}
                    <article
                      className={
                        (msg.is_agent
                          ? 'dc-message dc-message-agent'
                          : isSelf
                            ? 'dc-message dc-message-self'
                            : 'dc-message dc-message-peer') +
                        (isCompactFollowUp ? ' dc-message-compact' : '')
                      }
                      style={isCompactFollowUp ? { paddingTop: 4, paddingBottom: 4, marginTop: 0 } : undefined}
                    >
                      {msg.reply_preview && (
                        <div
                          className="dc-reply-context"
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            document
                              .getElementById(`msg-${msg.reply_preview!.id}`)
                              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }}
                          title="Jump to original message"
                        >
                          <span className="dc-reply-spine" aria-hidden="true" />
                          <span className="dc-reply-avatar">
                            {msg.reply_preview.is_agent ? (
                              <Icon name="bolt" width={11} height={11} />
                            ) : msg.reply_preview.author_avatar_url ? (
                              <img src={msg.reply_preview.author_avatar_url} alt="" />
                            ) : (
                              initialsOf(msg.reply_preview.author_name).slice(0, 1)
                            )}
                          </span>
                          <span className="dc-reply-author">
                            @{msg.reply_preview.author_username}
                          </span>
                          <span className="dc-reply-snippet">{msg.reply_preview.body}</span>
                        </div>
                      )}

                      <div className="dc-message-row">
                        {!isSelf &&
                          (isCompactFollowUp ? (
                            <div
                              style={{
                                width: 38,
                                flexShrink: 0,
                                fontSize: 10.5,
                                color: '#94a3b8',
                                textAlign: 'right',
                                paddingTop: 3,
                              }}
                            >
                              {formatShortTime(msg.created_at)}
                            </div>
                          ) : (
                            <div
                              className={
                                msg.is_agent
                                  ? 'dc-avatar-wrap dc-avatar-agent'
                                  : 'dc-avatar-wrap'
                              }
                            >
                              {msg.is_agent ? (
                                <Icon name="bolt" width={18} height={18} />
                              ) : msg.author_avatar_url ? (
                                <img
                                  src={msg.author_avatar_url}
                                  alt={msg.author_name}
                                  className="dc-avatar-img"
                                />
                              ) : (
                                <span className="dc-avatar-fallback">
                                  {initialsOf(msg.author_name)}
                                </span>
                              )}
                            </div>
                          ))}

                        <div className="dc-message-content">
                          {!isCompactFollowUp && (
                            <div className="dc-message-head">
                              <strong
                                className={
                                  msg.is_agent ? 'dc-author-name dc-author-agent' : 'dc-author-name'
                                }
                              >
                                {isSelf ? 'You' : msg.author_name}
                              </strong>
                              {msg.is_agent ? (
                                <span className="dc-role-pill dc-role-agent">
                                  AI AGENT · @{msg.author_username}
                                </span>
                              ) : !isSelf ? (
                                <span className="dc-author-handle">@{msg.author_username}</span>
                              ) : null}
                              {!msg.is_agent && !isSelf && ['owner', 'admin'].includes(msg.author_role) && (
                                <span className="dc-role-pill">{msg.author_role}</span>
                              )}
                              <time className="dc-timestamp" dateTime={msg.created_at}>
                                {formatTimestamp(msg.created_at)}
                              </time>
                            </div>
                          )}

                          <div className="dc-message-body">
                            {msg.pinned && (
                              <span
                                style={{
                                  display: 'inline-block',
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: '#166534',
                                  marginBottom: 4,
                                }}
                              >
                                📌 Pinned
                              </span>
                            )}
                            {isEditing ? (
                              <div style={{ marginTop: 4 }}>
                                <textarea
                                  rows={2}
                                  value={editDraft}
                                  onChange={(e) => setEditDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      setEditingMsgId(null);
                                      setEditDraft('');
                                    } else if (e.key === 'Enter' && !e.shiftKey) {
                                      e.preventDefault();
                                      void saveEditMessage(msg);
                                    }
                                  }}
                                  style={{
                                    width: '100%',
                                    padding: '6px 8px',
                                    borderRadius: 6,
                                    border: '1px solid #166534',
                                  }}
                                />
                                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                                  <button
                                    type="button"
                                    className="dc-btn-primary"
                                    onClick={() => void saveEditMessage(msg)}
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    className="dc-btn-secondary"
                                    onClick={() => {
                                      setEditingMsgId(null);
                                      setEditDraft('');
                                    }}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                {renderFormattedBody(msg.body, agentHandle)}
                                {msg.edited_at && (
                                  <span style={{ fontSize: 11, color: '#94a3b8', marginLeft: 6 }}>
                                    (edited)
                                  </span>
                                )}
                              </>
                            )}
                          </div>

                          {Array.isArray(msg.attachments) && msg.attachments.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                              {msg.attachments.map((att, aIdx) =>
                                att.mime.startsWith('image/') ? (
                                  <a key={aIdx} href={att.data_url} target="_blank" rel="noreferrer">
                                    <img
                                      src={att.data_url}
                                      alt={att.name}
                                      style={{
                                        maxWidth: 260,
                                        maxHeight: 190,
                                        borderRadius: 8,
                                        border: '1px solid #e2e8f0',
                                      }}
                                    />
                                  </a>
                                ) : (
                                  <a
                                    key={aIdx}
                                    href={att.data_url}
                                    download={att.name}
                                    className="dc-msg-action-btn"
                                  >
                                    📎 {att.name} ({Math.max(1, Math.round(att.size_bytes / 1024))} KB)
                                  </a>
                                ),
                              )}
                            </div>
                          )}

                          {Array.isArray(msg.reactions) && msg.reactions.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                              {msg.reactions.map((rx) => (
                                <button
                                  key={rx.emoji}
                                  type="button"
                                  className="dc-msg-action-btn"
                                  title={rx.reactors?.length ? `Reacted by: ${rx.reactors.join(', ')}` : undefined}
                                  style={{
                                    borderColor: rx.reacted ? '#183c2e' : undefined,
                                    fontWeight: rx.reacted ? 700 : 500,
                                  }}
                                  onClick={() => void toggleReaction(msg, rx.emoji)}
                                >
                                  {rx.emoji} {rx.count}
                                </button>
                              ))}
                            </div>
                          )}

                          {msg.agent_run?.approval_id && msg.agent_run.status === 'awaiting_approval' && (
                            <div className="dc-agent-action-embed">
                              <span>
                                Action staged by <code>@{agentHandle}</code> (owner approval
                                required)
                              </span>
                              <div className="dc-embed-btns">
                                <button
                                  type="button"
                                  className="dc-btn-primary"
                                  disabled={decidingId === msg.agent_run.approval_id}
                                  onClick={() =>
                                    void decideChannelApproval(
                                      msg.agent_run!.approval_id!,
                                      'approve',
                                    )
                                  }
                                >
                                  Approve &amp; Execute
                                </button>
                                <button
                                  type="button"
                                  className="dc-btn-secondary"
                                  disabled={decidingId === msg.agent_run.approval_id}
                                  onClick={() =>
                                    void decideChannelApproval(
                                      msg.agent_run!.approval_id!,
                                      'reject',
                                    )
                                  }
                                >
                                  Reject
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="dc-message-actions">
                          {QUICK_REACTIONS.slice(0, 4).map((em) => (
                            <button
                              key={em}
                              type="button"
                              className="dc-msg-action-btn"
                              title={`React ${em}`}
                              onClick={() => void toggleReaction(msg, em)}
                            >
                              {em}
                            </button>
                          ))}
                          <button
                            type="button"
                            className="dc-msg-action-btn"
                            title="Reply to message"
                            onClick={() => {
                              setReplyTo(msg);
                              composerRef.current?.focus();
                            }}
                          >
                            Reply
                          </button>
                          {msg.author_id === directory?.current_user?.id && !msg.is_agent && (
                            <button
                              type="button"
                              className="dc-msg-action-btn"
                              title="Edit message"
                              onClick={() => {
                                setEditingMsgId(msg.id);
                                setEditDraft(msg.body);
                              }}
                            >
                              Edit
                            </button>
                          )}
                          {(msg.author_id === directory?.current_user?.id ||
                            ['owner', 'admin'].includes(directory?.current_user?.role || '')) && (
                            <>
                              <button
                                type="button"
                                className="dc-msg-action-btn"
                                title={msg.pinned ? 'Unpin' : 'Pin'}
                                onClick={() => void togglePin(msg)}
                              >
                                {msg.pinned ? 'Unpin' : 'Pin'}
                              </button>
                              <button
                                type="button"
                                className="dc-msg-action-btn"
                                title="Delete message"
                                onClick={() => void deleteMsg(msg)}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  </div>
                );
              })}
              <div ref={feedEndRef} />
            </div>

            {/* Bottom Discord-Style Message Composer with Slash + @Mention Autocomplete & Attachments */}
            <div className="dc-composer-area">
              {slashCandidates.length > 0 && (
                <div className="dc-mention-menu" role="listbox" aria-label="Slash commands">
                  {slashCandidates.map((sc, idx) => (
                    <button
                      key={sc.cmd}
                      type="button"
                      className="dc-mention-option"
                      style={idx === menuHighlight ? { background: '#eef2ff' } : undefined}
                      onClick={() => {
                        setDraft(`${sc.cmd} `);
                        composerRef.current?.focus();
                      }}
                    >
                      <span className="dc-mention-opt-text">
                        <strong>{sc.cmd}</strong>
                        <small>{sc.desc}</small>
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {mentionCandidates.length > 0 && (
                <div className="dc-mention-menu" role="listbox" aria-label="Mention suggestions">
                  {mentionCandidates.map((cand, idx) => (
                    <button
                      key={cand.handle}
                      type="button"
                      className="dc-mention-option"
                      style={idx === menuHighlight ? { background: '#eef2ff' } : undefined}
                      onClick={() => insertMention(cand.handle)}
                    >
                      <span
                        className={
                          cand.isAgent
                            ? 'dc-avatar-wrap dc-avatar-xs dc-avatar-agent'
                            : 'dc-avatar-wrap dc-avatar-xs'
                        }
                      >
                        {cand.isAgent ? (
                          <Icon name="bolt" width={13} height={13} />
                        ) : cand.avatar ? (
                          <img src={cand.avatar} alt="" className="dc-avatar-img" />
                        ) : (
                          <span className="dc-avatar-fallback">{initialsOf(cand.label)}</span>
                        )}
                      </span>
                      <span className="dc-mention-opt-text">
                        <strong>@{cand.handle}</strong>
                        <small>{cand.sub}</small>
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {pendingAttachments.length > 0 && (
                <div className="dc-reply-bar" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {pendingAttachments.map((att, idx) => (
                    <span key={idx} style={{ fontSize: 12 }}>
                      📎 {att.name}{' '}
                      <button
                        type="button"
                        className="dc-close-xs"
                        onClick={() =>
                          setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {replyTo && (
                <div className="dc-reply-bar">
                  <span>
                    Replying to <strong>@{replyTo.author_username}</strong>:{' '}
                    {replyTo.body.slice(0, 80)}
                  </span>
                  <button
                    type="button"
                    className="dc-close-xs"
                    aria-label="Cancel reply"
                    onClick={() => setReplyTo(null)}
                  >
                    ×
                  </button>
                </div>
              )}

              <form className="dc-composer-box" onSubmit={sendMessage}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf,.txt,.csv"
                  style={{ display: 'none' }}
                  onChange={handleFileAttach}
                />
                <button
                  type="button"
                  className="dc-composer-plus"
                  title="Attach image or file (up to 450 KB)"
                  aria-label="Attach file"
                  onClick={() => fileInputRef.current?.click()}
                >
                  +
                </button>
                <textarea
                  ref={composerRef}
                  rows={1}
                  className="dc-composer-input"
                  aria-label={`Message #${activeChannel?.name || 'channel'}`}
                  placeholder={`Message #${activeChannel?.name || 'general'} — type / for commands or @${agentHandle}`}
                  value={draft}
                  disabled={sending}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    const activeMenuLen = slashCandidates.length || mentionCandidates.length;
                    if (activeMenuLen > 0) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setMenuHighlight((h) => (h + 1) % activeMenuLen);
                        return;
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setMenuHighlight((h) => (h - 1 + activeMenuLen) % activeMenuLen);
                        return;
                      }
                      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                        e.preventDefault();
                        if (slashCandidates.length > 0) {
                          setDraft(`${slashCandidates[menuHighlight]?.cmd || slashCandidates[0].cmd} `);
                        } else if (mentionCandidates.length > 0) {
                          insertMention(mentionCandidates[menuHighlight]?.handle || mentionCandidates[0].handle);
                        }
                        return;
                      }
                    }
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                />
                <button
                  type="submit"
                  className="dc-composer-send"
                  disabled={sending || !draft.trim()}
                >
                  {sending ? '…' : 'Send'}
                </button>
              </form>
            </div>
          </div>

          {showPinned && (
            <aside className="dc-members-pane" aria-label="Pinned messages">
              <h4>PINNED MESSAGES — {pinnedMessages.length}</h4>
              {pinnedMessages.length === 0 ? (
                <p style={{ fontSize: 12.5, color: '#64748b' }}>
                  No pinned messages in this channel yet. Hover any message and click Pin.
                </p>
              ) : (
                pinnedMessages.map((pm) => (
                  <div
                    key={pm.id}
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      border: '1px solid #e2e8f0',
                      marginBottom: 8,
                      cursor: 'pointer',
                    }}
                    onClick={() => {
                      document
                        .getElementById(`msg-${pm.id}`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 600 }}>
                      {pm.author_name} · <span style={{ color: '#64748b' }}>{formatShortTime(pm.created_at)}</span>
                    </div>
                    <div style={{ fontSize: 12.5, marginTop: 4 }}>{pm.body.slice(0, 180)}</div>
                  </div>
                ))
              )}
            </aside>
          )}

          {showMembers && (
            <aside className="dc-members-pane" aria-label="Workspace members">
              <h4>AUTONOMOUS AGENT — 1</h4>
              <button
                type="button"
                className="dc-member-item dc-member-btn"
                onClick={() => insertMention(agentHandle)}
                title={`Mention @${agentHandle} in this channel`}
              >
                <div className="dc-avatar-wrap dc-avatar-sm dc-avatar-agent">
                  <Icon name="bolt" width={15} height={15} />
                  <span className="dc-status-dot" />
                </div>
                <div>
                  <strong>{agentDisplayName}</strong>
                  <small>@{agentHandle} · Sandboxed</small>
                </div>
              </button>

              <h4>MEMBERS — {directory?.members.length || 0}</h4>
              {(directory?.members || []).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="dc-member-item dc-member-btn"
                  onClick={() => insertMention(m.username)}
                  title={`Mention @${m.username} in this channel`}
                >
                  <div className="dc-avatar-wrap dc-avatar-sm">
                    {m.avatar_url ? (
                      <img src={m.avatar_url} alt={m.display_name} className="dc-avatar-img" />
                    ) : (
                      <span className="dc-avatar-fallback">{initialsOf(m.display_name)}</span>
                    )}
                    <span className="dc-status-dot" />
                  </div>
                  <div>
                    <strong>{m.display_name}</strong>
                    <small>
                      @{m.username} · {m.role}
                    </small>
                  </div>
                </button>
              ))}
            </aside>
          )}
        </div>
      </div>
    </section>
  );
}
