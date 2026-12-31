import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowUp,
  Bot,
  Check,
  ChevronLeft,
  Hash,
  MessageSquare,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  Reply,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import { BottomSheet } from '../components/BottomSheet';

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

interface MessageReaction {
  emoji: string;
  count: number;
  reacted: boolean;
  reactors?: string[];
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
  author_avatar_url?: string;
  author_role: string;
  reply_to: string | null;
  reply_preview: {
    id: string;
    author_name: string;
    author_username: string;
    is_agent: boolean;
    body: string;
  } | null;
  attachments?: MessageAttachment[];
  reactions?: MessageReaction[];
  pinned?: boolean;
  edited_at?: string | null;
  agent_run?: {
    run_id: string;
    status: string;
    tool_name: string;
    approval_id: string | null;
    credits_used?: number;
  } | null;
  created_at: string;
}

const QUICK_EMOJIS = ['👍', '✅', '🔥', '👀', '🎉', '❤️'];

const SLASH_COMMANDS = [
  { cmd: '/recap', desc: 'Summarize recent messages in this channel' },
  { cmd: '/brief', desc: 'Get an executive business briefing' },
  { cmd: '/meeting', desc: 'Schedule a calendar meeting' },
  { cmd: '/task', desc: 'Create a Work project task' },
  { cmd: '/lead', desc: 'Log a new CRM lead' },
  { cmd: '/invoice', desc: 'Draft a customer invoice' },
  { cmd: '/stock', desc: 'Check inventory stock levels' },
];

function formatMsgTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function formatDayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function initialsOf(name: string): string {
  return (name || 'M')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}

function renderMessageBody(body: string, agentHandle: string) {
  return body.split('\n').map((line, lIdx) => {
    if (!line.trim()) return <div key={lIdx} style={{ height: 4 }} />;
    const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s]+|@[a-zA-Z0-9._-]+)/g);
    return (
      <div key={lIdx}>
        {tokens.map((part, idx) => {
          if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return <strong key={idx}>{part.slice(2, -2)}</strong>;
          }
          if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
            return (
              <code
                key={idx}
                className="mono"
                style={{
                  fontSize: '0.9em',
                  padding: '1px 5px',
                  borderRadius: 5,
                  background: 'var(--bg-surface)',
                }}
              >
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
                style={{ color: 'var(--brand-blue)', textDecoration: 'underline', wordBreak: 'break-all' }}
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
                style={{
                  fontWeight: 600,
                  color: isAgent ? 'var(--accent-fg)' : 'var(--brand-blue)',
                }}
              >
                {part}
              </span>
            );
          }
          return <span key={idx}>{part}</span>;
        })}
      </div>
    );
  });
}

