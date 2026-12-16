import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUp,
  Bot,
  Check,
  ChevronLeft,
  Hash,
  MessageSquare,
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
  peer_id?: string;
  peer_username?: string;
  peer_role?: string;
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
}

interface ChannelMessage {
  id: string;
  channel_id: string;
  body: string;
  is_agent: boolean;
  author_id: string;
  author_name: string;
  author_username: string;
  author_role: string;
  reply_to: string | null;
  reply_preview: {
    id: string;
    author_name: string;
    author_username: string;
    is_agent: boolean;
    body: string;
  } | null;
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

const QUICK_EMOJIS = ['👍', '✅', '🔥', '👀'];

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
    const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|@[a-zA-Z0-9._-]+)/g);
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
  const [loadingDir, setLoadingDir] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChannelMessage | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showPinnedOnly, setShowPinnedOnly] = useState(false);
  const [actionMsg, setActionMsg] = useState<ChannelMessage | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    onChannelModeChange?.(Boolean(activeChannelId));
    return () => onChannelModeChange?.(false);
  }, [activeChannelId, onChannelModeChange]);

  const loadDirectory = useCallback(async () => {
    try {
      const res = await api('/work/channels');
      setDirectory(res);
      setError('');
    } catch (err) {
      setError((err as Error).message || 'Unable to load workspace channels.');
    } finally {
      setLoadingDir(false);
    }
  }, [api]);

  const loadMessages = useCallback(
    async (channelId: string, silent = false) => {
      if (!silent) setLoadingMsgs(true);
      try {
        const res = await api(`/work/channels/${encodeURIComponent(channelId)}/messages`);
        setMessages(Array.isArray(res?.data) ? res.data : []);
        if (!silent) setError('');
      } catch (err) {
        if (!silent) setError((err as Error).message || 'Unable to load messages.');
      } finally {
        if (!silent) setLoadingMsgs(false);
      }
    },
    [api],
  );

  useEffect(() => {
    setLoadingDir(true);
    setActiveChannelId(null);
    setMessages([]);
    void loadDirectory();
  }, [scope, loadDirectory]);

  useEffect(() => {
    if (!activeChannelId) return;
    setReplyTo(null);
    setShowPinnedOnly(false);
    void loadMessages(activeChannelId, false);
    const id = window.setInterval(() => {
      if (!document.hidden) void loadMessages(activeChannelId, true);
    }, 10_000);
    return () => window.clearInterval(id);
  }, [activeChannelId, loadMessages]);

  useEffect(() => {
    if (activeChannelId) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, activeChannelId]);

  const agentHandle = directory?.agent?.handle || 'workspace-agent';
  const agentDisplayName = directory?.agent?.display_name || 'Workspace Agent';
  const currentUser = directory?.current_user || null;

  const activeChannel = useMemo(
    () => directory?.channels.find((c) => c.id === activeChannelId) || null,
    [directory, activeChannelId],
  );

  const groupedChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (directory?.channels || []).filter(
      (ch) =>
        !q ||
        ch.name.toLowerCase().includes(q) ||
        ch.topic.toLowerCase().includes(q) ||
        (ch.peer_username || '').toLowerCase().includes(q),
    );
    const groups = new Map<string, ChannelItem[]>();
    for (const ch of list) {
      const cat = ch.category || 'DISCUSSIONS';
      const arr = groups.get(cat) || [];
      arr.push(ch);
      groups.set(cat, arr);
    }
    return [...groups.entries()];
  }, [directory, search]);

  const mentionMatch = useMemo(() => {
    const m = draft.match(/(?:^|\s)@([a-zA-Z0-9._-]*)$/);
    return m ? m[1].toLowerCase() : null;
  }, [draft]);

  const slashMatch = useMemo(() => {
    const m = draft.match(/^\/([a-z]*)$/i);
    return m ? m[1].toLowerCase() : null;
  }, [draft]);

  const mentionSuggestions = useMemo(() => {
    if (mentionMatch === null) return [];
    const list = [
      { handle: agentHandle, label: agentDisplayName, sub: 'AI Agent · live in channel', isAgent: true },
      ...(directory?.members || []).map((m) => ({
        handle: m.username,
        label: m.display_name,
        sub: m.role,
        isAgent: false,
      })),
    ];
    return list
      .filter(
        (c) =>
          !mentionMatch ||
          c.handle.toLowerCase().includes(mentionMatch) ||
          c.label.toLowerCase().includes(mentionMatch),
      )
      .slice(0, 5);
  }, [mentionMatch, agentHandle, agentDisplayName, directory]);

  const slashSuggestions = useMemo(() => {
    if (slashMatch === null) return [];
    return SLASH_COMMANDS.filter((s) => s.cmd.slice(1).includes(slashMatch)).slice(0, 5);
  }, [slashMatch]);

  function insertMention(handle: string) {
    setDraft((prev) =>
      /(?:^|\s)@[a-zA-Z0-9._-]*$/.test(prev)
        ? prev.replace(/@[a-zA-Z0-9._-]*$/, `@${handle} `)
        : `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${handle} `,
    );
    inputRef.current?.focus();
  }

  async function sendMessage(e?: FormEvent) {
    if (e) e.preventDefault();
    const clean = draft.trim();
    if (!clean || !activeChannelId || sending) return;
    setSending(true);
    setError('');
    try {
      const res = await api(`/work/channels/${encodeURIComponent(activeChannelId)}/messages`, 'POST', {
        body: clean,
        reply_to: replyTo?.id || null,
        mentions: [],
        currency,
      });
      setDraft('');
      setReplyTo(null);
      setMessages((prev) => {
        const next = [...prev];
        if (res?.message && !next.some((m) => m.id === res.message.id)) next.push(res.message);
        if (res?.agent_reply && !next.some((m) => m.id === res.agent_reply.id))
          next.push(res.agent_reply);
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
      setShowCreate(false);
      await loadDirectory();
      if (created?.id) setActiveChannelId(created.id);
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
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function deleteMessage(msg: ChannelMessage) {
    if (!activeChannelId) return;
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
    setDecidingId(approvalId);
    setError('');
    try {
      await api(`/agent/approvals/${approvalId}/decide`, 'POST', {
        decision,
        note: `Decided in mobile channel (${decision})`,
      });
      setNotice(decision === 'approve' ? 'Agent action approved & executed.' : 'Agent action rejected.');
      if (activeChannelId) await loadMessages(activeChannelId, true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDecidingId(null);
    }
  }

  // =========================================================================
  // VIEW 1: CHANNEL & DIRECT MESSAGE DIRECTORY
  // =========================================================================
  if (!activeChannelId) {
    return (
      <>
        <div className="m-search-row">
          <div className="m-search-box">
            <Search size={15} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search channels or teammates…"
            />
          </div>
          <button
            type="button"
            className="m-icon-btn"
            aria-label="New channel"
            onClick={() => setShowCreate(true)}
          >
            <Plus size={16} />
          </button>
        </div>

        {error && <div className="m-alert is-error">{error}</div>}

        <div className="m-pill-row">
          <button
            type="button"
            className="m-action-pill"
            onClick={() => {
              const q =
                directory?.channels.find((c) => c.slug === 'general-questions') ||
                directory?.channels.find((c) => c.slug === 'general') ||
                directory?.channels[0];
              if (q) setActiveChannelId(q.id);
            }}
          >
            <Bot size={13} /> Tag @{agentHandle}
          </button>
          <button type="button" className="m-action-pill" onClick={() => setShowCreate(true)}>
            <Plus size={13} /> New channel
          </button>
        </div>

        {loadingDir ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="m-skeleton" />
            <div className="m-skeleton" />
            <div className="m-skeleton" />
          </div>
        ) : groupedChannels.length === 0 ? (
          <div className="m-empty">
            <MessageSquare size={22} />
            <p className="m-empty-title">No channels found</p>
            <span>Create a channel or enable Work to start team discussions.</span>
          </div>
        ) : (
          groupedChannels.map(([category, items]) => (
            <section key={category} className="m-section">
              <div className="m-section-head">
                <h3 className="m-section-title">
                  {category.charAt(0) + category.slice(1).toLowerCase()} · {items.length}
                </h3>
              </div>
              <div className="m-flat-list">
                {items.map((ch) => {
                  const isDm = ch.id.startsWith('dm:');
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      className="m-flat-row"
                      onClick={() => setActiveChannelId(ch.id)}
                    >
                      <span className="m-row-icon">
                        {isDm ? <Users size={15} /> : <Hash size={15} />}
                      </span>
                      <span className="m-row-main">
                        <span className="m-row-title">
                          {isDm ? ch.name : `#${ch.name}`}
                        </span>
                        <span className="m-row-sub">
                          {isDm && ch.peer_username
                            ? `@${ch.peer_username} · ${ch.peer_role || 'member'}`
                            : ch.topic || 'Team discussion'}
                        </span>
                      </span>
                      {ch.message_count > 0 && (
                        <span className="m-row-sub tabular" style={{ flexShrink: 0 }}>
                          {ch.message_count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}

        <BottomSheet open={showCreate} title="New Channel" onClose={() => setShowCreate(false)}>
          <form onSubmit={createChannel} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <label className="m-field">
              <span className="m-field-label">Channel name</span>
              <input className="m-input" name="name" placeholder="e.g. dispatch-ops" required />
            </label>
            <label className="m-field">
              <span className="m-field-label">Category</span>
              <select className="m-select" name="category" defaultValue="DISCUSSIONS">
                <option value="DISCUSSIONS">Discussions</option>
                <option value="OPERATIONS">Operations</option>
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
  // VIEW 2: ACTIVE CHANNEL / DM THREAD WITH @AGENT + SLASH COMMANDS
  // =========================================================================
  const pinnedCount = messages.filter((m) => m.pinned).length;
  const visibleMessages = showPinnedOnly ? messages.filter((m) => m.pinned) : messages;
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
          <ChevronLeft size={17} />
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="m-subbar-title">
            {isDmChannel ? activeChannel?.name || 'Direct Message' : `#${activeChannel?.name || 'channel'}`}
          </h2>
          <div className="m-row-sub">
            {activeChannel?.topic || `Tag @${agentHandle} or type /recap`}
          </div>
        </div>
        {pinnedCount > 0 && (
          <button
            type="button"
            className={`m-action-pill${showPinnedOnly ? ' is-active' : ''}`}
            style={{ height: 28, padding: '0 9px' }}
            onClick={() => setShowPinnedOnly((v) => !v)}
          >
            <Pin size={12} /> {pinnedCount}
          </button>
        )}
      </div>

      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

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
            {showPinnedOnly ? 'No pinned messages' : `Welcome to ${isDmChannel ? activeChannel?.name : '#' + (activeChannel?.name || 'channel')}`}
          </p>
          <span>
            {showPinnedOnly
              ? 'Tap any message to pin important decisions.'
              : `Say hello, type /recap, or tag @${agentHandle} to ask the workspace agent.`}
          </span>
        </div>
      ) : (
        <div className="m-agent-feed" style={{ gap: 14 }}>
          {visibleMessages.map((msg, idx) => {
            const prev = idx > 0 ? visibleMessages[idx - 1] : null;
            const day = formatDayLabel(msg.created_at);
            const showDay = !prev || formatDayLabel(prev.created_at) !== day;

            return (
              <div key={msg.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {showDay && (
                  <div
                    style={{
                      textAlign: 'center',
                      fontSize: 'var(--fs-sub)',
                      color: 'var(--fg-muted)',
                      padding: '4px 0',
                    }}
                  >
                    {day}
                  </div>
                )}

                <article
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    paddingBottom: 12,
                    borderBottom: '0.5px solid var(--hairline)',
                  }}
                >
                  {msg.reply_preview && (
                    <div
                      style={{
                        fontSize: 'var(--fs-sub)',
                        color: 'var(--fg-muted)',
                        paddingLeft: 8,
                        borderLeft: '2px solid var(--border-strong)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      Replying to <strong>@{msg.reply_preview.author_username}</strong>: {msg.reply_preview.body}
                    </div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                      <span
                        className="m-row-icon"
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 999,
                          fontSize: 10.5,
                          fontWeight: 650,
                        }}
                      >
                        {msg.is_agent ? <Bot size={13} /> : initialsOf(msg.author_name)}
                      </span>
                      <strong
                        style={{
                          fontSize: 'var(--fs-title)',
                          fontWeight: 600,
                          color: msg.is_agent ? 'var(--accent-fg)' : 'var(--fg)',
                        }}
                      >
                        {msg.author_name}
                      </strong>
                      {msg.pinned && <Pin size={11} color="var(--fg-muted)" />}
                      <span style={{ fontSize: 'var(--fs-sub)', color: 'var(--fg-muted)' }}>
                        {formatMsgTime(msg.created_at)}
                        {msg.edited_at ? ' · edited' : ''}
                      </span>
                    </div>

                    <button
                      type="button"
                      style={{
                        fontSize: 'var(--fs-sub)',
                        color: 'var(--fg-muted)',
                        padding: '2px 6px',
                      }}
                      onClick={() => setActionMsg(msg)}
                    >
                      ···
                    </button>
                  </div>

                  <div className="m-agent-answer" style={{ paddingLeft: 31 }}>
                    {renderMessageBody(msg.body, agentHandle)}
                  </div>

                  {msg.agent_run?.approval_id && msg.agent_run.status === 'awaiting_approval' && (
                    <div
                      style={{
                        marginLeft: 31,
                        marginTop: 4,
                        display: 'flex',
                        gap: 8,
                      }}
                    >
                      <button
                        type="button"
                        className="m-btn m-btn-primary m-btn-sm"
                        style={{ flex: 1 }}
                        disabled={decidingId === msg.agent_run.approval_id}
                        onClick={() => void decideApproval(msg.agent_run!.approval_id!, 'approve')}
                      >
                        <Check size={13} /> Approve
                      </button>
                      <button
                        type="button"
                        className="m-btn m-btn-secondary m-btn-sm"
                        style={{ flex: 1 }}
                        disabled={decidingId === msg.agent_run.approval_id}
                        onClick={() => void decideApproval(msg.agent_run!.approval_id!, 'reject')}
                      >
                        <X size={13} /> Reject
                      </button>
                    </div>
                  )}

                  {Array.isArray(msg.reactions) && msg.reactions.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, paddingLeft: 31, marginTop: 2 }}>
                      {msg.reactions.map((rx) => (
                        <button
                          key={rx.emoji}
                          type="button"
                          className={`m-action-pill${rx.reacted ? ' is-active' : ''}`}
                          style={{ height: 24, padding: '0 8px', fontSize: 11.5 }}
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

      {/* T3 Code Floating Glass Channel Composer */}
      <div className="m-composer-dock">
        {(mentionSuggestions.length > 0 || slashSuggestions.length > 0) && (
          <div
            style={{
              marginBottom: 6,
              background: 'var(--bg-sheet)',
              border: '1px solid var(--border-strong)',
              borderRadius: 16,
              overflow: 'hidden',
              boxShadow: 'var(--shadow-float)',
            }}
          >
            {mentionSuggestions.map((c) => (
              <button
                key={c.handle}
                type="button"
                className="m-flat-row"
                style={{ minHeight: 40, padding: '8px 14px' }}
                onClick={() => insertMention(c.handle)}
              >
                <span className="m-row-main">
                  <span className="m-row-title">@{c.handle}</span>
                  <span className="m-row-sub">{c.label} · {c.sub}</span>
                </span>
              </button>
            ))}
            {slashSuggestions.map((s) => (
              <button
                key={s.cmd}
                type="button"
                className="m-flat-row"
                style={{ minHeight: 40, padding: '8px 14px' }}
                onClick={() => {
                  setDraft(s.cmd + ' ');
                  inputRef.current?.focus();
                }}
              >
                <span className="m-row-main">
                  <span className="m-row-title mono">{s.cmd}</span>
                  <span className="m-row-sub">{s.desc}</span>
                </span>
              </button>
            ))}
          </div>
        )}

        <form className="m-composer-glass" onSubmit={sendMessage}>
          {replyTo && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 'var(--fs-sub)',
                color: 'var(--fg-muted)',
                paddingBottom: 4,
                borderBottom: '0.5px solid var(--hairline)',
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Replying to <strong>@{replyTo.author_username}</strong>: {replyTo.body.slice(0, 60)}
              </span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
                <X size={14} />
              </button>
            </div>
          )}

          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder={
              isDmChannel
                ? `Message ${activeChannel?.name || 'teammate'}…`
                : `Message #${activeChannel?.name || 'channel'} · @${agentHandle} or /recap`
            }
            aria-label="Channel message"
          />

          <div className="m-composer-bar">
            <div className="m-composer-left">
              <button
                type="button"
                className="m-composer-plus"
                aria-label={`Tag @${agentHandle}`}
                onClick={() => insertMention(agentHandle)}
              >
                <Bot size={15} />
              </button>
              <span style={{ fontSize: 'var(--fs-sub)', color: 'var(--fg-muted)' }}>
                @{agentHandle}
              </span>
            </div>
            <button
              type="submit"
              className="m-send-btn"
              disabled={sending || !draft.trim()}
              aria-label="Send message"
            >
              <ArrowUp size={16} />
            </button>
          </div>
        </form>
      </div>

      {/* Message Actions Sheet (React, Reply, Pin, Delete) */}
      <BottomSheet
        open={Boolean(actionMsg)}
        title={actionMsg?.author_name || 'Message'}
        onClose={() => setActionMsg(null)}
      >
        {actionMsg && (
          <>
            <div className="m-pill-row">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  className="m-action-pill"
                  onClick={() => void toggleReaction(actionMsg, em)}
                >
                  {em}
                </button>
              ))}
            </div>
            <div className="m-flat-list">
              <button
                type="button"
                className="m-flat-row"
                onClick={() => {
                  setReplyTo(actionMsg);
                  setActionMsg(null);
                  inputRef.current?.focus();
                }}
              >
                <span className="m-row-icon">
                  <Reply size={15} />
                </span>
                <span className="m-row-main">
                  <span className="m-row-title">Reply</span>
                </span>
              </button>
              {(actionMsg.author_id === currentUser?.id ||
                ['owner', 'admin'].includes(currentUser?.role || '')) && (
                <>
                  <button
                    type="button"
                    className="m-flat-row"
                    onClick={() => void togglePin(actionMsg)}
                  >
                    <span className="m-row-icon">
                      <Pin size={15} />
                    </span>
                    <span className="m-row-main">
                      <span className="m-row-title">
                        {actionMsg.pinned ? 'Unpin message' : 'Pin to channel'}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="m-flat-row"
                    onClick={() => void deleteMessage(actionMsg)}
                  >
                    <span className="m-row-icon">
                      <Trash2 size={15} color="var(--danger)" />
                    </span>
                    <span className="m-row-main">
                      <span className="m-row-title" style={{ color: 'var(--danger)' }}>
                        Delete message
                      </span>
                    </span>
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </BottomSheet>
    </>
  );
}
