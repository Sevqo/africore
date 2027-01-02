import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { SandboxCloneStage } from './SandboxCloneStage';
import { AgentMarkdown } from './AgentMarkdown';
import { useMultimodalInput } from './useMultimodalInput';
import {
  dispatchAgentWorkspaceCommitted,
  type AgentDestination,
  type ComputerUseStep,
  type SandboxCloneBlueprint,
} from './computer-use';
import type { API } from '../operations/UI';
import './agent.css';

const FLOAT_PROMPTS: Record<'business' | 'personal' | 'developer', { label: string; prompt: string }[]> = {
  business: [
    {
      label: 'Growth & sales diagnosis',
      prompt: 'How is our business faring and how can we improve sales and win more customers?',
    },
    { label: 'Upcoming schedule', prompt: 'What meetings and tasks do I have scheduled?' },
    { label: 'Web research', prompt: 'Search the web for East Africa SME invoicing trends' },
    { label: 'Schedule meeting', prompt: 'Schedule a meeting tomorrow' },
    { label: 'Log CRM lead', prompt: 'Create a CRM lead for Savannah Retail KES 65000' },
  ],
  personal: [
    { label: 'Savings & budget check', prompt: 'Analyze my personal finances & savings rate' },
    { label: 'Web research', prompt: 'Search the web for personal emergency fund best practices' },
    { label: 'Schedule check-in', prompt: 'Schedule a Personal Budget Review tomorrow at 9am' },
    { label: 'Log expense', prompt: 'Record an expense of KES 2500 for groceries' },
  ],
  developer: [
    { label: 'API & webhook audit', prompt: 'Diagnose my sandbox API logs & error rate' },
    { label: 'Web research', prompt: 'Search the web for webhook idempotency best practices' },
    { label: 'New sandbox app', prompt: 'Create a sandbox developer app called Checkout Sync' },
    { label: 'Personal summary', prompt: 'Inspect my linked Personal workspace summary' },
  ],
};

const ACTION_OR_RESEARCH_TOOLS = new Set([
  'web_research',
  'read_public_url',
  'analyze_app',
  'schedule_meeting',
  'update_or_cancel_meeting',
  'create_project',
  'create_task',
  'complete_work_task',
  'create_crm_lead',
  'update_crm_lead_stage',
  'create_draft_invoice',
  'create_customer',
  'record_expense',
  'record_personal_income',
  'create_obligation',
  'manage_personal_budget',
  'create_sales_quotation',
  'create_inventory_product',
  'create_support_ticket',
  'create_marketing_campaign',
  'create_suite_record',
  'create_document',
  'post_channel_message',
  'send_workspace_reply',
  'create_developer_application',
]);

function looksLikeActionOrResearch(text: string): boolean {
  const p = text.toLowerCase();
  if (/^(?:hi|hello|hey|thanks|thank\s+you|ok|okay|what\s+can\s+you\s+do|who\s+are\s+you)\b/.test(p.trim())) {
    return false;
  }
  return /\b(schedule|book|create|add|new|draft|record|log|register|cancel|reschedule|complete|move|update|post|publish|search\s+(?:the\s+)?(?:web|internet|online)|web\s+research|https?:\/\/)\b/.test(p);
}

