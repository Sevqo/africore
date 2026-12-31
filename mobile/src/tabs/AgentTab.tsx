import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUp,
  Bot,
  Brain,
  Check,
  ChevronLeft,
  Clock,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  MessagesSquare,
  Play,
  Plus,
  ShieldAlert,
  Sliders,
  Wrench,
  X,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import { BottomSheet } from '../components/BottomSheet';
import { RichMessageBody } from '../components/RichMessageBody';
import { StatusPill } from '../components/StatusPill';

type AgentSection = 'chat' | 'approvals' | 'routines' | 'controls';

interface AgentConversationSummary {
  id: string;
  title: string;
  updated_at: string;
  message_count: number;
  last_status: string;
  preview: string;
}

const ALL_ROLES = [
  'owner',
  'admin',
  'finance',
  'accountant',
  'hr',
  'operations',
  'sales',
  'inventory_manager',
  'support_agent',
  'marketing_manager',
  'viewer',
];

const STARTER_PROMPTS = [
  'Analyze my business performance and receivables',
  'Which invoices are overdue and need follow-up?',
  'Check inventory stock and low-stock items',
  'Schedule a team review meeting tomorrow at 10am',
];

function createConversationId(): string {
  return (
    'conv_' +
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`)
  );
}

export function AgentTab({
  api,
  scope,
  currency,
  workspaceKind = 'business',
  workspaceName = 'AfriCore',
  onBack,
  onOpenChat,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  workspaceKind?: 'business' | 'personal' | 'developer';
  workspaceName?: string;
  onBack?: () => void;
  onOpenChat?: () => void;
}) {
  const [section, setSection] = useState<AgentSection>('chat');
  const [overview, setOverview] = useState<any>(null);
  const [runs, setRuns] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [routines, setRoutines] = useState<any[]>([]);
  const [memories, setMemories] = useState<any[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>(() => createConversationId());
  const [convSheetOpen, setConvSheetOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [showStarters, setShowStarters] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  const endRef = useRef<HTMLDivElement>(null);
  const initializedConv = useRef(false);

  useEffect(() => {
    initializedConv.current = false;
    setActiveConvId(createConversationId());
  }, [scope]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');

    api('/agent/overview')
      .then((ov) => {
        if (!alive) return;
        setOverview(ov);
        const list = Array.isArray(ov?.runs) ? ov.runs : [];
        setRuns(list);
        setApprovals(Array.isArray(ov?.approvals) ? ov.approvals : []);
        setRoutines(Array.isArray(ov?.routines) ? ov.routines : []);
        setMemories(Array.isArray(ov?.memory) ? ov.memory : []);
        if (!initializedConv.current) {
          initializedConv.current = true;
          const latestConv =
            ov?.conversations?.[0]?.id ||
            (list[0] ? String(list[0].conversation_id || `conv_${list[0].id}`) : '');
          if (latestConv) setActiveConvId(latestConv);
        }
        setLoading(false);
      })
      .catch(async () => {
        const [rRes, aRes, rtRes, mRes] = await Promise.allSettled([
          api('/agent/runs?limit=50'),
          api('/agent/approvals'),
          api('/agent/routines'),
          api('/agent/memory'),
        ]);
        if (!alive) return;
        const list = rRes.status === 'fulfilled' ? rRes.value?.data || [] : [];
        setRuns(list);
        if (aRes.status === 'fulfilled') setApprovals(aRes.value?.data || []);
        if (rtRes.status === 'fulfilled') setRoutines(rtRes.value?.data || []);
        if (mRes.status === 'fulfilled') setMemories(mRes.value?.data || []);
        if (!initializedConv.current) {
          initializedConv.current = true;
          if (list[0]) {
            setActiveConvId(String(list[0].conversation_id || `conv_${list[0].id}`));
          }
        }
        setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [api, scope, revision]);

  // Group all runs into distinct harness-style conversations
  const conversations = useMemo<AgentConversationSummary[]>(() => {
    const map = new Map<string, AgentConversationSummary>();
    for (const r of runs) {
      const cid = String(r.conversation_id || `conv_${r.id}`);
      const title =
        String(r.conversation_title || r.prompt || 'Agent conversation')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 60) || 'Agent conversation';
      const existing = map.get(cid);
      if (!existing) {
        map.set(cid, {
          id: cid,
          title,
          updated_at: String(r.created_at || ''),
          message_count: 1,
          last_status: String(r.status || 'completed'),
          preview: String(r.summary || r.prompt || '').slice(0, 90),
        });
      } else {
        existing.message_count += 1;
        if (String(r.created_at || '') > existing.updated_at) {
          existing.updated_at = String(r.created_at || '');
          existing.last_status = String(r.status || 'completed');
          existing.preview = String(r.summary || r.prompt || '').slice(0, 90);
        }
      }
    }
    return [...map.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }, [runs]);

  // Strictly show ONLY turns in the active conversation in natural chronological order
  const activeRuns = useMemo(() => {
    return runs
      .filter((r) => String(r.conversation_id || `conv_${r.id}`) === activeConvId)
      .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  }, [runs, activeConvId]);

  const activeConversation = conversations.find((c) => c.id === activeConvId) || null;

  useEffect(() => {
    if (section === 'chat' && activeRuns.length > 0) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [section, activeConvId, activeRuns.length]);

  function startNewConversation() {
    setActiveConvId(createConversationId());
    setPrompt('');
    setShowStarters(false);
    setError('');
    setNotice('');
    setSection('chat');
    setConvSheetOpen(false);
  }

  async function sendPrompt(textOverride?: string) {
    const message = (textOverride ?? prompt).trim();
    if (!message || sending) return;
    setSending(true);
    setError('');
    setNotice('');
    setPrompt('');
    setShowStarters(false);

    const convId = activeConvId;
    const convTitle =
      activeConversation?.title ||
      message.replace(/\s+/g, ' ').trim().slice(0, 60);

    try {
      const result = await api('/agent/runs', 'POST', {
        prompt: message,
        currency,
        computer_use: true,
        stage_in_sandbox: false,
        input_modality: 'text',
        conversation_id: convId,
        conversation_title: convTitle,
      });

      const savedRun = {
        id: result?.id || 'run-' + Date.now(),
        conversation_id: result?.conversation_id || convId,
        conversation_title: result?.conversation_title || convTitle,
        prompt: result?.prompt || message,
        status: result?.status || 'completed',
        summary: result?.summary || 'Completed request.',
        steps: result?.steps || [],
        result: result?.result || {},
        credits_used: result?.credits_used ?? 0,
        created_at: result?.created_at || new Date().toISOString(),
      };
      setActiveConvId(savedRun.conversation_id);
      setRuns((prev) => [savedRun, ...prev.filter((r) => r.id !== savedRun.id)]);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message || 'Unable to run agent right now.');
    } finally {
      setSending(false);
    }
  }

  async function decideApproval(id: string, decision: 'approve' | 'reject') {
    setError('');
    try {
      await api(`/agent/approvals/${id}/decide`, 'POST', {
        decision,
        note: `Decided from AfriCore Mobile (${decision})`,
      });
      setNotice(decision === 'approve' ? 'Action approved & executed.' : 'Action rejected.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function triggerRoutine(id: string) {
    setError('');
    try {
      await api(`/agent/routines/${id}/run`, 'POST', {});
      setNotice('Routine executed.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function patchPolicy(patch: Record<string, unknown>) {
    setSavingPolicy(true);
    setError('');
    try {
      await api('/agent/permissions', 'PUT', patch);
      setNotice('Agent permissions updated.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingPolicy(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendPrompt();
  }

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const policy = overview?.policy;
  const billing = overview?.billing;
  const memberCredits = overview?.member_credit_usage;
  const canUseDirect = overview ? overview.can_use_floating_agent !== false : true;
  const canManagePolicy = Boolean(overview?.can_manage_policy);
  const agentHandle = policy?.agent_handle || 'workspace-agent';
  const agentDisplayName = policy?.agent_display_name || 'AfriCore Agent';

  return (
    <>
      <div className="m-subbar">
        {onBack && (
          <button type="button" className="m-back-btn" aria-label="Back" onClick={onBack}>
            <ChevronLeft size={17} />
          </button>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="m-subbar-title">
            {activeConversation ? activeConversation.title : 'New Conversation'}
          </h2>
          <div className="m-row-sub">
            {agentDisplayName} · {workspaceName}
            {billing && typeof billing.remaining_credits === 'number'
              ? ` · ${billing.remaining_credits} cr`
              : ''}
          </div>
        </div>
        <button
          type="button"
          className="m-icon-pill"
          aria-label="Switch conversation"
          onClick={() => setConvSheetOpen(true)}
        >
          <MessagesSquare size={15} />
          {conversations.length > 0 && (
            <span style={{ fontSize: 11, fontWeight: 700 }}>{conversations.length}</span>
          )}
        </button>
        <button
          type="button"
          className="m-icon-pill"
          aria-label="Start new conversation"
          title="New chat"
          onClick={startNewConversation}
        >
          <MessageSquarePlus size={15} />
        </button>
      </div>

      {/* Flush Desktop Module Bar */}
      <div className="m-module-bar" role="tablist" aria-label="Agent sections">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'chat'}
          className={`m-module-tab${section === 'chat' ? ' is-active' : ''}`}
          onClick={() => setSection('chat')}
        >
          Chat
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'approvals'}
          className={`m-module-tab${section === 'approvals' ? ' is-active' : ''}`}
          onClick={() => setSection('approvals')}
        >
          Approvals{pendingApprovals.length > 0 ? ` (${pendingApprovals.length})` : ''}
        </button>
        {workspaceKind === 'business' && (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'routines'}
              className={`m-module-tab${section === 'routines' ? ' is-active' : ''}`}
              onClick={() => setSection('routines')}
            >
              <Clock size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
              Routines
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'controls'}
              className={`m-module-tab${section === 'controls' ? ' is-active' : ''}`}
              onClick={() => setSection('controls')}
            >
              <Sliders size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
              Controls
            </button>
          </>
        )}
      </div>

      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

      {section === 'chat' && (
        <div className="m-chat-stream">
          {!canUseDirect && !loading && (
            <div className="m-empty" style={{ paddingTop: 24 }}>
              <Lock size={22} />
              <p className="m-empty-title">Direct Agent restricted for your role</p>
              <span>
                Your workspace owner controls direct Agent access to manage credits. You can still
                tag <strong>@{agentHandle}</strong> inside Team Chat anytime.
              </span>
              {onOpenChat && (
                <button
                  type="button"
                  className="m-btn m-btn-primary m-btn-sm"
                  style={{ marginTop: 8 }}
                  onClick={onOpenChat}
                >
                  Open Team Chat
                </button>
              )}
            </div>
          )}

          {canUseDirect && pendingApprovals.length > 0 && (
            <button
              type="button"
              className="m-action-pill is-primary"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setSection('approvals')}
            >
              <ShieldAlert size={13} />
              Review {pendingApprovals.length} pending approval
              {pendingApprovals.length === 1 ? '' : 's'}
            </button>
          )}

          {canUseDirect && (activeRuns.length === 0 || showStarters) && !loading && (
            <div className="m-section">
              <div className="m-section-head">
                <h3 className="m-section-title">Start a conversation</h3>
                {conversations.length > 0 && (
                  <button
                    type="button"
                    className="m-section-link"
                    onClick={() => setConvSheetOpen(true)}
                  >
                    Past chats ({conversations.length})
                  </button>
                )}
              </div>
              <div className="m-flat-list">
                {STARTER_PROMPTS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    className="m-flat-row"
                    onClick={() => void sendPrompt(starter)}
                  >
                    <span className="m-row-main">
                      <span className="m-row-title" style={{ fontWeight: 500 }}>
                        {starter}
                      </span>
                    </span>
                    <ArrowUp size={14} color="var(--fg-muted)" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeRuns.map((run) => {
            const suggestions: string[] = Array.isArray(run.result?.suggestions)
              ? run.result.suggestions
              : [];
            const approvalId: string | null = run.result?.approval_id || null;
            return (
              <div key={run.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {/* User Message — Right-Aligned Bubble */}
                <div className="m-chat-msg-wrap is-self" style={{ cursor: 'default' }}>
                  <div className="m-chat-bubble-self">
                    <RichMessageBody body={run.prompt || 'Workspace task'} agentHandle={agentHandle} />
                  </div>
                  <div className="m-chat-meta-line">
                    <span>You</span>
                    <span>· {formatRelativeTime(run.created_at)}</span>
                  </div>
                </div>

                {/* Agent Response — Structured Forest-Green AI Card */}
                <div className="m-chat-msg-wrap is-agent" style={{ cursor: 'default' }}>
                  <div className="m-chat-card-agent">
                    <div className="m-chat-card-agent-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                        <span className="m-chat-avatar is-agent">
                          <Bot size={13} />
                        </span>
                        <strong style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent-fg)' }}>
                          {agentDisplayName}
                        </strong>
                        <span className="m-chat-agent-badge">AI Agent</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <StatusPill status={run.status || 'completed'} />
                        {typeof run.credits_used === 'number' && run.credits_used > 0 && (
                          <span className="tabular" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                            {run.credits_used} cr
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="m-chat-card-agent-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {Array.isArray(run.steps) && run.steps.length > 0 && (
                        <div className="m-tool-pills">
                          {run.steps.slice(0, 4).map((step: any, i: number) => (
                            <span key={i} className="m-tool-pill">
                              <Wrench size={10} />
                              {typeof step === 'string'
                                ? step
                                : step.label || step.phase || `step_${i + 1}`}
                            </span>
                          ))}
                        </div>
                      )}

                      <RichMessageBody
                        body={run.summary || 'Run recorded in workspace history.'}
                        agentHandle={agentHandle}
                      />

                      {run.status === 'needs_input' && suggestions.length > 0 && (
                        <div className="m-chips" style={{ margin: 0, padding: 0 }}>
                          {suggestions.map((s) => (
                            <button
                              key={s}
                              type="button"
                              className="m-chip"
                              onClick={() => void sendPrompt(s)}
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      )}

                      {run.status === 'awaiting_approval' && approvalId && (
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className="m-btn m-btn-primary m-btn-sm"
                            style={{ flex: 1 }}
                            onClick={() => void decideApproval(approvalId, 'approve')}
                          >
                            <Check size={13} /> Approve &amp; Run
                          </button>
                          <button
                            type="button"
                            className="m-btn m-btn-secondary m-btn-sm"
                            style={{ flex: 1 }}
                            onClick={() => void decideApproval(approvalId, 'reject')}
                          >
                            <X size={13} /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          <div ref={endRef} />
        </div>
      )}

      {section === 'approvals' && (
        <div className="m-flat-list">
          {approvals.length === 0 ? (
            <div className="m-empty">
              <p className="m-empty-title">No agent approvals</p>
              <span>High-impact agent proposals appear here for one-tap review.</span>
            </div>
          ) : (
            approvals.map((app) => (
              <div
                key={app.id}
                className="m-flat-row"
                style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 'var(--fs-title)' }}>
                    {app.action_summary || app.tool_name || 'Proposed action'}
                  </strong>
                  <StatusPill status={app.status} />
                </div>
                {app.payload?.params && (
                  <div className="m-row-sub" style={{ whiteSpace: 'normal' }}>
                    {Object.entries(app.payload.params)
                      .slice(0, 4)
                      .map(([k, v]) => `${k.replaceAll('_', ' ')}: ${String(v)}`)
                      .join(' · ')}
                  </div>
                )}
                {app.status === 'pending' && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="m-btn m-btn-primary m-btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => void decideApproval(app.id, 'approve')}
                    >
                      <Check size={13} /> Approve
                    </button>
                    <button
                      type="button"
                      className="m-btn m-btn-danger m-btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => void decideApproval(app.id, 'reject')}
                    >
                      <X size={13} /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {section === 'routines' && (
        <div className="m-flat-list">
          {routines.length === 0 ? (
            <div className="m-empty">
              <p className="m-empty-title">No scheduled routines</p>
              <span>Recurring business briefings &amp; routines appear here.</span>
            </div>
          ) : (
            routines.map((rt) => (
              <div key={rt.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{rt.name || rt.title}</div>
                  <div className="m-row-sub">{rt.schedule_label || rt.schedule || 'On demand'}</div>
                </div>
                <button
                  type="button"
                  className="m-btn m-btn-secondary m-btn-sm"
                  disabled={!canUseDirect}
                  onClick={() => void triggerRoutine(rt.id)}
                >
                  <Play size={12} /> Run
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'controls' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="m-section">
            <h3 className="m-section-title">Credits &amp; quota</h3>
            <div className="m-panel">
              <div className="m-kv-list">
                <div className="m-kv-row">
                  <span className="m-kv-label">Workspace credits left</span>
                  <span className="m-kv-value tabular">
                    {billing?.remaining_credits ?? '—'} / {billing?.total_credits_available ?? '—'}
                  </span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Your monthly usage</span>
                  <span className="m-kv-value tabular">
                    {memberCredits?.used ?? 0}
                    {memberCredits?.limit !== null && memberCredits?.limit !== undefined
                      ? ` / ${memberCredits.limit} cr`
                      : ' cr (unlimited)'}
                  </span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Channel handle</span>
                  <span className="m-kv-value mono">@{agentHandle}</span>
                </div>
              </div>
            </div>
          </section>

          {canManagePolicy && policy && (
            <>
              <section className="m-section">
                <h3 className="m-section-title">Autonomy mode</h3>
                <div className="m-chips">
                  {(['read_only', 'supervised', 'autonomous'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={savingPolicy}
                      className={`m-chip${policy.autonomy_mode === mode ? ' is-active' : ''}`}
                      onClick={() => void patchPolicy({ autonomy_mode: mode })}
                    >
                      {mode.replaceAll('_', ' ')}
                    </button>
                  ))}
                </div>
              </section>

              <section className="m-section">
                <h3 className="m-section-title">Roles with direct Agent access</h3>
                <div className="m-row-sub" style={{ whiteSpace: 'normal', marginBottom: 4 }}>
                  Unselected roles can still tag @{agentHandle} in Team Chat without burning direct
                  Agent credits.
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {ALL_ROLES.map((r) => {
                    const activeRoles: string[] = policy.floating_agent_roles || ['owner', 'admin'];
                    const enabled = r === 'owner' || activeRoles.includes(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        disabled={savingPolicy || r === 'owner'}
                        className={`m-chip${enabled ? ' is-active' : ''}`}
                        onClick={() => {
                          const next = enabled
                            ? activeRoles.filter((x) => x !== r)
                            : [...new Set([...activeRoles, r])];
                          void patchPolicy({ floating_agent_roles: next });
                        }}
                      >
                        {enabled ? '✓ ' : '+ '}
                        {r.replaceAll('_', ' ')}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="m-section">
                <h3 className="m-section-title">Per-role monthly credit caps</h3>
                <div className="m-flat-list">
                  {ALL_ROLES.filter((r) => r !== 'owner').map((r) => {
                    const currentCap = policy.role_credit_limits?.[r] ?? null;
                    return (
                      <div key={r} className="m-flat-row">
                        <div className="m-row-main">
                          <div className="m-row-title" style={{ textTransform: 'capitalize' }}>
                            {r.replaceAll('_', ' ')}
                          </div>
                          <div className="m-row-sub">
                            {currentCap === null ? 'Uses workspace pool' : `Capped at ${currentCap} credits/mo`}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 4 }}>
                          {[null, 20, 50, 100].map((cap) => (
                            <button
                              key={String(cap)}
                              type="button"
                              disabled={savingPolicy}
                              className={`m-chip${currentCap === cap ? ' is-active' : ''}`}
                              style={{ minHeight: 28, padding: '0 8px', fontSize: 11 }}
                              onClick={() =>
                                void patchPolicy({
                                  role_credit_limits: {
                                    ...(policy.role_credit_limits || {}),
                                    [r]: cap,
                                  },
                                })
                              }
                            >
                              {cap === null ? '∞' : cap}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          {memories.length > 0 && (
            <section className="m-section">
              <h3 className="m-section-title">
                <Brain size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
                Learned memory · {memories.length}
              </h3>
              <div className="m-flat-list">
                {memories.slice(0, 8).map((m) => (
                  <div key={m.id} className="m-flat-row">
                    <div className="m-row-main">
                      <div className="m-row-title">{m.category || 'Memory'}</div>
                      <div className="m-row-sub" style={{ whiteSpace: 'normal' }}>
                        {m.content}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Clean Sticky Composer Bar matching Team Chat */}
      {section === 'chat' && canUseDirect && (
        <div className="m-composer-dock">
          <form className="m-composer-pill" onSubmit={handleSubmit}>
            <button
              type="button"
              className={`m-composer-tool${showStarters ? ' is-active' : ''}`}
              aria-label="Starter prompts"
              onClick={() => setShowStarters((v) => !v)}
            >
              <Plus size={16} />
            </button>
            <textarea
              rows={1}
              className="m-composer-input"
              value={prompt}
              disabled={sending}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendPrompt();
                }
              }}
              placeholder={`Message ${agentDisplayName}…`}
              aria-label="Message AfriCore Agent"
            />
            <button
              type="submit"
              className="m-composer-send"
              disabled={sending || !prompt.trim()}
              aria-label="Send message"
            >
              <ArrowUp size={17} />
            </button>
          </form>
        </div>
      )}

      {/* Harness-Style Multi-Conversation Switcher Sheet */}
      <BottomSheet
        open={convSheetOpen}
        onClose={() => setConvSheetOpen(false)}
        title="Agent Conversations"
        footer={
          <button
            type="button"
            className="m-btn m-btn-primary m-btn-block"
            onClick={startNewConversation}
          >
            <MessageSquarePlus size={15} /> New Conversation
          </button>
        }
      >
        {conversations.length === 0 ? (
          <div className="m-empty">
            <MessageSquare size={20} />
            <p className="m-empty-title">No conversations yet</p>
            <span>Each task or question thread stays separate here.</span>
          </div>
        ) : (
          <div className="m-flat-list">
            {conversations.map((conv) => {
              const isActive = conv.id === activeConvId;
              return (
                <button
                  key={conv.id}
                  type="button"
                  className="m-chat-channel-row"
                  onClick={() => {
                    setActiveConvId(conv.id);
                    setSection('chat');
                    setConvSheetOpen(false);
                  }}
                >
                  <span className={`m-row-icon ${isActive ? 'tone-green' : ''}`}>
                    <MessageSquare size={15} />
                  </span>
                  <div className="m-chat-channel-body">
                    <div className="m-row-title">{conv.title}</div>
                    <div className="m-row-sub">
                      {conv.message_count} turn{conv.message_count === 1 ? '' : 's'} ·{' '}
                      {formatRelativeTime(conv.updated_at)}
                    </div>
                  </div>
                  {isActive && <Check size={16} color="var(--accent-fg)" />}
                </button>
              );
            })}
          </div>
        )}
      </BottomSheet>
    </>
  );
}
