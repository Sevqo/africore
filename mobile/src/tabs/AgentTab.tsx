import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowUp,
  Bot,
  Brain,
  Check,
  ChevronLeft,
  Clock,
  MessageSquare,
  Play,
  Plus,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import { StatusPill } from '../components/StatusPill';

type AgentSection = 'chat' | 'approvals' | 'routines' | 'memory';

const STARTER_PROMPTS = [
  'Summarize my cash flow and overdue invoices',
  'Which customers have open balances?',
  'Check low stock and pending orders',
  'Draft a payment reminder for overdue invoices',
];

export function AgentTab({
  api,
  scope,
  currency,
  workspaceKind = 'business',
  workspaceName = 'AfriCore',
  onBack,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  workspaceKind?: 'business' | 'personal' | 'developer';
  workspaceName?: string;
  onBack?: () => void;
}) {
  const [section, setSection] = useState<AgentSection>('chat');
  const [runs, setRuns] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [routines, setRoutines] = useState<any[]>([]);
  const [memories, setMemories] = useState<any[]>([]);
  const [prompt, setPrompt] = useState('');
  const [showStarters, setShowStarters] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');

    Promise.allSettled([
      api('/agent/runs?limit=25'),
      api('/agent/approvals'),
      api('/agent/routines'),
      api('/agent/memory'),
    ]).then(([rRes, aRes, rtRes, mRes]) => {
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
  }, [scope, revision]);

  async function sendPrompt(textOverride?: string) {
    const message = (textOverride ?? prompt).trim();
    if (!message || sending) return;
    setSending(true);
    setError('');
    setNotice('');
    setPrompt('');
    setShowStarters(false);

    try {
      let result: any;
      try {
        result = await api('/agent/runs', 'POST', {
          goal: message,
          prompt: message,
          mode: 'interactive',
          currency,
        });
      } catch {
        result = await api('/assistant', 'POST', {
          question: message,
          currency,
        });
      }

      const syntheticRun = {
        id: result?.id || result?.run?.id || 'run-' + Date.now(),
        goal: message,
        status: result?.status || result?.run?.status || 'completed',
        summary:
          result?.summary ||
          result?.answer ||
          result?.run?.summary ||
          result?.response ||
          'Completed request.',
        tools: result?.tools || result?.steps || [],
        created_at: new Date().toISOString(),
      };
      setRuns((prev) => [syntheticRun, ...prev.filter((r) => r.id !== syntheticRun.id)]);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message || 'Unable to run assistant right now.');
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
      setNotice(decision === 'approve' ? 'Action approved.' : 'Action rejected.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function triggerRoutine(id: string) {
    setError('');
    try {
      await api(`/agent/routines/${id}/run`, 'POST', {});
      setNotice('Routine triggered.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendPrompt();
  }

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');

  return (
    <>
      {onBack && (
        <div className="m-subbar">
          <button type="button" className="m-back-btn" aria-label="Back" onClick={onBack}>
            <ChevronLeft size={18} />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 className="m-subbar-title">AfriCore Agent</h2>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{workspaceName}</div>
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
              className={`m-action-pill${section === 'memory' ? ' is-primary' : ''}`}
              onClick={() => setSection('memory')}
            >
              <Brain size={13} /> Memory
            </button>
          </>
        )}
      </div>

      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

      {section === 'chat' && (
        <div className="m-agent-feed">
          {pendingApprovals.length > 0 && (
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

          {(runs.length === 0 || showStarters) && !loading && (
            <div className="m-section">
              <div className="m-section-head">
                <h3 className="m-section-title">Suggested prompts</h3>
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
                    <ArrowUp size={15} color="var(--fg-muted)" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {runs.map((run) => (
            <article key={run.id} className="m-agent-entry">
              <div className="m-agent-user-bubble">{run.goal || run.prompt || 'Workspace task'}</div>

              {Array.isArray(run.tools || run.steps) && (run.tools || run.steps).length > 0 && (
                <div className="m-tool-pills">
                  {(run.tools || run.steps).slice(0, 5).map((step: any, i: number) => (
                    <span key={i} className="m-tool-pill">
                      <Wrench size={10} />
                      {typeof step === 'string' ? step : step.tool || step.name || `step_${i + 1}`}
                    </span>
                  ))}
                </div>
              )}

              <div className="m-agent-answer">
                {run.summary || run.final_answer || run.output || 'Run recorded in workspace history.'}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 11.5,
                  color: 'var(--fg-muted)',
                }}
              >
                <Bot size={12} />
                <span>{formatRelativeTime(run.created_at)}</span>
                <StatusPill status={run.status || 'completed'} />
              </div>
            </article>
          ))}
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
                style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 14.5 }}>{app.action || app.tool || 'Proposed action'}</strong>
                  <StatusPill status={app.status} />
                </div>
                <div style={{ fontSize: 13, color: 'var(--fg-secondary)' }}>
                  {app.reason || app.summary || JSON.stringify(app.payload || {}).slice(0, 140)}
                </div>
                {app.status === 'pending' && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="m-btn m-btn-accent m-btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => decideApproval(app.id, 'approve')}
                    >
                      <Check size={14} /> Approve
                    </button>
                    <button
                      type="button"
                      className="m-btn m-btn-danger m-btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => decideApproval(app.id, 'reject')}
                    >
                      <X size={14} /> Reject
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
              <span>Recurring AI routines configured in your workspace appear here.</span>
            </div>
          ) : (
            routines.map((rt) => (
              <div key={rt.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{rt.name || rt.title}</div>
                  <div className="m-row-sub">{rt.schedule || rt.cron || 'On demand'}</div>
                </div>
                <button
                  type="button"
                  className="m-btn m-btn-secondary m-btn-sm"
                  onClick={() => triggerRoutine(rt.id)}
                >
                  <Play size={12} /> Run
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'memory' && (
        <div className="m-flat-list">
          {memories.length === 0 ? (
            <div className="m-empty">
              <p className="m-empty-title">No saved memory facts</p>
              <span>Workspace preferences and durable notes appear here.</span>
            </div>
          ) : (
            memories.map((m) => (
              <div key={m.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{m.key || m.category || 'Workspace note'}</div>
                  <div className="m-row-sub" style={{ whiteSpace: 'normal' }}>
                    {m.content || m.value}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Exact T3 Code iOS Floating Glass Composer (Matches IMG_5555.png) */}
      {section === 'chat' && (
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
                  <Plus size={18} />
                </button>
                <span style={{ fontSize: 12.5, color: 'var(--fg-secondary)', fontWeight: 550 }}>
                  AfriCore AI · {currency}
                </span>
              </div>
              <button
                type="submit"
                className="m-send-btn"
                disabled={sending || !prompt.trim()}
                aria-label="Send message"
              >
                <ArrowUp size={17} />
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
