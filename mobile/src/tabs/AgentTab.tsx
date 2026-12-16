import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowUp,
  Bot,
  Brain,
  Check,
  ChevronLeft,
  Clock,
  Lock,
  MessageSquare,
  Play,
  Plus,
  ShieldAlert,
  Sliders,
  Wrench,
  X,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import { StatusPill } from '../components/StatusPill';

type AgentSection = 'chat' | 'approvals' | 'routines' | 'controls';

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
  const [prompt, setPrompt] = useState('');
  const [showStarters, setShowStarters] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');

    api('/agent/overview')
      .then((ov) => {
        if (!alive) return;
        setOverview(ov);
        setRuns(Array.isArray(ov?.runs) ? ov.runs : []);
        setApprovals(Array.isArray(ov?.approvals) ? ov.approvals : []);
        setRoutines(Array.isArray(ov?.routines) ? ov.routines : []);
        setMemories(Array.isArray(ov?.memory) ? ov.memory : []);
        setLoading(false);
      })
      .catch(async () => {
        // Fallback for minimal workspaces
        const [rRes, aRes, rtRes, mRes] = await Promise.allSettled([
          api('/agent/runs?limit=25'),
          api('/agent/approvals'),
          api('/agent/routines'),
          api('/agent/memory'),
        ]);
        if (!alive) return;
        if (rRes.status === 'fulfilled') setRuns(rRes.value?.data || []);
        if (aRes.status === 'fulfilled') setApprovals(aRes.value?.data || []);
        if (rtRes.status === 'fulfilled') setRoutines(rtRes.value?.data || []);
        if (mRes.status === 'fulfilled') setMemories(mRes.value?.data || []);
        setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [api, scope, revision]);

  async function sendPrompt(textOverride?: string) {
    const message = (textOverride ?? prompt).trim();
    if (!message || sending) return;
    setSending(true);
    setError('');
    setNotice('');
    setPrompt('');
    setShowStarters(false);

    try {
      const result = await api('/agent/runs', 'POST', {
        prompt: message,
        currency,
        computer_use: true,
        stage_in_sandbox: false,
        input_modality: 'text',
      });

      const savedRun = {
        id: result?.id || 'run-' + Date.now(),
        prompt: result?.prompt || message,
        status: result?.status || 'completed',
        summary: result?.summary || 'Completed request.',
        steps: result?.steps || [],
        result: result?.result || {},
        credits_used: result?.credits_used ?? 0,
        created_at: result?.created_at || new Date().toISOString(),
      };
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

  return (
    <>
      {onBack && (
        <div className="m-subbar">
          <button type="button" className="m-back-btn" aria-label="Back" onClick={onBack}>
            <ChevronLeft size={17} />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 className="m-subbar-title">{policy?.agent_display_name || 'AfriCore Agent'}</h2>
            <div className="m-row-sub">
              {workspaceName}
              {billing && typeof billing.remaining_credits === 'number'
                ? ` · ${billing.remaining_credits} credits left`
                : ''}
            </div>
          </div>
        </div>
      )}

      <div className="m-pill-row" role="tablist" aria-label="AI Agent sections">
        <button
          type="button"
          className={`m-action-pill${section === 'chat' ? ' is-primary' : ''}`}
          onClick={() => setSection('chat')}
        >
          <MessageSquare size={13} /> Thread
        </button>
        <button
          type="button"
          className={`m-action-pill${section === 'approvals' ? ' is-primary' : ''}`}
          onClick={() => setSection('approvals')}
        >
          <ShieldAlert size={13} /> Approvals{pendingApprovals.length ? ` (${pendingApprovals.length})` : ''}
        </button>
        {workspaceKind === 'business' && (
          <>
            <button
              type="button"
              className={`m-action-pill${section === 'routines' ? ' is-primary' : ''}`}
              onClick={() => setSection('routines')}
            >
              <Clock size={13} /> Routines
            </button>
            <button
              type="button"
              className={`m-action-pill${section === 'controls' ? ' is-primary' : ''}`}
              onClick={() => setSection('controls')}
            >
              <Sliders size={13} /> Controls
            </button>
          </>
        )}
      </div>

      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

      {section === 'chat' && (
        <div className="m-agent-feed">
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
              Review {pendingApprovals.length} pending approval{pendingApprovals.length === 1 ? '' : 's'}
            </button>
          )}

          {canUseDirect && (runs.length === 0 || showStarters) && !loading && (
            <div className="m-section">
              <div className="m-section-head">
                <h3 className="m-section-title">Operator &amp; Analyst starters</h3>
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

          {runs.map((run) => {
            const suggestions: string[] = Array.isArray(run.result?.suggestions)
              ? run.result.suggestions
              : [];
            const approvalId: string | null = run.result?.approval_id || null;
            return (
              <article key={run.id} className="m-agent-entry">
                <div className="m-agent-user-bubble">{run.prompt || 'Workspace task'}</div>

                {Array.isArray(run.steps) && run.steps.length > 0 && (
                  <div className="m-tool-pills">
                    {run.steps.slice(0, 4).map((step: any, i: number) => (
                      <span key={i} className="m-tool-pill">
                        <Wrench size={10} />
                        {typeof step === 'string' ? step : step.label || step.phase || `step_${i + 1}`}
                      </span>
                    ))}
                  </div>
                )}

                <div className="m-agent-answer">
                  {run.summary || 'Run recorded in workspace history.'}
                </div>

                {run.status === 'needs_input' && suggestions.length > 0 && (
                  <div className="m-pill-row" style={{ margin: '2px -16px 0' }}>
                    {suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className="m-action-pill"
                        onClick={() => void sendPrompt(s)}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}

                {run.status === 'awaiting_approval' && approvalId && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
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

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 'var(--fs-sub)',
                    color: 'var(--fg-muted)',
                  }}
                >
                  <Bot size={12} />
                  <span>{formatRelativeTime(run.created_at)}</span>
                  <StatusPill status={run.status || 'completed'} />
                  {typeof run.credits_used === 'number' && run.credits_used > 0 && (
                    <span className="tabular">{run.credits_used} cr</span>
                  )}
                </div>
              </article>
            );
          })}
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
              <span>Recurring Townie-style business briefings &amp; routines appear here.</span>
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
          </section>

          {canManagePolicy && policy && (
            <>
              <section className="m-section">
                <h3 className="m-section-title" style={{ marginBottom: 6 }}>
                  Autonomy mode
                </h3>
                <div className="m-pill-row">
                  {(['read_only', 'supervised', 'autonomous'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={savingPolicy}
                      className={`m-action-pill${policy.autonomy_mode === mode ? ' is-active' : ''}`}
                      onClick={() => void patchPolicy({ autonomy_mode: mode })}
                    >
                      {mode.replaceAll('_', ' ')}
                    </button>
                  ))}
                </div>
              </section>

              <section className="m-section">
                <h3 className="m-section-title" style={{ marginBottom: 4 }}>
                  Roles with direct Agent access
                </h3>
                <div className="m-row-sub" style={{ whiteSpace: 'normal', marginBottom: 6 }}>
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
                        className={`m-action-pill${enabled ? ' is-active' : ''}`}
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
                              className={`m-action-pill${currentCap === cap ? ' is-active' : ''}`}
                              style={{ height: 26, padding: '0 8px', fontSize: 11 }}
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

      {/* T3 Code iOS Floating Glass Composer */}
      {section === 'chat' && canUseDirect && (
        <div className="m-composer-dock">
          <form className="m-composer-glass" onSubmit={handleSubmit}>
            <textarea
              rows={1}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendPrompt();
                }
              }}
              placeholder="Ask AfriCore Agent anything…"
              aria-label="Message AfriCore Agent"
            />
            <div className="m-composer-bar">
              <div className="m-composer-left">
                <button
                  type="button"
                  className="m-composer-plus"
                  aria-label="Quick prompts"
                  onClick={() => setShowStarters((v) => !v)}
                >
                  <Plus size={17} />
                </button>
                <span style={{ fontSize: 'var(--fs-sub)', color: 'var(--fg-secondary)', fontWeight: 550 }}>
                  @{agentHandle} · {currency}
                </span>
              </div>
              <button
                type="submit"
                className="m-send-btn"
                disabled={sending || !prompt.trim()}
                aria-label="Send message"
              >
                <ArrowUp size={16} />
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
