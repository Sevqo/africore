import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowUp,
  Bot,
  Brain,
  Check,
  Clock,
  Play,
  ShieldAlert,
  Sparkles,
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
  'Draft a polite payment reminder for overdue invoices',
];

export function AgentTab({
  api,
  scope,
  currency,
  workspaceKind = 'business',
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  workspaceKind?: 'business' | 'personal' | 'developer';
}) {
  const [section, setSection] = useState<AgentSection>('chat');
  const [runs, setRuns] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [routines, setRoutines] = useState<any[]>([]);
  const [memories, setMemories] = useState<any[]>([]);
  const [prompt, setPrompt] = useState('');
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

    try {
      // Try autonomous agent endpoint first; fall back to read-only assistant if unavailable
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
      <div className="m-segment-bar" role="tablist" aria-label="AI Agent sections">
        <button
          type="button"
          className={`m-segment-pill${section === 'chat' ? ' is-active' : ''}`}
          onClick={() => setSection('chat')}
        >
          <Sparkles size={14} /> Thread
        </button>
        <button
          type="button"
          className={`m-segment-pill${section === 'approvals' ? ' is-active' : ''}`}
          onClick={() => setSection('approvals')}
        >
          <ShieldAlert size={14} /> Approvals{pendingApprovals.length ? ` (${pendingApprovals.length})` : ''}
        </button>
        {workspaceKind === 'business' && (
          <>
            <button
              type="button"
              className={`m-segment-pill${section === 'routines' ? ' is-active' : ''}`}
              onClick={() => setSection('routines')}
            >
              <Clock size={14} /> Routines
            </button>
            <button
              type="button"
              className={`m-segment-pill${section === 'memory' ? ' is-active' : ''}`}
              onClick={() => setSection('memory')}
            >
              <Brain size={14} /> Memory
            </button>
          </>
        )}
      </div>

      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

      {section === 'chat' && (
        <div className="m-agent-feed">
          {pendingApprovals.length > 0 && (
            <div
              className="m-card"
              style={{
                borderColor: 'color-mix(in srgb, var(--agent) 45%, transparent)',
                background: 'var(--agent-soft)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                  {pendingApprovals.length} agent action{pendingApprovals.length === 1 ? '' : 's'} awaiting review
                </div>
                <div style={{ fontSize: 12, color: 'var(--fg-secondary)' }}>
                  Approve or reject before execution.
                </div>
              </div>
              <button
                type="button"
                className="m-btn m-btn-primary m-btn-sm"
                onClick={() => setSection('approvals')}
              >
                Review
              </button>
            </div>
          )}

          {runs.length === 0 && !loading && (
            <div className="m-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div className="m-quick-icon tone-purple">
                  <Bot size={20} />
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>AfriCore Business Agent</div>
                  <div style={{ fontSize: 12.5, color: 'var(--fg-secondary)' }}>
                    Ask questions about invoices, stock, cash flow, CRM, or trigger guided actions.
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {STARTER_PROMPTS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    className="m-list-row"
                    style={{
                      borderRadius: 12,
                      border: '1px solid var(--border)',
                      background: 'var(--bg-surface)',
                      minHeight: 44,
                      padding: '9px 12px',
                    }}
                    onClick={() => void sendPrompt(starter)}
                  >
                    <span style={{ fontSize: 13.5, fontWeight: 500 }}>{starter}</span>
                    <ArrowUp size={15} color="var(--fg-muted)" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {runs.map((run) => (
            <article key={run.id} className="m-agent-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span className="m-pill tone-agent">
                  <Bot size={11} /> Agent Run
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <StatusPill status={run.status || 'completed'} />
                  <span style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                    {formatRelativeTime(run.created_at)}
                  </span>
                </div>
              </div>

              <div className="m-agent-prompt">{run.goal || run.prompt || 'Workspace task'}</div>

              {Array.isArray(run.tools || run.steps) && (run.tools || run.steps).length > 0 && (
                <div className="m-tool-pills">
                  {(run.tools || run.steps).slice(0, 5).map((step: any, i: number) => (
                    <span key={i} className="m-tool-pill">
                      <Wrench size={11} />
                      {typeof step === 'string' ? step : step.tool || step.name || `step_${i + 1}`}
                    </span>
                  ))}
                </div>
              )}

              <div className="m-agent-answer">
                {run.summary || run.final_answer || run.output || 'Run recorded in workspace history.'}
              </div>
            </article>
          ))}
        </div>
      )}

      {section === 'approvals' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {approvals.length === 0 ? (
            <div className="m-card m-empty">
              <ShieldAlert size={24} />
              <p className="m-empty-title">No agent approvals</p>
              <span>High-impact agent proposals appear here for one-tap review.</span>
            </div>
          ) : (
            approvals.map((app) => (
              <div key={app.id} className="m-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700, fontSize: 14.5 }}>
                    {app.action || app.tool || 'Proposed action'}
                  </span>
                  <StatusPill status={app.status} />
                </div>
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--fg-secondary)' }}>
                  {app.reason || app.summary || JSON.stringify(app.payload || {}).slice(0, 140)}
                </p>
                {app.status === 'pending' && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="m-btn m-btn-accent m-btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => decideApproval(app.id, 'approve')}
                    >
                      <Check size={15} /> Approve
                    </button>
                    <button
                      type="button"
                      className="m-btn m-btn-danger m-btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => decideApproval(app.id, 'reject')}
                    >
                      <X size={15} /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {section === 'routines' && (
        <div className="m-list">
          {routines.length === 0 ? (
            <div className="m-empty">
              <Clock size={24} />
              <p className="m-empty-title">No scheduled routines</p>
              <span>Create recurring AI routines from the desktop Agent workspace.</span>
            </div>
          ) : (
            routines.map((rt) => (
              <div key={rt.id} className="m-list-row">
                <div className="m-row-main">
                  <div className="m-row-title">{rt.name || rt.title}</div>
                  <div className="m-row-sub">{rt.schedule || rt.cron || 'On demand'}</div>
                </div>
                <button
                  type="button"
                  className="m-btn m-btn-secondary m-btn-sm"
                  onClick={() => triggerRoutine(rt.id)}
                >
                  <Play size={13} /> Run
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'memory' && (
        <div className="m-list">
          {memories.length === 0 ? (
            <div className="m-empty">
              <Brain size={24} />
              <p className="m-empty-title">No saved memory facts</p>
              <span>Agent workspace preferences and durable notes appear here.</span>
            </div>
          ) : (
            memories.map((m) => (
              <div key={m.id} className="m-list-row">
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

      {/* T3 Code Signature Floating Composer Dock */}
      {section === 'chat' && (
        <div className="m-composer-dock">
          <form className="m-composer-box" onSubmit={handleSubmit}>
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
            <button
              type="submit"
              className="m-send-btn"
              disabled={sending || !prompt.trim()}
              aria-label="Send message"
            >
              <ArrowUp size={18} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