export function ChatTab({
  api,
  scope,
  currency,
  onChannelModeChange,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  onChannelModeChange?: (inChannel: boolean) => void;
}) {
  const [directory, setDirectory] = useState<{
    workspace: { id: string; name: string; members_count: number };
    agent: { handle: string; display_name: string; can_configure: boolean };
    current_user: MemberProfile | null;
    members: MemberProfile[];
    channels: ChannelItem[];
  } | null>(null);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingDir, setLoadingDir] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [msgSearchOpen, setMsgSearchOpen] = useState(false);
  const [msgSearchQuery, setMsgSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [replyTo, setReplyTo] = useState<ChannelMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChannelMessage | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [showPinnedOnly, setShowPinnedOnly] = useState(false);
  const [showMembersSheet, setShowMembersSheet] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [actionMsg, setActionMsg] = useState<ChannelMessage | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prevMsgCount = useRef(0);

  const loadDirectory = useCallback(async () => {
    setError('');
    try {
      const res = await api('/work/channels');
      setDirectory(res);
    } catch (err) {
      setError((err as Error).message || 'Could not load workspace channels.');
    } finally {
      setLoadingDir(false);
    }
  }, [api]);

  const loadMessages = useCallback(
    async (channelId: string, silent = false, before?: string) => {
      if (!silent) setLoadingMsgs(true);
      try {
        const qs = before ? `?before=${encodeURIComponent(before)}` : '';
        const res = await api(`/work/channels/${encodeURIComponent(channelId)}/messages${qs}`);
        setHasMore(!!res.has_more);
        if (before) {
          setMessages((prev) => {
            const ids = new Set(prev.map((m) => m.id));
            const older = (res.data || []).filter((m: ChannelMessage) => !ids.has(m.id));
            return [...older, ...prev];
          });
        } else {
          setMessages(res.data || []);
          void api(`/work/channels/${encodeURIComponent(channelId)}/read`, 'POST', {})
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
      } catch (err) {
        if (!silent) setError((err as Error).message || 'Could not load messages.');
      } finally {
        if (!silent) setLoadingMsgs(false);
      }
    },
    [api],
  );

  useEffect(() => {
    setActiveChannelId(null);
    setMessages([]);
    setLoadingDir(true);
    void loadDirectory();
  }, [scope, loadDirectory]);

  useEffect(() => {
    onChannelModeChange?.(!!activeChannelId);
    return () => onChannelModeChange?.(false);
  }, [activeChannelId, onChannelModeChange]);

  useEffect(() => {
    if (!activeChannelId) return;
    setReplyTo(null);
    setEditingMsg(null);
    setShowPinnedOnly(false);
    setMsgSearchOpen(false);
    setMsgSearchQuery('');
    prevMsgCount.current = 0;
    void loadMessages(activeChannelId, false);
    const id = window.setInterval(() => {
      if (!document.hidden) void loadMessages(activeChannelId, true);
    }, 10_000);
    return () => window.clearInterval(id);
  }, [activeChannelId, loadMessages]);

  useEffect(() => {
    if (activeChannelId && messages.length > prevMsgCount.current) {
      endRef.current?.scrollIntoView({ behavior: prevMsgCount.current === 0 ? 'auto' : 'smooth' });
    }
    prevMsgCount.current = messages.length;
  }, [activeChannelId, messages.length]);

  const activeChannel = useMemo(
    () => directory?.channels.find((c) => c.id === activeChannelId) || null,
    [directory, activeChannelId],
  );

  const agentHandle = directory?.agent?.handle || 'workspace-agent';
  const canCreateChannel = ['owner', 'admin', 'operations'].includes(
    directory?.current_user?.role || '',
  );

  const mentionToken = useMemo(() => {
    const m = draft.match(/(?:^|\s)@([a-zA-Z0-9._-]*)$/);
    return m ? m[1].toLowerCase() : null;
  }, [draft]);

  const slashToken = useMemo(() => {
    if (!draft.startsWith('/') || draft.includes(' ')) return null;
    return draft.toLowerCase();
  }, [draft]);

  const mentionSuggestions = useMemo(() => {
    if (mentionToken === null) return [];
    const items = [
      { handle: agentHandle, label: directory?.agent?.display_name || 'Workspace Agent', isAgent: true },
      ...(directory?.members || []).map((m) => ({ handle: m.username, label: m.display_name, isAgent: false })),
    ];
    return items
      .filter((x) => !mentionToken || x.handle.toLowerCase().includes(mentionToken) || x.label.toLowerCase().includes(mentionToken))
      .slice(0, 5);
  }, [mentionToken, agentHandle, directory]);

  const slashSuggestions = useMemo(() => {
    if (slashToken === null) return [];
    return SLASH_COMMANDS.filter((c) => c.cmd.startsWith(slashToken)).slice(0, 5);
  }, [slashToken]);

  function applyMention(handle: string) {
    setDraft((prev) =>
      /(?:^|\s)@[a-zA-Z0-9._-]*$/.test(prev)
        ? prev.replace(/@[a-zA-Z0-9._-]*$/, `@${handle} `)
        : `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${handle} `,
    );
  }

  function handleAttachFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 450_000) {
      setError('Attachments must be 450 KB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setPendingAttachments((prev) =>
        prev.length >= 4
          ? prev
          : [
              ...prev,
              {
                name: file.name,
                mime: file.type || 'application/octet-stream',
                size_bytes: file.size,
                data_url: dataUrl,
              },
            ],
      );
    };
    reader.readAsDataURL(file);
  }

  async function sendMessage(e: FormEvent) {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || !activeChannelId || sending) return;
    setSending(true);
    setError('');
    try {
      const res = await api(`/work/channels/${encodeURIComponent(activeChannelId)}/messages`, 'POST', {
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
        if (res.agent_reply && !next.some((m) => m.id === res.agent_reply.id)) next.push(res.agent_reply);
        return next;
      });
      void loadDirectory();
    } catch (err) {
      setError((err as Error).message || 'Could not send message.');
    } finally {
      setSending(false);
    }
  }

  async function createChannel(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const name = String(fd.name || '').trim();
    if (!name) return;
    setError('');
    try {
      const created = await api('/work/channels', 'POST', {
        name,
        category: String(fd.category || 'DISCUSSIONS'),
        topic: String(fd.topic || '').trim(),
        icon: 'hash',
      });
      setCreateOpen(false);
      await loadDirectory();
      setActiveChannelId(created.id);
    } catch (err) {
      setError((err as Error).message || 'Could not create channel.');
    }
  }

  async function toggleReaction(msg: ChannelMessage, emoji: string) {
    if (!activeChannelId) return;
    try {
      const updated = await api(
        `/work/channels/${encodeURIComponent(activeChannelId)}/messages/${encodeURIComponent(msg.id)}/reactions`,
        'POST',
        { emoji },
      );
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, ...updated } : m)));
      setActionMsg(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function togglePin(msg: ChannelMessage) {
    if (!activeChannelId) return;
    try {
      const updated = await api(
        `/work/channels/${encodeURIComponent(activeChannelId)}/messages/${encodeURIComponent(msg.id)}`,
        'PATCH',
        { pinned: !msg.pinned },
      );
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, ...updated } : m)));
      setActionMsg(null);
      setNotice(updated.pinned ? 'Message pinned.' : 'Message unpinned.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!activeChannelId || !editingMsg || !editDraft.trim()) return;
    try {
      const updated = await api(
        `/work/channels/${encodeURIComponent(activeChannelId)}/messages/${encodeURIComponent(editingMsg.id)}`,
        'PATCH',
        { body: editDraft.trim() },
      );
      setMessages((prev) => prev.map((m) => (m.id === editingMsg.id ? { ...m, ...updated } : m)));
      setEditingMsg(null);
      setEditDraft('');
      setNotice('Message updated.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function deleteMessage(msg: ChannelMessage) {
    if (!activeChannelId) return;
    if (!window.confirm('Delete this message? This cannot be undone.')) return;
    try {
      await api(
        `/work/channels/${encodeURIComponent(activeChannelId)}/messages/${encodeURIComponent(msg.id)}`,
        'DELETE',
      );
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      setActionMsg(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function decideApproval(approvalId: string, decision: 'approve' | 'reject') {
    if (!activeChannelId) return;
    setDecidingId(approvalId);
    try {
      await api(`/agent/approvals/${approvalId}/decide`, 'POST', { decision, note: '' });
      setNotice(decision === 'approve' ? 'Action approved and executed.' : 'Action rejected.');
      await loadMessages(activeChannelId, true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDecidingId(null);
    }
  }

  const groupedChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (directory?.channels || []).filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.topic.toLowerCase().includes(q),
    );
    const dms = list.filter((c) => c.id.startsWith('dm:'));
    const projects = list.filter((c) => c.id.startsWith('project:'));
    const regular = list.filter((c) => !c.id.startsWith('dm:') && !c.id.startsWith('project:'));
    return { regular, projects, dms };
  }, [directory, query]);

  // =========================================================================
  // VIEW 1: CHANNELS & DIRECT MESSAGES DIRECTORY
  // =========================================================================
  if (!activeChannelId) {
    return (
      <>
        <div className="m-section-head">
          <div>
            <h2 className="m-section-title" style={{ textTransform: 'none', fontSize: 'var(--fs-hero)', color: 'var(--fg)' }}>
              Team Chat
            </h2>
            <div className="m-row-sub">
              {directory?.workspace?.name || 'Workspace'} · {directory?.members?.length || 1} members · @{agentHandle}
            </div>
          </div>
          {canCreateChannel && (
            <button type="button" className="m-btn m-btn-primary m-btn-sm" onClick={() => setCreateOpen(true)}>
              <Plus size={14} /> Channel
            </button>
          )}
        </div>

        <div className="m-search-bar" style={{ marginBottom: 14 }}>
          <Search size={15} color="var(--fg-muted)" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search channels, projects, or teammates…"
            aria-label="Search channels"
          />
        </div>

        {error && <div className="m-alert is-error">{error}</div>}

        {loadingDir ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="m-skeleton" />
            <div className="m-skeleton" />
            <div className="m-skeleton" />
          </div>
        ) : (
          <>
            <section className="m-section">
              <div className="m-section-head">
                <h3 className="m-section-title">Channels</h3>
                <span className="m-row-sub">{groupedChannels.regular.length}</span>
              </div>
              <div className="m-flat-list">
                {groupedChannels.regular.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    className="m-row"
                    onClick={() => setActiveChannelId(ch.id)}
                  >
                    <span className="m-row-icon tone-green">
                      <Hash size={15} />
                    </span>
                    <div className="m-row-body">
                      <div className="m-row-title" style={ch.unread_count ? { fontWeight: 700 } : undefined}>
                        #{ch.name}
                      </div>
                      <div className="m-row-sub">{ch.topic || ch.category}</div>
                    </div>
                    {ch.unread_count ? (
                      <span className="m-unread-badge">{ch.unread_count}</span>
                    ) : (
                      <span className="m-row-sub tabular">{ch.message_count || ''}</span>
                    )}
                  </button>
                ))}
              </div>
            </section>

            {groupedChannels.projects.length > 0 && (
              <section className="m-section">
                <div className="m-section-head">
                  <h3 className="m-section-title">Project Channels</h3>
                  <span className="m-row-sub">{groupedChannels.projects.length}</span>
                </div>
                <div className="m-flat-list">
                  {groupedChannels.projects.map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      className="m-row"
                      onClick={() => setActiveChannelId(ch.id)}
                    >
                      <span className="m-row-icon tone-blue">
                        <Hash size={15} />
                      </span>
                      <div className="m-row-body">
                        <div className="m-row-title">#{ch.name}</div>
                        <div className="m-row-sub">{ch.topic}</div>
                      </div>
                      {ch.unread_count ? (
                        <span className="m-unread-badge">{ch.unread_count}</span>
                      ) : (
                        <span className="m-row-sub tabular">{ch.message_count || ''}</span>
                      )}
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="m-section">
              <div className="m-section-head">
                <h3 className="m-section-title">Direct Messages</h3>
                <span className="m-row-sub">{groupedChannels.dms.length}</span>
              </div>
              {groupedChannels.dms.length === 0 ? (
                <div className="m-empty">
                  <Users size={20} />
                  <p className="m-empty-title">No teammates yet</p>
                  <span>Invite team members in Apps → Team to start private 1:1 conversations.</span>
                </div>
              ) : (
                <div className="m-flat-list">
                  {groupedChannels.dms.map((dm) => (
                    <button
                      key={dm.id}
                      type="button"
                      className="m-row"
                      onClick={() => setActiveChannelId(dm.id)}
                    >
                      <span className="m-row-icon tone-purple" style={{ borderRadius: 999, overflow: 'hidden', fontSize: 12, fontWeight: 700 }}>
                        {dm.peer_avatar_url ? (
                          <img src={dm.peer_avatar_url} alt={dm.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          initialsOf(dm.name)
                        )}
                      </span>
                      <div className="m-row-body">
                        <div className="m-row-title" style={dm.unread_count ? { fontWeight: 700 } : undefined}>
                          {dm.name}
                        </div>
                        <div className="m-row-sub">@{dm.peer_username} · {dm.peer_role}</div>
                      </div>
                      {dm.unread_count ? (
                        <span className="m-unread-badge">{dm.unread_count}</span>
                      ) : (
                        <span className="m-row-sub tabular">{dm.message_count || ''}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        <BottomSheet open={createOpen} onClose={() => setCreateOpen(false)} title="Create Channel">
          <form onSubmit={createChannel} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="m-field">
              <span className="m-field-label">Channel name</span>
              <input className="m-input" name="name" required placeholder="sales-ops" />
            </label>
            <label className="m-field">
              <span className="m-field-label">Category</span>
              <select className="m-select" name="category" defaultValue="DISCUSSIONS">
                <option value="DISCUSSIONS">Discussions</option>
                <option value="OPERATIONS">Operations</option>
                <option value="PROJECTS">Projects</option>
                <option value="INFO">Info</option>
              </select>
            </label>
            <label className="m-field">
              <span className="m-field-label">Topic (optional)</span>
              <input className="m-input" name="topic" placeholder="What is this channel for?" />
            </label>
            <button type="submit" className="m-btn m-btn-primary m-btn-block">
              Create Channel
            </button>
          </form>
        </BottomSheet>
      </>
    );
  }

  // =========================================================================
  // VIEW 2: ACTIVE CHANNEL / DM STREAM WITH DISCORD POLISH
  // =========================================================================
  const pinnedCount = messages.filter((m) => m.pinned).length;
  const visibleMessages = messages.filter((m) => {
    if (showPinnedOnly && !m.pinned) return false;
    const q = msgSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      m.body.toLowerCase().includes(q) ||
      m.author_name.toLowerCase().includes(q) ||
      m.author_username.toLowerCase().includes(q)
    );
  });
  const isDmChannel = activeChannelId.startsWith('dm:');

  return (
    <>
      <div className="m-subbar">
        <button
          type="button"
          className="m-back-btn"
          aria-label="Back to channels"
          onClick={() => setActiveChannelId(null)}
        >
          <ChevronLeft size={18} />
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="m-subbar-title">
            {isDmChannel ? activeChannel?.name || 'Direct Message' : `#${activeChannel?.name || 'channel'}`}
          </h2>
          <div className="m-row-sub">
            {activeChannel?.topic || `Tag @${agentHandle} or type /recap`}
          </div>
        </div>
        <button
          type="button"
          className={`m-icon-pill${msgSearchOpen ? ' is-active' : ''}`}
          aria-label="Search messages"
          onClick={() => {
            setMsgSearchOpen((v) => !v);
            if (msgSearchOpen) setMsgSearchQuery('');
          }}
        >
          <Search size={15} />
        </button>
        <button
          type="button"
          className={`m-icon-pill${showPinnedOnly ? ' is-active' : ''}`}
          aria-label="Pinned messages"
          onClick={() => setShowPinnedOnly((v) => !v)}
        >
          <Pin size={14} />
          {pinnedCount > 0 && <span style={{ fontSize: 11, fontWeight: 700 }}>{pinnedCount}</span>}
        </button>
        <button
          type="button"
          className="m-icon-pill"
          aria-label="Workspace members"
          onClick={() => setShowMembersSheet(true)}
        >
          <Users size={15} />
        </button>
      </div>

      {msgSearchOpen && (
        <div className="m-search-bar" style={{ marginBottom: 10 }}>
          <Search size={14} color="var(--fg-muted)" />
          <input
            type="search"
            value={msgSearchQuery}
            onChange={(e) => setMsgSearchQuery(e.target.value)}
            placeholder="Search messages in this channel…"
            autoFocus
          />
          {msgSearchQuery && (
            <button type="button" aria-label="Clear search" onClick={() => setMsgSearchQuery('')}>
              <X size={14} />
            </button>
          )}
        </div>
      )}

      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

      {hasMore && messages.length > 0 && (
        <div style={{ textAlign: 'center', marginBottom: 10 }}>
          <button
            type="button"
            className="m-btn m-btn-secondary m-btn-sm"
            onClick={() => void loadMessages(activeChannelId, false, messages[0].created_at)}
          >
            Load earlier messages
          </button>
        </div>
      )}

      {loadingMsgs && messages.length === 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : visibleMessages.length === 0 ? (
        <div className="m-empty">
          <MessageSquare size={22} />
          <p className="m-empty-title">
            {showPinnedOnly
              ? 'No pinned messages'
              : msgSearchQuery
                ? 'No matching messages'
                : `Welcome to ${isDmChannel ? activeChannel?.name : '#' + (activeChannel?.name || 'channel')}`}
          </p>
          <span>
            {showPinnedOnly
              ? 'Tap any message to pin important decisions.'
              : `Say hello, type /recap, or tag @${agentHandle} to ask the workspace agent.`}
          </span>
        </div>
      ) : (
        <div className="m-agent-feed" style={{ gap: 6 }}>
          {visibleMessages.map((msg, idx) => {
            const prev = idx > 0 ? visibleMessages[idx - 1] : null;
            const day = formatDayLabel(msg.created_at);
            const showDay = !prev || formatDayLabel(prev.created_at) !== day;
            const isGrouped =
              !showDay &&
              !!prev &&
              prev.author_id === msg.author_id &&
              !msg.reply_preview &&
              !msg.is_agent &&
              Date.parse(msg.created_at) - Date.parse(prev.created_at) < 5 * 60_000;

            return (
              <div key={msg.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {showDay && (
                  <div
                    style={{
                      textAlign: 'center',
                      fontSize: 'var(--fs-sub)',
                      color: 'var(--fg-muted)',
                      padding: '8px 0 4px',
                      fontWeight: 600,
                    }}
                  >
                    {day}
                  </div>
                )}

                <article
                  onClick={() => setActionMsg(msg)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    padding: isGrouped ? '2px 0' : '8px 0 4px',
                    cursor: 'pointer',
                  }}
                >
                  {msg.reply_preview && (
                    <div
                      style={{
                        fontSize: 'var(--fs-sub)',
                        color: 'var(--fg-muted)',
                        paddingLeft: 8,
                        marginLeft: 34,
                        borderLeft: '2px solid var(--border-strong)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      Replying to <strong>@{msg.reply_preview.author_username}</strong>: {msg.reply_preview.body}
                    </div>
                  )}

                  {!isGrouped && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <span
                          className={`m-row-icon ${msg.is_agent ? 'tone-green' : 'tone-blue'}`}
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 700,
                            overflow: 'hidden',
                          }}
                        >
                          {msg.is_agent ? (
                            <Bot size={14} />
                          ) : msg.author_avatar_url ? (
                            <img
                              src={msg.author_avatar_url}
                              alt={msg.author_name}
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          ) : (
                            initialsOf(msg.author_name)
                          )}
                        </span>
                        <strong
                          style={{
                            fontSize: 'var(--fs-title)',
                            fontWeight: 650,
                            color: msg.is_agent ? 'var(--accent-fg)' : 'var(--fg)',
                          }}
                        >
                          {msg.author_name}
                        </strong>
                        {msg.pinned && <Pin size={11} color="var(--accent-fg)" />}
                        <span style={{ fontSize: 'var(--fs-sub)', color: 'var(--fg-muted)' }}>
                          {formatMsgTime(msg.created_at)}
                          {msg.edited_at ? ' · edited' : ''}
                        </span>
                      </div>
                      <span
                        aria-hidden="true"
                        style={{ fontSize: 16, color: 'var(--fg-muted)', padding: '0 6px', lineHeight: 1 }}
                      >
                        ···
                      </span>
                    </div>
                  )}

                  <div className="m-agent-answer" style={{ paddingLeft: 36 }}>
                    {renderMessageBody(msg.body, agentHandle)}
                    {isGrouped && msg.edited_at && (
                      <span style={{ fontSize: 11, color: 'var(--fg-muted)', marginLeft: 5 }}>(edited)</span>
                    )}
                  </div>

                  {Array.isArray(msg.attachments) && msg.attachments.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingLeft: 36, marginTop: 4 }}>
                      {msg.attachments.map((att, aIdx) =>
                        att.mime.startsWith('image/') ? (
                          <img
                            key={aIdx}
                            src={att.data_url}
                            alt={att.name}
                            onClick={(ev) => ev.stopPropagation()}
                            style={{ maxWidth: 220, maxHeight: 160, borderRadius: 10, border: '1px solid var(--border)' }}
                          />
                        ) : (
                          <a
                            key={aIdx}
                            href={att.data_url}
                            download={att.name}
                            onClick={(ev) => ev.stopPropagation()}
                            className="m-chip"
                          >
                            📎 {att.name}
                          </a>
                        ),
                      )}
                    </div>
                  )}

                  {msg.agent_run?.approval_id && msg.agent_run.status === 'awaiting_approval' && (
                    <div
                      onClick={(ev) => ev.stopPropagation()}
                      style={{ marginLeft: 36, marginTop: 6, display: 'flex', gap: 8 }}
                    >
                      <button
                        type="button"
                        className="m-btn m-btn-primary m-btn-sm"
                        style={{ flex: 1 }}
                        disabled={decidingId === msg.agent_run.approval_id}
                        onClick={() => void decideApproval(msg.agent_run!.approval_id!, 'approve')}
                      >
                        <Check size={14} /> Approve
                      </button>
                      <button
                        type="button"
                        className="m-btn m-btn-secondary m-btn-sm"
                        style={{ flex: 1 }}
                        disabled={decidingId === msg.agent_run.approval_id}
                        onClick={() => void decideApproval(msg.agent_run!.approval_id!, 'reject')}
                      >
                        <X size={14} /> Reject
                      </button>
                    </div>
                  )}

                  {Array.isArray(msg.reactions) && msg.reactions.length > 0 && (
                    <div
                      onClick={(ev) => ev.stopPropagation()}
                      style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingLeft: 36, marginTop: 4 }}
                    >
                      {msg.reactions.map((rx) => (
                        <button
                          key={rx.emoji}
                          type="button"
                          className={`m-chip${rx.reacted ? ' is-active' : ''}`}
                          onClick={() => void toggleReaction(msg, rx.emoji)}
                        >
                          {rx.emoji} {rx.count}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              </div>
            );
          })}
          <div ref={endRef} />
        </div>
      )}

      {/* Floating Glass Channel Composer */}
      <div className="m-composer-dock">
        {(mentionSuggestions.length > 0 || slashSuggestions.length > 0) && (
          <div
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              borderRadius: 14,
              padding: 6,
              marginBottom: 8,
              boxShadow: 'var(--shadow-float)',
            }}
          >
            {slashSuggestions.map((sc) => (
              <button
                key={sc.cmd}
                type="button"
                className="m-row"
                style={{ minHeight: 40, padding: '6px 10px' }}
                onClick={() => setDraft(`${sc.cmd} `)}
              >
                <strong style={{ fontSize: 13 }}>{sc.cmd}</strong>
                <span className="m-row-sub" style={{ marginLeft: 8 }}>{sc.desc}</span>
              </button>
            ))}
            {mentionSuggestions.map((mc) => (
              <button
                key={mc.handle}
                type="button"
                className="m-row"
                style={{ minHeight: 40, padding: '6px 10px' }}
                onClick={() => applyMention(mc.handle)}
              >
                <strong style={{ fontSize: 13 }}>@{mc.handle}</strong>
                <span className="m-row-sub" style={{ marginLeft: 8 }}>{mc.label}</span>
              </button>
            ))}
          </div>
        )}

        {pendingAttachments.length > 0 && (
          <div className="m-chips" style={{ marginBottom: 6 }}>
            {pendingAttachments.map((att, idx) => (
              <span key={idx} className="m-chip">
                📎 {att.name}
                <button
                  type="button"
                  aria-label="Remove attachment"
                  onClick={() => setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        {replyTo && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 12px',
              marginBottom: 6,
              borderRadius: 12,
              background: 'var(--bg-surface)',
              fontSize: 12.5,
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Replying to <strong>@{replyTo.author_username}</strong>: {replyTo.body.slice(0, 60)}
            </span>
            <button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(null)}>
              <X size={15} />
            </button>
          </div>
        )}

        <form className="m-composer-pill" onSubmit={sendMessage}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.pdf,.txt,.csv"
            style={{ display: 'none' }}
            onChange={handleAttachFile}
          />
          <button
            type="button"
            className="m-composer-tool"
            aria-label="Attach file or image"
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip size={17} />
          </button>
          <button
            type="button"
            className="m-composer-tool"
            aria-label={`Mention @${agentHandle}`}
            onClick={() => applyMention(agentHandle)}
          >
            <Bot size={17} />
          </button>
          <input
            type="text"
            className="m-composer-input"
            value={draft}
            disabled={sending}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Message ${isDmChannel ? activeChannel?.name : '#' + (activeChannel?.name || 'channel')}…`}
          />
          <button type="submit" className="m-composer-send" disabled={sending || !draft.trim()} aria-label="Send message">
            <ArrowUp size={17} />
          </button>
        </form>
      </div>

      {/* Message Actions Sheet */}
      <BottomSheet open={!!actionMsg} onClose={() => setActionMsg(null)} title="Message Actions">
        {actionMsg && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-around', gap: 6 }}>
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  className="m-btn m-btn-secondary"
                  style={{ flex: 1, minHeight: 44, fontSize: 18, padding: 0 }}
                  onClick={() => void toggleReaction(actionMsg, em)}
                >
                  {em}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="m-btn m-btn-secondary m-btn-block"
              onClick={() => {
                setReplyTo(actionMsg);
                setActionMsg(null);
              }}
            >
              <Reply size={15} /> Reply
            </button>
            {actionMsg.author_id === directory?.current_user?.id && !actionMsg.is_agent && (
              <button
                type="button"
                className="m-btn m-btn-secondary m-btn-block"
                onClick={() => {
                  setEditingMsg(actionMsg);
                  setEditDraft(actionMsg.body);
                  setActionMsg(null);
                }}
              >
                <Pencil size={15} /> Edit message
              </button>
            )}
            {(actionMsg.author_id === directory?.current_user?.id ||
              ['owner', 'admin'].includes(directory?.current_user?.role || '')) && (
              <>
                <button
                  type="button"
                  className="m-btn m-btn-secondary m-btn-block"
                  onClick={() => void togglePin(actionMsg)}
                >
                  <Pin size={15} /> {actionMsg.pinned ? 'Unpin message' : 'Pin message'}
                </button>
                <button
                  type="button"
                  className="m-btn m-btn-danger m-btn-block"
                  onClick={() => void deleteMessage(actionMsg)}
                >
                  <Trash2 size={15} /> Delete message
                </button>
              </>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Edit Message Sheet */}
      <BottomSheet open={!!editingMsg} onClose={() => setEditingMsg(null)} title="Edit Message">
        <form onSubmit={saveEdit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <textarea
            className="m-input"
            rows={4}
            value={editDraft}
            onChange={(e) => setEditDraft(e.target.value)}
            required
          />
          <button type="submit" className="m-btn m-btn-primary m-btn-block">
            Save Changes
          </button>
        </form>
      </BottomSheet>

      {/* Members & Quick DM Sheet */}
      <BottomSheet open={showMembersSheet} onClose={() => setShowMembersSheet(false)} title="Workspace Members">
        <div className="m-flat-list" style={{ margin: 0 }}>
          {(directory?.members || []).map((m) => {
            const dm = directory?.channels.find((c) => c.id.startsWith('dm:') && c.peer_id === m.id);
            return (
              <button
                key={m.id}
                type="button"
                className="m-row"
                onClick={() => {
                  if (dm) {
                    setActiveChannelId(dm.id);
                    setShowMembersSheet(false);
                  }
                }}
              >
                <span className="m-row-icon tone-blue" style={{ borderRadius: 999, overflow: 'hidden', fontSize: 11, fontWeight: 700 }}>
                  {m.avatar_url ? (
                    <img src={m.avatar_url} alt={m.display_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    initialsOf(m.display_name)
                  )}
                </span>
                <div className="m-row-body">
                  <div className="m-row-title">{m.display_name}</div>
                  <div className="m-row-sub">@{m.username} · {m.role}</div>
                </div>
                {dm && <span className="m-row-sub">DM →</span>}
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </>
  );
}