export function FloatingAgent({
  api,
  workspaceId,
  workspaceKind,
  currency = 'KES',
  onOpenFullStudio,
  onNavigateDestination,
}: {
  api: API;
  workspaceId: string;
  workspaceKind: 'business' | 'personal' | 'developer';
  currency?: string;
  onOpenFullStudio: () => void;
  onNavigateDestination: (dest: AgentDestination) => void;
}) {
  const [open, setOpen] = useState(false);
  const [minimizedForSandbox, setMinimizedForSandbox] = useState(false);
  const [overview, setOverview] = useState<any>(null);
  const [prompt, setPrompt] = useState('');
  const [pendingPrompt, setPendingPrompt] = useState('');
  const [activeConvId, setActiveConvId] = useState<string>(() => 'conv_' + crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [sandboxRun, setSandboxRun] = useState<{
    runId: string;
    approvalId: string | null;
    actionSummary: string;
    status: string;
    blueprint: SandboxCloneBlueprint;
    steps: ComputerUseStep[];
    destination?: AgentDestination;
    isWorking?: boolean;
    workingPrompt?: string;
  } | null>(null);
  const [editedParams, setEditedParams] = useState<Record<string, any>>({});
  const [editingApprovalId, setEditingApprovalId] = useState<string | null>(null);
  const [sandboxWidth, setSandboxWidth] = useState<number>(480);
  const [usedVoice, setUsedVoice] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const initializedConv = useRef(false);

  const multimodal = useMultimodalInput(
    api,
    useCallback((transcript: string) => {
      setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
      setUsedVoice(true);
    }, []),
    useCallback((msg: string) => setError(msg), []),
  );

  const closeAllSandbox = useCallback(() => {
    setSandboxRun(null);
    setMinimizedForSandbox(false);
    setEditedParams({});
    setEditingApprovalId(null);
  }, []);

  useEffect(() => {
    closeAllSandbox();
    initializedConv.current = false;
    setActiveConvId('conv_' + crypto.randomUUID());
  }, [workspaceId, workspaceKind, closeAllSandbox]);

  async function refresh() {
    if (!workspaceId) return;
    try {
      const data = await api('/agent/overview');
      setOverview(data);
      if (!initializedConv.current) {
        initializedConv.current = true;
        const latestConv =
          data?.conversations?.[0]?.id ||
          (data?.runs?.[0] ? String(data.runs[0].conversation_id || `conv_${data.runs[0].id}`) : '');
        if (latestConv) setActiveConvId(latestConv);
      }
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    if (open) void refresh();
  }, [open, workspaceId, workspaceKind]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(116, Math.max(38, el.scrollHeight))}px`;
  }, [prompt, open]);

  useEffect(() => {
    if (open) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, activeConvId, overview?.runs?.length, busy]);

  function openRunInComputerUse(run: any) {
    const fallbackClone: SandboxCloneBlueprint = {
      clone_kind:
        run?.tool_name === 'web_research' || run?.tool_name === 'read_public_url'
          ? 'research'
          : 'intelligence',
      page_title: `AfriCore ${run?.result?.destination?.tab || 'Intelligence'}`,
      section_label: run?.tool_name || 'Workspace Inspection',
      primary_cta: 'Open in Workspace',
      tool_id: run?.tool_name || 'analyze_business',
      target_tab: run?.result?.destination?.tab || 'Overview',
      target_app: run?.result?.destination?.app,
      currency,
      staged_params: { prompt: run?.prompt || '', summary: run?.summary || '' },
      editable_fields: [],
    };
    const clone: SandboxCloneBlueprint = run?.result?.sandbox_clone || fallbackClone;
    setEditedParams({});
    setOpen(false);
    setMinimizedForSandbox(true);
    setSandboxRun({
      runId: run.id,
      approvalId: run.status === 'awaiting_approval' ? run.result?.approval_id || null : null,
      actionSummary: run.summary || run.prompt || '',
      status: run.status || 'completed',
      blueprint: clone,
      steps: run.steps || [],
      destination: run.result?.destination,
      isWorking: false,
    });
  }

  async function submitPrompt(text?: string) {
    const clean = (text ?? prompt).trim();
    const hasImages = multimodal.attachments.length > 0;
    const effectivePrompt = clean || (hasImages ? 'Analyze this attached image and suggest the best workspace action' : '');
    if (effectivePrompt.length < 2 || busy) return;
    setBusy(true);
    setPendingPrompt(effectivePrompt);
    setPrompt('');
    setError('');
    // A1: Auto-open split-screen Computer Use during working state only for actions/writes & deep research;
    // keep quick Q&A and greetings seamlessly in chat!
    const shouldPreOpenStage = hasImages || looksLikeActionOrResearch(effectivePrompt);
    if (shouldPreOpenStage) {
      const bootingBlueprint: SandboxCloneBlueprint = {
        clone_kind: 'intelligence',
        page_title: 'AfriCore Virtual Screen',
        section_label: 'Operating workspace tools…',
        primary_cta: 'Open in Workspace',
        tool_id: 'working',
        target_tab: 'Workspace',
        currency,
        staged_params: { prompt: effectivePrompt },
        editable_fields: [],
      };
      setSandboxRun({
        runId: 'working',
        approvalId: null,
        actionSummary: effectivePrompt,
        status: 'running',
        blueprint: bootingBlueprint,
        steps: [],
        isWorking: true,
        workingPrompt: effectivePrompt,
      });
    }
    try {
      const modality =
        hasImages && usedVoice
          ? 'multimodal'
          : hasImages
            ? 'image'
            : usedVoice
              ? 'voice'
              : 'text';
      const existingTitle = (overview?.conversations || []).find((c: any) => c.id === activeConvId)?.title;
      const run = await api(
        '/agent/runs',
        'POST',
        {
          prompt: effectivePrompt,
          currency,
          computer_use: true,
          stage_in_sandbox: true,
          input_modality: modality,
          attachments: multimodal.attachments,
          conversation_id: activeConvId,
          conversation_title: existingTitle || effectivePrompt.replace(/\s+/g, ' ').trim().slice(0, 60),
        },
        { 'Idempotency-Key': crypto.randomUUID() },
      );
      setUsedVoice(false);
      multimodal.clearAttachments();
      await refresh();

      const shouldAutoShowStage =
        run?.status === 'awaiting_approval' ||
        (run?.status === 'completed' && ACTION_OR_RESEARCH_TOOLS.has(String(run?.tool_name || '')));

      if (run?.status === 'needs_input' || !shouldAutoShowStage) {
        closeAllSandbox();
        setOpen(true);
        window.setTimeout(() => textareaRef.current?.focus(), 40);
      } else {
        openRunInComputerUse(run);
      }
    } catch (e) {
      closeAllSandbox();
      setError((e as Error).message);
      setOpen(true);
    } finally {
      setBusy(false);
      setPendingPrompt('');
    }
  }

  async function decide(
    approvalId: string,
    decision: 'approve' | 'reject',
    overrideEdits?: Record<string, any>,
  ) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const editsToSend = overrideEdits || editedParams;
      const hasEdits = Object.keys(editsToSend).length > 0;
      const res = await api(`/agent/approvals/${approvalId}/decide`, 'POST', {
        decision,
        note: '',
        ...(decision === 'approve' && hasEdits ? { edited_params: editsToSend } : {}),
      });
      await refresh();

      if (decision === 'approve') {
        const dest: AgentDestination | undefined =
          res?.run?.result?.destination || sandboxRun?.destination;
        closeAllSandbox();
        if (dest) {
          onNavigateDestination(dest);
        }
        dispatchAgentWorkspaceCommitted({
          workspaceId,
          destination: dest,
          recordId: res?.run?.result?.record_id || null,
        });
      } else {
        closeAllSandbox();
      }
    } catch (e) {
      setError((e as Error).message);
      setOpen(true);
    } finally {
      setBusy(false);
    }
  }

  const noopDone = useCallback(() => {}, []);

  const pendingApprovals: any[] = (overview?.approvals || []).filter(
    (item: any) => item.status === 'pending',
  );
  const runs: any[] = overview?.runs || [];
  const activeConvRuns = runs
    .filter((r: any) => String(r.conversation_id || `conv_${r.id}`) === activeConvId)
    .sort((a: any, b: any) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const activeClarificationRun = activeConvRuns.find((r) => r.status === 'needs_input');
  const creditsRemaining = overview?.billing?.credits_remaining;
  const agentHandle = overview?.policy?.agent_handle;
  const isolationLabel =
    overview?.boundary?.isolation_label ||
    (workspaceKind === 'business'
      ? 'Business Sandboxed'
      : 'Personal + Dev · Business Blocked');

  return (
    <>
      {sandboxRun && (
        <SandboxCloneStage
          blueprint={sandboxRun.blueprint}
          steps={sandboxRun.steps}
          status={sandboxRun.status}
          editedParams={editedParams}
          onChangeParam={(key, val) => setEditedParams((prev) => ({ ...prev, [key]: val }))}
          onPlaybackDone={noopDone}
          onDismiss={closeAllSandbox}
          widthPx={sandboxWidth}
          onWidthChange={setSandboxWidth}
          approvalId={sandboxRun.approvalId}
          busy={busy}
          isWorking={sandboxRun.isWorking}
          workingPrompt={sandboxRun.workingPrompt}
          runSummary={sandboxRun.actionSummary}
          error={error}
          onApprove={
            sandboxRun.approvalId ? () => void decide(sandboxRun.approvalId!, 'approve') : undefined
          }
          onReject={
            sandboxRun.approvalId ? () => void decide(sandboxRun.approvalId!, 'reject') : undefined
          }
          onOpenDestination={
            sandboxRun.destination
              ? () => {
                  const d = sandboxRun.destination!;
                  closeAllSandbox();
                  onNavigateDestination(d);
                }
              : undefined
          }
          onOpenChat={() => {
            setOpen(true);
            setMinimizedForSandbox(false);
          }}
        />
      )}

      {open && (
        <aside
          className="agent-float-window"
          role="dialog"
          aria-modal="false"
          aria-labelledby="floating-agent-title"
        >
          <header className="agent-float-header">
            <div className="agent-float-header-title">
              <div className="agent-float-title-row">
                <span className="agent-float-pulse" aria-hidden="true" />
                <strong id="floating-agent-title">
                  {overview?.policy?.agent_display_name || 'AfriCore Agent'}
                </strong>
                {agentHandle && <code className="agent-float-handle">@{agentHandle}</code>}
              </div>
              <span>
                {isolationLabel}
                {overview?.provider?.billing_mode === 'byok_zero_credits'
                  ? ` · ${overview.provider.model || overview.provider.provider} (BYOK · 0 cr)`
                  : typeof creditsRemaining === 'number'
                    ? ` · ${creditsRemaining} cr`
                    : ''}
              </span>
            </div>
            <div className="agent-float-header-actions">
              <button
                type="button"
                className="agent-float-icon-btn"
                title="Open Full Agent Studio"
                aria-label="Open Full Agent Studio"
                onClick={() => {
                  setOpen(false);
                  closeAllSandbox();
                  onOpenFullStudio();
                }}
              >
                <Icon name="external" width={14} height={14} />
              </button>
              <button
                type="button"
                className="agent-float-icon-btn"
                title="Close Agent Window"
                aria-label="Close Agent Window"
                onClick={() => {
                  setOpen(false);
                  if (!sandboxRun?.approvalId) {
                    closeAllSandbox();
                  }
                }}
              >
                <Icon name="close" width={14} height={14} />
              </button>
            </div>
          </header>

          <div className="agent-float-body">
            {error && (
              <div className="alert error" role="alert">
                {error}
              </div>
            )}

            {overview && overview.can_use_floating_agent === false ? (
              <div
                className="agent-run-card"
                style={{ display: 'grid', gap: 10, padding: 14, background: '#f8fafc' }}
              >
                <strong>Floating Agent is restricted for your role</strong>
                <p style={{ margin: 0, fontSize: 12.5, color: '#475569' }}>
                  Floating Agent access is granted by workspace administrators. You can still
                  collaborate with{' '}
                  <code>@{agentHandle || 'workspace-agent'}</code> anytime inside{' '}
                  <strong>Work Discussions</strong>.
                </p>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    setOpen(false);
                    onNavigateDestination({
                      tab: 'Apps',
                      app: 'work',
                      section: 'discussions',
                      workspace_id: workspaceId,
                      workspace_kind: workspaceKind,
                    });
                  }}
                >
                  Open Work Discussions
                </button>
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: 11,
                    color: '#0f766e',
                    background: '#ecfdf5',
                    padding: '5px 9px',
                    borderRadius: 8,
                  }}
                >
                  <span>Privacy Shield Active · Encrypted at rest</span>
                  {overview?.memory_blocks && (
                    <span>
                      Hermes Memory: {overview.memory?.length || 0} facts
                    </span>
                  )}
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    marginBottom: 8,
                  }}
                >
                  <select
                    aria-label="Select agent conversation"
                    value={activeConvId}
                    onChange={(e) => setActiveConvId(e.target.value)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      minHeight: 32,
                      padding: '4px 8px',
                      borderRadius: 7,
                      border: '1px solid #d1d5db',
                      background: '#ffffff',
                      fontSize: 12,
                    }}
                  >
                    {!(overview?.conversations || []).some((c: any) => c.id === activeConvId) && (
                      <option value={activeConvId}>New chat</option>
                    )}
                    {(overview?.conversations || []).map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.title} ({c.message_count})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="secondary-button"
                    style={{ minHeight: 32, padding: '4px 10px', fontSize: 12, flexShrink: 0 }}
                    onClick={() => {
                      setActiveConvId('conv_' + crypto.randomUUID());
                      setPrompt('');
                      setError('');
                    }}
                  >
                    + New chat
                  </button>
                </div>

                {activeConvRuns.length === 0 && (
                  <div className="agent-quick-chips" aria-label="Quick agent actions">
                    {(FLOAT_PROMPTS[workspaceKind] || FLOAT_PROMPTS.business).map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        className="agent-quick-chip"
                        disabled={busy}
                        onClick={() => void submitPrompt(item.prompt)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}

            {pendingApprovals.map((item: any) => {
              const fields: any[] = item.payload?.sandbox_clone?.editable_fields || [];
              const isEditing = editingApprovalId === item.id;
              return (
                <article key={item.id} className="agent-approval-card">
                  <div className="agent-run-top">
                    <strong>{item.action_summary}</strong>
                    <span className="agent-status-chip agent-status-pending">Staged</span>
                  </div>
                  {isEditing && fields.length > 0 && (
                    <div className="agent-clone-editor-grid" style={{ marginTop: 8, marginBottom: 8 }}>
                      {fields.map((field: any) => {
                        const val =
                          editedParams[field.key] !== undefined
                            ? editedParams[field.key]
                            : field.value;
                        return (
                          <label
                            key={field.key}
                            className={
                              field.type === 'textarea'
                                ? 'agent-clone-field agent-clone-field-wide'
                                : 'agent-clone-field'
                            }
                          >
                            <span>{field.label}</span>
                            {field.type === 'textarea' ? (
                              <textarea
                                rows={2}
                                value={String(val ?? '')}
                                onChange={(e) =>
                                  setEditedParams((prev) => ({ ...prev, [field.key]: e.target.value }))
                                }
                              />
                            ) : (
                              <input
                                type={
                                  field.type === 'number'
                                    ? 'number'
                                    : field.type === 'time'
                                      ? 'time'
                                      : 'text'
                                }
                                value={val}
                                onChange={(e) =>
                                  setEditedParams((prev) => ({
                                    ...prev,
                                    [field.key]:
                                      field.type === 'number'
                                        ? Number(e.target.value)
                                        : e.target.value,
                                  }))
                                }
                              />
                            )}
                          </label>
                        );
                      })}
                    </div>
                  )}
                  <div className="agent-approval-actions">
                    {item.payload?.sandbox_clone && !sandboxRun && (
                      <button
                        type="button"
                        className="secondary-button agent-cu-btn"
                        disabled={busy}
                        onClick={() => {
                          setOpen(false);
                          setMinimizedForSandbox(true);
                          setSandboxRun({
                            runId: item.run_id,
                            approvalId: item.id,
                            actionSummary: item.action_summary,
                            status: 'awaiting_approval',
                            blueprint: item.payload.sandbox_clone,
                            steps: [],
                          });
                        }}
                      >
                        Computer Use
                      </button>
                    )}
                    {fields.length > 0 && (
                      <button
                        type="button"
                        className="secondary-button agent-cu-btn"
                        disabled={busy}
                        onClick={() => {
                          if (isEditing) {
                            setEditingApprovalId(null);
                          } else {
                            setEditedParams({});
                            setEditingApprovalId(item.id);
                          }
                        }}
                      >
                        {isEditing ? 'Done' : 'Edit'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="button agent-cu-btn"
                      disabled={busy}
                      onClick={() => void decide(item.id, 'approve')}
                    >
                      {isEditing ? 'Save & Approve' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      className="secondary-button agent-cu-btn"
                      disabled={busy}
                      onClick={() => void decide(item.id, 'reject')}
                    >
                      Discard
                    </button>
                  </div>
                </article>
              );
            })}

            {activeConvRuns.map((run: any) => {
              const creditLabel =
                run.status === 'needs_input'
                  ? ' · Clarifying'
                  : run.result?.billing_mode === 'byok_zero_credits'
                    ? ' · BYOK (0 cr)'
                    : run.credits_used > 0
                      ? ` · ${run.credits_used} cr`
                      : ' · 0 cr';
              return (
              <article
                key={run.id}
                className={
                  run.status === 'needs_input'
                    ? 'agent-run-card agent-run-clarify'
                    : 'agent-run-card'
                }
              >
                <div className="agent-run-top">
                  <span>
                    <code>{run.tool_name}</code>
                    {creditLabel}
                  </span>
                  <span className={`agent-status-chip agent-status-${run.status}`}>
                    {run.status === 'needs_input'
                      ? 'Needs details'
                      : String(run.status).replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="agent-run-prompt">{run.prompt}</p>
                <div className="agent-run-summary">
                  <AgentMarkdown text={run.summary || ''} />
                </div>
                {run.status !== 'needs_input' && run.tool_name !== 'workspace_help' && (
                  <div className="agent-approval-actions" style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      className="quiet-button"
                      style={{ fontSize: 11.5, minHeight: 26, padding: '2px 8px' }}
                      onClick={() => openRunInComputerUse(run)}
                    >
                      Watch Computer Use
                    </button>
                    {run.result?.destination && (
                      <button
                        type="button"
                        className="quiet-button"
                        style={{ fontSize: 11.5, minHeight: 26, padding: '2px 8px' }}
                        onClick={() => {
                          setOpen(false);
                          onNavigateDestination(run.result.destination);
                        }}
                      >
                        Open {run.result.destination.tab}
                      </button>
                    )}
                  </div>
                )}
                {Array.isArray(run.result?.data?.recommended_actions) &&
                  run.result.data.recommended_actions.length > 0 && (
                    <div className="agent-followup-chips">
                      {run.result.data.recommended_actions.map((act: any, idx: number) => (
                        <button
                          key={idx}
                          type="button"
                          className="agent-followup-btn"
                          disabled={busy}
                          onClick={() => void submitPrompt(act.action_prompt)}
                        >
                          <Icon name="bolt" width={12} height={12} />
                          <span>{act.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
              </article>
              );
            })}

            {busy && pendingPrompt && (
              <article className="agent-working-card" aria-live="polite">
                <p className="agent-run-prompt" style={{ margin: 0 }}>{pendingPrompt}</p>
                <div className="agent-working-row">
                  <span className="agent-working-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  <span>Agent is working in your workspace…</span>
                </div>
                <div className="agent-working-shimmer" aria-hidden="true" />
              </article>
            )}
            <div ref={messagesEndRef} />
              </>
            )}
          </div>

          {overview?.can_use_floating_agent !== false && (
          <footer className="agent-float-footer">
            {multimodal.attachments.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                {multimodal.attachments.map((att, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '3px 7px',
                      border: '1px solid #d1d5db',
                      borderRadius: 10,
                      background: '#f9fafb',
                      fontSize: 11,
                    }}
                  >
                    <img
                      src={att.data_url}
                      alt={att.filename}
                      style={{ width: 22, height: 22, objectFit: 'cover', borderRadius: 6 }}
                    />
                    <span style={{ maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {att.filename}
                    </span>
                    <button
                      type="button"
                      className="quiet-button"
                      style={{ padding: '0 4px', minHeight: 18, fontSize: 11 }}
                      onClick={() => multimodal.removeAttachment(idx)}
                      aria-label={`Remove ${att.filename}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            {(multimodal.recording || multimodal.transcribing || multimodal.voiceNote) && (
              <div style={{ fontSize: 11, color: multimodal.recording ? '#b91c1c' : '#475569', marginBottom: 4 }}>
                {multimodal.recording
                  ? `Recording voice (${multimodal.recordSeconds}s)${multimodal.liveSpeech ? `: "${multimodal.liveSpeech}"` : '…'}`
                  : multimodal.transcribing
                    ? 'Transcribing voice clip…'
                    : multimodal.voiceNote}
              </div>
            )}
            <form
              className="agent-composer-shell"
              onSubmit={(e) => {
                e.preventDefault();
                void submitPrompt();
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  if (e.target.files) void multimodal.addImageFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <textarea
                ref={textareaRef}
                className="agent-chat-textarea"
                aria-label="Tell AfriCore Agent what to do"
                placeholder={
                  activeClarificationRun
                    ? 'Reply with the topic, title, or preferred time…'
                    : 'Ask anything, paste/attach an image, or record voice…'
                }
                value={prompt}
                rows={1}
                onChange={(e) => setPrompt(e.target.value)}
                onPaste={(e) => {
                  const files = Array.from(e.clipboardData?.files || []).filter((f) =>
                    f.type.startsWith('image/'),
                  );
                  if (files.length) void multimodal.addImageFiles(files);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void submitPrompt();
                  }
                }}
                disabled={busy}
              />
              <div className="agent-composer-bar">
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className={multimodal.recording ? 'danger-button' : 'quiet-button'}
                    style={{ padding: '4px 8px', minHeight: 28, fontSize: 11.5 }}
                    disabled={busy || multimodal.transcribing}
                    aria-label={multimodal.recording ? 'Stop voice recording' : 'Record voice instruction'}
                    title={multimodal.recording ? 'Stop recording' : 'Voice record'}
                    onClick={() =>
                      multimodal.recording
                        ? multimodal.stopVoiceRecording()
                        : void multimodal.startVoiceRecording()
                    }
                  >
                    {multimodal.recording ? `Stop (${multimodal.recordSeconds}s)` : 'Mic'}
                  </button>
                  <button
                    type="button"
                    className="quiet-button"
                    style={{ padding: '4px 8px', minHeight: 28, fontSize: 11.5 }}
                    disabled={busy}
                    aria-label="Attach image"
                    title="Upload PNG/JPEG/WebP image"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Image
                  </button>
                </div>
                <button
                  type="submit"
                  className="button agent-send-btn"
                  disabled={busy || (prompt.trim().length < 2 && multimodal.attachments.length === 0)}
                >
                  <Icon name="bolt" width={13} height={13} />
                  <span>{busy ? '…' : 'Send'}</span>
                </button>
              </div>
            </form>
          </footer>
          )}
        </aside>
      )}

      {!minimizedForSandbox || !sandboxRun ? (
        <button
          type="button"
          className={open ? 'agent-float-launcher is-open' : 'agent-float-launcher'}
          aria-expanded={open}
          aria-label={open ? 'Close AfriCore Autonomous Agent' : 'Open AfriCore Autonomous Agent'}
          onClick={() => setOpen((prev) => !prev)}
        >
          <span className="agent-launcher-orb" aria-hidden="true">
            <Icon name="bolt" width={14} height={14} />
          </span>
          <span className="agent-launcher-label">Agent</span>
          {pendingApprovals.length > 0 && (
            <span className="agent-float-badge">{pendingApprovals.length}</span>
          )}
        </button>
      ) : null}
    </>
  );
}
