import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowUp,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Hash,
  MessageSquare,
  MoreHorizontal,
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
import { prepareChatAttachment } from '../lib/chatAttachments';
import { BottomSheet } from '../components/BottomSheet';
import { RichMessageBody } from '../components/RichMessageBody';

interface ChannelItem {
  id: string;
  slug: string;
  name: string;
  category: string;
  topic: string;
  icon: string;
  message_count: number;
  unread_count?: number;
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

/** Keep RFC 3986 legal colons unencoded so Cloudflare gateway never blocks channel IDs like default:announcements. */
function encodeChannelPath(id: string): string {
  return encodeURIComponent(id).replace(/%3A/gi, ':');
}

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

export function ChatTab({
  api,
  scope,
  currency,
  onChannelModeChange,
  onNotificationsChanged,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  onChannelModeChange?: (inChannel: boolean) => void;
  onNotificationsChanged?: () => void;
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
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const prevMsgCount = useRef(0);
  const activeChannelRef = useRef<string | null>(null);

  const markChannelRead = useCallback(
    (channelId: string) => {
      // Optimistically clear the unread badge immediately in the UI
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
      void api(`/work/channels/${encodeChannelPath(channelId)}/read`, 'POST', {})
        .then(() => {
          onNotificationsChanged?.();
        })
        .catch(() => undefined);
    },
    [api, onNotificationsChanged],
  );

  const openChannel = useCallback(
    (channelId: string) => {
      markChannelRead(channelId);
      setActiveChannelId(channelId);
    },
    [markChannelRead],
  );

  const loadDirectory = useCallback(async () => {
    setError('');
    try {
      const res = await api('/work/channels');
      // Team Chat uses workspace and project channels only (no DMs).
      const channels = Array.isArray(res?.channels)
        ? res.channels.filter((c: ChannelItem) => !String(c.id || '').startsWith('dm:'))
        : [];
      setDirectory({ ...res, channels });
    } catch (err) {
      setError((err as Error).message || 'Could not load workspace channels.');
    } finally {
      setLoadingDir(false);
    }
  }, [api]);

  const loadMessages = useCallback(
    async (channelId: string, silent = false, before?: string) => {
      if (!silent) {
        setLoadingMsgs(true);
        setError('');
      }
      try {
        const qs = before ? `?before=${encodeURIComponent(before)}` : '';
        const res = await api(`/work/channels/${encodeChannelPath(channelId)}/messages${qs}`);
        if (activeChannelRef.current !== channelId) return;
        setHasMore(!!res.has_more);
        if (before) {
          setMessages((prev) => {
            const ids = new Set(prev.map((m) => m.id));
            const older = (res.data || []).filter((m: ChannelMessage) => !ids.has(m.id));
            return [...older, ...prev];
          });
        } else {
          setMessages(res.data || []);
          markChannelRead(channelId);
        }
      } catch (err) {
        if (!silent && activeChannelRef.current === channelId) {
          setError((err as Error).message || 'Could not load messages.');
        }
      } finally {
        if (!silent && activeChannelRef.current === channelId) {
          setLoadingMsgs(false);
        }
      }
    },
    [api, markChannelRead],
  );

  useEffect(() => {
    activeChannelRef.current = null;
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
    activeChannelRef.current = activeChannelId;
    if (!activeChannelId) return;
    // Clear previous channel messages immediately so stale messages never bleed across channels
    setMessages([]);
    setHasMore(false);
    setError('');
    setNotice('');
    setReplyTo(null);
    setEditingMsg(null);
    setShowPinnedOnly(false);
    setMsgSearchOpen(false);
    setMsgSearchQuery('');
    prevMsgCount.current = 0;
    void loadMessages(activeChannelId, false);
    const id = window.setInterval(() => {
      if (!document.hidden && activeChannelRef.current === activeChannelId) {
        void loadMessages(activeChannelId, true);
      }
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
  const currentUserId = directory?.current_user?.id || '';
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
      {
        handle: agentHandle,
        label: directory?.agent?.display_name || 'Workspace Agent',
        isAgent: true,
      },
      ...(directory?.members || []).map((m) => ({
        handle: m.username,
        label: m.display_name,
        isAgent: false,
      })),
    ];
    return items
      .filter(
        (x) =>
          !mentionToken ||
          x.handle.toLowerCase().includes(mentionToken) ||
          x.label.toLowerCase().includes(mentionToken),
      )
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
    window.setTimeout(() => composerRef.current?.focus(), 40);
  }

  async function handleAttachFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const prepared = await prepareChatAttachment(file);
      setPendingAttachments((prev) => (prev.length >= 4 ? prev : [...prev, prepared]));
    } catch (err) {
      setError((err as Error).message || 'Could not attach selected file.');
    }
  }

  async function sendMessage(e?: FormEvent) {
    e?.preventDefault();
    const clean = draft.trim();
    if ((!clean && pendingAttachments.length === 0) || !activeChannelId || sending) return;
    setSending(true);
    setError('');
    try {
      const res = await api(`/work/channels/${encodeChannelPath(activeChannelId)}/messages`, 'POST', {
        body: clean || 'Shared an attachment',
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
        if (res.agent_reply && !next.some((m) => m.id === res.agent_reply.id)) {
          next.push(res.agent_reply);
        }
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
        `/work/channels/${encodeChannelPath(activeChannelId)}/messages/${encodeChannelPath(msg.id)}/reactions`,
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
        `/work/channels/${encodeChannelPath(activeChannelId)}/messages/${encodeChannelPath(msg.id)}`,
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
        `/work/channels/${encodeChannelPath(activeChannelId)}/messages/${encodeChannelPath(editingMsg.id)}`,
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
        `/work/channels/${encodeChannelPath(activeChannelId)}/messages/${encodeChannelPath(msg.id)}`,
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
      (c) =>
        !String(c.id || '').startsWith('dm:') &&
        (!q || c.name.toLowerCase().includes(q) || (c.topic || '').toLowerCase().includes(q)),
    );
    const projects = list.filter((c) => c.id.startsWith('project:'));
    const regular = list.filter((c) => !c.id.startsWith('project:'));
    return { regular, projects };
  }, [directory, query]);

  const totalUnread = useMemo(
    () =>
      (directory?.channels || []).reduce((sum, c) => sum + Number(c.unread_count || 0), 0),
    [directory],
  );

  // =========================================================================
  // VIEW 1: CHANNELS DIRECTORY (No DMs — Crisp Left-Aligned Discord Channels)
  // =========================================================================
  if (!activeChannelId) {
    return (
      <>
        <div className="m-ws-heading">
          <div style={{ minWidth: 0 }}>
            <span className="m-eyebrow">
              {directory?.workspace?.name || 'WORKSPACE'} · TEAM CHAT
            </span>
            <h1 className="m-page-title">Channels</h1>
            <p className="m-page-sub">
              {directory?.members?.length || 1} members · Mention @{agentHandle} in any channel
              {totalUnread > 0 ? ` · ${totalUnread} unread` : ''}
            </p>
          </div>
          {canCreateChannel && (
            <button
              type="button"
              className="m-btn m-btn-primary m-btn-sm"
              style={{ flexShrink: 0 }}
              onClick={() => setCreateOpen(true)}
            >
              <Plus size={14} /> Channel
            </button>
          )}
        </div>

        <div className="m-search-box">
          <Search size={15} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search workspace or project channels…"
            aria-label="Search channels"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </div>

        {error && (
          <div
            className="m-alert is-error"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
          >
            <span>{error}</span>
            <button type="button" aria-label="Dismiss error" onClick={() => setError('')}>
              <X size={14} />
            </button>
          </div>
        )}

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
                <h3 className="m-section-title">Workspace channels</h3>
                <span className="m-row-sub">{groupedChannels.regular.length}</span>
              </div>
              {groupedChannels.regular.length === 0 ? (
                <div className="m-empty">
                  <Hash size={20} />
                  <p className="m-empty-title">No matching channels</p>
                  <span>Try another search term or create a new channel above.</span>
                </div>
              ) : (
                <div className="m-flat-list">
                  {groupedChannels.regular.map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      className="m-chat-channel-row"
                      onClick={() => openChannel(ch.id)}
                    >
                      <span className="m-row-icon tone-green">
                        <Hash size={16} />
                      </span>
                      <div className="m-chat-channel-body">
                        <div
                          className="m-row-title"
                          style={ch.unread_count ? { fontWeight: 700 } : undefined}
                        >
                          #{ch.name}
                        </div>
                        <div className="m-row-sub">{ch.topic || ch.category}</div>
                      </div>
                      <div className="m-chat-channel-meta">
                        {ch.unread_count ? (
                          <span className="m-unread-badge">{ch.unread_count}</span>
                        ) : ch.message_count > 0 ? (
                          <span className="m-row-sub tabular">{ch.message_count}</span>
                        ) : null}
                        <ChevronRight size={15} color="var(--fg-muted)" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {groupedChannels.projects.length > 0 && (
              <section className="m-section">
                <div className="m-section-head">
                  <h3 className="m-section-title">Project channels</h3>
                  <span className="m-row-sub">{groupedChannels.projects.length}</span>
                </div>
                <div className="m-flat-list">
                  {groupedChannels.projects.map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      className="m-chat-channel-row"
                      onClick={() => openChannel(ch.id)}
                    >
                      <span className="m-row-icon tone-blue">
                        <Hash size={16} />
                      </span>
                      <div className="m-chat-channel-body">
                        <div
                          className="m-row-title"
                          style={ch.unread_count ? { fontWeight: 700 } : undefined}
                        >
                          #{ch.name}
                        </div>
                        <div className="m-row-sub">{ch.topic || 'Project workspace stream'}</div>
                      </div>
                      <div className="m-chat-channel-meta">
                        {ch.unread_count ? (
                          <span className="m-unread-badge">{ch.unread_count}</span>
                        ) : ch.message_count > 0 ? (
                          <span className="m-row-sub tabular">{ch.message_count}</span>
                        ) : null}
                        <ChevronRight size={15} color="var(--fg-muted)" />
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}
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
  // VIEW 2: ACTIVE CHANNEL CONVERSATION (Bubbles + Structured AI Agent Cards)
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
  const agentMentionedInDraft = draft.toLowerCase().includes(`@${agentHandle.toLowerCase()}`);

  return (
    <>
      <div className="m-subbar">
        <button
          type="button"
          className="m-back-btn"
          aria-label="Back to channels"
          onClick={() => {
            setActiveChannelId(null);
            void loadDirectory();
            onNotificationsChanged?.();
          }}
        >
          <ChevronLeft size={18} />
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="m-subbar-title">#{activeChannel?.name || 'channel'}</h2>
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
        <div className="m-search-box">
          <Search size={14} />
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
      {error && (
        <div
          className="m-alert is-error"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
        >
          <span>{error}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setError('')}>
            <X size={14} />
          </button>
        </div>
      )}

      {hasMore && messages.length > 0 && (
        <div style={{ textAlign: 'center' }}>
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
                : `Welcome to #${activeChannel?.name || 'channel'}`}
          </p>
          <span>
            {showPinnedOnly
              ? 'Tap any message to pin important decisions.'
              : `Say hello, type /recap, or tag @${agentHandle} to ask the workspace agent.`}
          </span>
        </div>
      ) : (
        <div className="m-chat-stream">
          {visibleMessages.map((msg, idx) => {
            const prev = idx > 0 ? visibleMessages[idx - 1] : null;
            const day = formatDayLabel(msg.created_at);
            const showDay = !prev || formatDayLabel(prev.created_at) !== day;
            const isSelf = !msg.is_agent && !!currentUserId && msg.author_id === currentUserId;
            const variant = msg.is_agent ? 'is-agent' : isSelf ? 'is-self' : 'is-peer';

            return (
              <div key={msg.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {showDay && (
                  <div className="m-chat-day-divider" role="separator">
                    <span>{day}</span>
                  </div>
                )}

                <article
                  className={`m-chat-msg-wrap ${variant}`}
                  onClick={() => setActionMsg(msg)}
                >
                  {msg.reply_preview && (
                    <div className="m-chat-reply-quote">
                      <Reply size={11} style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        <strong>@{msg.reply_preview.author_username}</strong>:{' '}
                        {msg.reply_preview.body}
                      </span>
                    </div>
                  )}

                  {msg.is_agent ? (
                    <div className="m-chat-card-agent">
                      <div className="m-chat-card-agent-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                          <span className="m-chat-avatar is-agent">
                            <Bot size={13} />
                          </span>
                          <strong style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent-fg)' }}>
                            {msg.author_name}
                          </strong>
                          <span className="m-chat-agent-badge">AI Agent</span>
                          {msg.pinned && <Pin size={11} color="var(--accent-fg)" />}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                          <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                            {formatMsgTime(msg.created_at)}
                          </span>
                          <MoreHorizontal size={14} color="var(--fg-muted)" />
                        </div>
                      </div>
                      <div className="m-chat-card-agent-body">
                        <RichMessageBody body={msg.body} agentHandle={agentHandle} />

                        {msg.agent_run?.approval_id &&
                          msg.agent_run.status === 'awaiting_approval' && (
                            <div
                              onClick={(ev) => ev.stopPropagation()}
                              style={{ display: 'flex', gap: 8, marginTop: 10 }}
                            >
                              <button
                                type="button"
                                className="m-btn m-btn-primary m-btn-sm"
                                style={{ flex: 1 }}
                                disabled={decidingId === msg.agent_run.approval_id}
                                onClick={() =>
                                  void decideApproval(msg.agent_run!.approval_id!, 'approve')
                                }
                              >
                                <Check size={14} /> Approve
                              </button>
                              <button
                                type="button"
                                className="m-btn m-btn-secondary m-btn-sm"
                                style={{ flex: 1 }}
                                disabled={decidingId === msg.agent_run.approval_id}
                                onClick={() =>
                                  void decideApproval(msg.agent_run!.approval_id!, 'reject')
                                }
                              >
                                <X size={14} /> Reject
                              </button>
                            </div>
                          )}
                      </div>
                    </div>
                  ) : isSelf ? (
                    <>
                      <div className="m-chat-bubble-self">
                        <RichMessageBody body={msg.body} agentHandle={agentHandle} />
                      </div>
                      <div className="m-chat-meta-line">
                        <span>You</span>
                        <span>· {formatMsgTime(msg.created_at)}</span>
                        {msg.edited_at && <span>· edited</span>}
                        {msg.pinned && <Pin size={11} color="var(--accent-fg)" />}
                      </div>
                    </>
                  ) : (
                    <div className="m-chat-bubble-peer">
                      <div className="m-chat-peer-head">
                        <span className="m-chat-avatar">
                          {msg.author_avatar_url ? (
                            <img
                              src={msg.author_avatar_url}
                              alt={msg.author_name}
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          ) : (
                            initialsOf(msg.author_name)
                          )}
                        </span>
                        <strong style={{ fontSize: 13, fontWeight: 650 }}>{msg.author_name}</strong>
                        <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                          {formatMsgTime(msg.created_at)}
                          {msg.edited_at ? ' · edited' : ''}
                        </span>
                        {msg.pinned && <Pin size={11} color="var(--accent-fg)" />}
                      </div>
                      <RichMessageBody body={msg.body} agentHandle={agentHandle} />
                    </div>
                  )}

                  {Array.isArray(msg.attachments) && msg.attachments.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                      {msg.attachments.map((att, aIdx) =>
                        att.mime.startsWith('image/') ? (
                          <img
                            key={aIdx}
                            src={att.data_url}
                            alt={att.name}
                            onClick={(ev) => ev.stopPropagation()}
                            style={{
                              maxWidth: 220,
                              maxHeight: 160,
                              borderRadius: 10,
                              border: '1px solid var(--border)',
                            }}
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

                  {Array.isArray(msg.reactions) && msg.reactions.length > 0 && (
                    <div
                      onClick={(ev) => ev.stopPropagation()}
                      style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}
                    >
                      {msg.reactions.map((rx) => (
                        <button
                          key={rx.emoji}
                          type="button"
                          className={`m-chip${rx.reacted ? ' is-active' : ''}`}
                          style={{ minHeight: 28, padding: '0 8px', fontSize: 12 }}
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

      {/* Clean Sticky Desktop-Styled Channel Composer Bar */}
      <div className="m-composer-dock">
        {(mentionSuggestions.length > 0 || slashSuggestions.length > 0) && (
          <div className="m-composer-suggest">
            {slashSuggestions.map((sc) => (
              <button
                key={sc.cmd}
                type="button"
                className="m-composer-suggest-row"
                onClick={() => setDraft(`${sc.cmd} `)}
              >
                <strong style={{ color: 'var(--accent-fg)' }}>{sc.cmd}</strong>
                <span className="m-row-sub">{sc.desc}</span>
              </button>
            ))}
            {mentionSuggestions.map((mc) => (
              <button
                key={mc.handle}
                type="button"
                className="m-composer-suggest-row"
                onClick={() => applyMention(mc.handle)}
              >
                <strong style={{ color: mc.isAgent ? 'var(--accent-fg)' : 'var(--brand-blue)' }}>
                  @{mc.handle}
                </strong>
                <span className="m-row-sub">{mc.label}</span>
              </button>
            ))}
          </div>
        )}

        {pendingAttachments.length > 0 && (
          <div className="m-chips" style={{ margin: '0 0 8px', padding: 0 }}>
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
            className="m-chat-reply-quote"
            style={{ justifyContent: 'space-between', marginBottom: 8, padding: '6px 10px' }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Replying to <strong>@{replyTo.author_username}</strong>: {replyTo.body.slice(0, 60)}
            </span>
            <button
              type="button"
              aria-label="Cancel reply"
              style={{ flexShrink: 0 }}
              onClick={() => setReplyTo(null)}
            >
              <X size={14} />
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
            <Paperclip size={16} />
          </button>
          <button
            type="button"
            className={`m-composer-tool${agentMentionedInDraft ? ' is-active' : ''}`}
            aria-label={`Mention @${agentHandle}`}
            title={`Mention @${agentHandle}`}
            onClick={() => applyMention(agentHandle)}
          >
            <Bot size={16} />
          </button>
          <textarea
            ref={composerRef}
            rows={1}
            className="m-composer-input"
            value={draft}
            disabled={sending}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder={`Message #${activeChannel?.name || 'channel'}…`}
          />
          <button
            type="submit"
            className="m-composer-send"
            disabled={sending || (!draft.trim() && pendingAttachments.length === 0)}
            aria-label="Send message"
          >
            <ArrowUp size={17} />
          </button>
        </form>
      </div>

      {/* Message Actions Sheet */}
      <BottomSheet open={!!actionMsg} onClose={() => setActionMsg(null)} title="Message Actions">
        {actionMsg && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-around', gap: 6 }}>
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  className="m-btn m-btn-secondary"
                  style={{ flex: 1, minHeight: 42, fontSize: 18, padding: 0 }}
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
            {actionMsg.author_id === currentUserId && !actionMsg.is_agent && (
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
            {(actionMsg.author_id === currentUserId ||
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
            className="m-textarea"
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

      {/* Workspace Members Sheet (No DMs — Tap to @mention in current channel) */}
      <BottomSheet
        open={showMembersSheet}
        onClose={() => setShowMembersSheet(false)}
        title="Workspace Members"
      >
        <div className="m-flat-list">
          <button
            type="button"
            className="m-chat-channel-row"
            onClick={() => {
              applyMention(agentHandle);
              setShowMembersSheet(false);
            }}
          >
            <span className="m-row-icon tone-green">
              <Bot size={16} />
            </span>
            <div className="m-chat-channel-body">
              <div className="m-row-title">
                {directory?.agent?.display_name || 'Workspace Agent'}
              </div>
              <div className="m-row-sub">@{agentHandle} · AI Agent</div>
            </div>
            <span className="m-pill tone-agent">Mention</span>
          </button>
          {(directory?.members || []).map((m) => (
            <button
              key={m.id}
              type="button"
              className="m-chat-channel-row"
              onClick={() => {
                applyMention(m.username);
                setShowMembersSheet(false);
              }}
            >
              <span
                className="m-row-icon tone-blue"
                style={{ borderRadius: 999, overflow: 'hidden', fontSize: 12, fontWeight: 700 }}
              >
                {m.avatar_url ? (
                  <img
                    src={m.avatar_url}
                    alt={m.display_name}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  initialsOf(m.display_name)
                )}
              </span>
              <div className="m-chat-channel-body">
                <div className="m-row-title">{m.display_name}</div>
                <div className="m-row-sub">
                  @{m.username} · {m.role}
                </div>
              </div>
              <span className="m-pill">@{m.username}</span>
            </button>
          ))}
        </div>
      </BottomSheet>
    </>
  );
}
