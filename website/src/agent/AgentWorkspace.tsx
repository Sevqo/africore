import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { DataTable } from '../components/DataTable';
import { SandboxCloneStage } from './SandboxCloneStage';
import { AgentMarkdown } from './AgentMarkdown';
import { useMultimodalInput } from './useMultimodalInput';
import {
  formatAgentMoney,
  type AgentDestination,
  type SandboxCloneBlueprint,
} from './computer-use';
import { roles as allWorkspaceRoles } from '../../../src/platform/roles';
import type { API } from '../operations/UI';
import './agent.css';

type StudioTab = 'command' | 'routines' | 'permissions' | 'provider' | 'billing' | 'memory';

const QUICK_PROMPTS: Record<'business' | 'personal' | 'developer', string[]> = {
  business: [
    'Analyze my business performance and receivables',
    'Fetch my latest documents',
    'Search the web for East Africa SME invoicing trends',
    'Analyze inventory stock and low-stock items',
    'Schedule a meeting for Client Quarterly Review tomorrow',
    'Set up a project for Q4 Growth Launch',
    'Create a CRM lead for Savannah Retail KES 45000',
    'Draft an invoice for Nairobi Traders KES 25000',
  ],
  personal: [
    'Analyze my personal finances and subscriptions',
    'Search the web for personal emergency fund best practices',
    'Schedule a meeting for Personal Budget Check-in tomorrow',
    'Record an expense of KES 4500 for groceries',
    'Check my linked Developer workspace API health',
  ],
  developer: [
    'Diagnose my sandbox API logs and webhook health',
    'Search the web for webhook idempotency best practices',
    'Create a sandbox developer app called Checkout Sync Service',
    'Inspect my linked Personal workspace summary',
  ],
};

const ROUTINE_PRESETS: Record<
  'business' | 'personal' | 'developer',
  { name: string; description: string; schedule_label: string; prompt: string; tool_name: string }[]
> = {
  business: [
    {
      name: 'Morning Business Briefing',
      description: 'Townie-style daily executive brief of inflows, overdue invoices, CRM, and projects.',
      schedule_label: 'Weekdays at 08:00 EAT',
      prompt: 'Analyze my business performance and highlight overdue invoices',
      tool_name: 'analyze_business',
    },
    {
      name: 'Weekly Cash-Flow Watch',
      description: '30-day cash-flow projection comparing receivables against upcoming bills.',
      schedule_label: 'Mondays at 09:00 EAT',
      prompt: 'Run a 30-day cash-flow forecast',
      tool_name: 'forecast_cashflow',
    },
    {
      name: 'Team Standup Reminder',
      description: 'Posts an actionable weekly check-in update to workspace Notifications.',
      schedule_label: 'Fridays at 15:00 EAT',
      prompt: 'Send a team reply summarizing weekly operations follow-ups',
      tool_name: 'send_workspace_reply',
    },
  ],
  personal: [
    {
      name: 'Personal Cash-Flow Check-In',
      description: 'Summarizes personal income, expenses, and recurring obligations.',
      schedule_label: 'Sundays at 18:00 EAT',
      prompt: 'Analyze my personal finances and subscriptions',
      tool_name: 'analyze_personal_finances',
    },
    {
      name: 'Linked Developer Health Watch',
      description: 'Monitors your linked Developer sandbox apps & webhooks from your Personal workspace.',
      schedule_label: 'Daily at 09:00 EAT',
      prompt: 'Check my linked Developer workspace API health',
      tool_name: 'inspect_linked_developer_workspace',
    },
  ],
  developer: [
    {
      name: 'Sandbox API & Webhook Audit',
      description: 'Checks 4xx/5xx API requests and failed webhook deliveries daily.',
      schedule_label: 'Daily at 08:30 EAT',
      prompt: 'Diagnose my sandbox API logs and webhook health',
      tool_name: 'inspect_developer_diagnostics',
    },
  ],
};

export function AgentWorkspace({
  api,
  currency,
  workspaceId,
  workspaceKind = 'business',
  initialTab = 'command',
  onOpenDestination,
}: {
  api: API;
  currency: string;
  workspaceId?: string;
  workspaceKind?: 'business' | 'personal' | 'developer';
  initialTab?: StudioTab;
  onOpenDestination?: (dest: AgentDestination) => void;
}) {
  const [subTab, setSubTab] = useState<StudioTab>(initialTab);
  const [overview, setOverview] = useState<any>(null);
  const [prompt, setPrompt] = useState('');
  const [pendingPrompt, setPendingPrompt] = useState('');
  const [editingApprovalId, setEditingApprovalId] = useState<string | null>(null);
  const [editedParams, setEditedParams] = useState<Record<string, any>>({});
  const [activeConvId, setActiveConvId] = useState<string>(() => 'conv_' + crypto.randomUUID());
  const [driveLive, setDriveLive] = useState(true);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Routine creation form state
  const [routineName, setRoutineName] = useState('');
  const [routineSchedule, setRoutineSchedule] = useState('Weekdays at 08:00 EAT');
  const [routinePrompt, setRoutinePrompt] = useState('');
  const [routineTool, setRoutineTool] = useState('');
  const [routineMode, setRoutineMode] = useState<'approval_required' | 'autonomous'>('approval_required');

  // Billing spend cap form state
  const [capInput, setCapInput] = useState('');
  // Memory form state
  const [memoryCategory, setMemoryCategory] = useState<'preference' | 'business_context' | 'workflow_rule' | 'tone' | 'user_profile'>('business_context');
  const [memoryScope, setMemoryScope] = useState<'workspace_memory' | 'user_profile'>('workspace_memory');
  const [memoryText, setMemoryText] = useState('');
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryText, setEditingMemoryText] = useState('');
  const [sessionQuery, setSessionQuery] = useState('');
  const [sessionHits, setSessionHits] = useState<any[]>([]);
  // Multimodal voice/image composer state
  const [usedVoice, setUsedVoice] = useState(false);
  const studioFileInputRef = useRef<HTMLInputElement | null>(null);
  // Agent username/identity form state
  const [agentHandleDraft, setAgentHandleDraft] = useState('');
  const [agentNameDraft, setAgentNameDraft] = useState('');
  // Hermes-Portal LLM Provider / BYOK settings state
  const [providerId, setProviderId] = useState('africore_portal');
  const [providerModel, setProviderModel] = useState('gpt-4.1-mini');
  const [providerBaseUrl, setProviderBaseUrl] = useState('');
  const [providerApiKey, setProviderApiKey] = useState('');
  const [providerMaxTurns, setProviderMaxTurns] = useState(5);
  const [providerFallback, setProviderFallback] = useState(true);
  const [testingProvider, setTestingProvider] = useState(false);
  const [providerTestResult, setProviderTestResult] = useState<any>(null);

  const alive = useRef(true);
  const initializedConv = useRef(false);

  const multimodal = useMultimodalInput(
    api,
    useCallback((transcript: string) => {
      setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
      setUsedVoice(true);
    }, []),
    useCallback((msg: string) => setError(msg), []),
  );

  async function loadOverview() {
    setError('');
    try {
      const data = await api('/agent/overview');
      if (!alive.current) return;
      setOverview(data);
      if (!initializedConv.current) {
        initializedConv.current = true;
        const latestConv =
          data.conversations?.[0]?.id ||
          (data.runs?.[0] ? String(data.runs[0].conversation_id || `conv_${data.runs[0].id}`) : '');
        if (latestConv) setActiveConvId(latestConv);
      }
      if (data.runs?.length && !selectedRunId) {
        setSelectedRunId(data.runs[0].id);
      }
      if (!routineTool && data.tools?.length) {
        setRoutineTool(data.tools[0].id);
      }
      if (data.policy?.agent_handle) {
        setAgentHandleDraft(data.policy.agent_handle);
      }
      if (data.policy?.agent_display_name) {
        setAgentNameDraft(data.policy.agent_display_name);
      }
      if (data.provider) {
        setProviderId(data.provider.provider || 'africore_portal');
        setProviderModel(data.provider.model || 'gpt-4.1-mini');
        setProviderBaseUrl(data.provider.base_url || '');
        setProviderMaxTurns(Number(data.provider.max_turns || 5));
        setProviderFallback(data.provider.fallback_to_deterministic !== false);
      }
      if (data.billing?.monthly_spend_cap_minor !== undefined) {
        setCapInput(
          data.billing.monthly_spend_cap_minor === null
            ? ''
            : String(Math.round(data.billing.monthly_spend_cap_minor / 100)),
        );
      }
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    }
  }

  async function saveProvider(clearKey = false) {
    setBusy(true);
    setError('');
    setNotice('');
    setProviderTestResult(null);
    try {
      const payload: Record<string, unknown> = {
        provider: providerId,
        model: providerModel.trim() || undefined,
        max_turns: providerMaxTurns,
        fallback_to_deterministic: providerFallback,
      };
      if (providerId === 'local_openai') {
        payload.base_url = providerBaseUrl.trim();
      }
      if (clearKey) {
        payload.clear_api_key = true;
      } else if (providerApiKey.trim()) {
        payload.api_key = providerApiKey.trim();
      }
      await api('/agent/provider', 'PUT', payload);
      setProviderApiKey('');
      setNotice(
        clearKey
          ? 'Saved API key cleared.'
          : 'Saved Model & API Key settings. Keys are encrypted at rest.',
      );
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runProviderSmokeTest() {
    setTestingProvider(true);
    setError('');
    setProviderTestResult(null);
    try {
      const res = await api('/agent/provider/test', 'POST', {});
      setProviderTestResult(res);
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setTestingProvider(false);
    }
  }

  async function purchaseTopUpPack(packId: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/agent/billing/topup', 'POST', { pack_id: packId });
      setNotice('Agent credit top-up pack added to your workspace pool.');
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    alive.current = true;
    initializedConv.current = false;
    setActiveConvId('conv_' + crypto.randomUUID());
    void loadOverview();
    return () => {
      alive.current = false;
    };
  }, [workspaceId, workspaceKind]);

  async function runInstruction(text?: string, toolHint?: string) {
    const clean = (text ?? prompt).trim();
    const hasImages = multimodal.attachments.length > 0;
    const effectivePrompt =
      clean || (hasImages ? 'Analyze this attached image and suggest the best workspace action' : '');
    if (effectivePrompt.length < 2 || busy) return;
    setBusy(true);
    setPendingPrompt(effectivePrompt);
    setPrompt('');
    setError('');
    setNotice('');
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
          ...(toolHint ? { tool_hint: toolHint } : {}),
          computer_use: driveLive,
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
      setEditedParams({});
      setEditingApprovalId(null);
      setSelectedRunId(run.id);
      setNotice(
        run.status === 'awaiting_approval'
          ? 'Action staged in Computer Use Sandbox — edit fields or approve to execute live.'
          : 'Autonomous run completed.',
      );
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setPendingPrompt('');
    }
  }

  async function decideApproval(
    approvalId: string,
    decision: 'approve' | 'reject',
    overrideEdits?: Record<string, any>,
  ) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const editsToSend = overrideEdits || editedParams;
      const hasEdits = Object.keys(editsToSend).length > 0;
      const res = await api(`/agent/approvals/${approvalId}/decide`, 'POST', {
        decision,
        note: '',
        ...(decision === 'approve' && hasEdits ? { edited_params: editsToSend } : {}),
      });
      setEditedParams({});
      setEditingApprovalId(null);
      if (res?.run?.id) setSelectedRunId(res.run.id);
      setNotice(
        decision === 'approve'
          ? 'Approved and executed live in your workspace.'
          : 'Action rejected. No workspace record was changed.',
      );
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function updatePermissions(patch: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/agent/permissions', 'PUT', patch);
      setNotice('Agent permissions saved.');
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveRoutine(payload?: {
    name: string;
    description: string;
    schedule_label: string;
    prompt: string;
    tool_name: string;
    execution_mode: 'approval_required' | 'autonomous';
  }) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/agent/routines', 'POST', {
        name: payload?.name || routineName,
        description: payload?.description || 'Scheduled autonomous routine',
        trigger_type: 'schedule',
        schedule_label: payload?.schedule_label || routineSchedule,
        prompt: payload?.prompt || routinePrompt,
        tool_name: payload?.tool_name || routineTool,
        execution_mode: payload?.execution_mode || routineMode,
        enabled: true,
      });
      if (!payload) {
        setRoutineName('');
        setRoutinePrompt('');
      }
      setNotice('Autonomous routine saved.');
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runRoutineNow(id: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api(
        `/agent/routines/${id}/run`,
        'POST',
        {},
        { 'Idempotency-Key': crypto.randomUUID() },
      );
      if (res?.run?.id) setSelectedRunId(res.run.id);
      setSubTab('command');
      setNotice('Routine triggered live.');
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function updateBilling(patch: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/agent/billing', 'PUT', patch);
      setNotice('Separate Agent Billing updated.');
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const resolvedKind: 'business' | 'personal' | 'developer' =
    overview?.workspace_kind || workspaceKind;
  const billing = overview?.billing;
  const boundary = overview?.boundary;
  const policy = overview?.policy;
  const runs: any[] = overview?.runs || [];
  const pendingApprovals: any[] = (overview?.approvals || []).filter(
    (item: any) => item.status === 'pending',
  );
  const activeConvRunsList = runs.filter(
    (r: any) => String(r.conversation_id || `conv_${r.id}`) === activeConvId,
  );
  const selectedRun =
    activeConvRunsList.find((r) => r.id === selectedRunId) || activeConvRunsList[0] || null;
  const quickPrompts = QUICK_PROMPTS[resolvedKind] || QUICK_PROMPTS.business;
  const routinePresets = ROUTINE_PRESETS[resolvedKind] || ROUTINE_PRESETS.business;

  return (
    <section className="agent-studio o-app-sheet" aria-label="AfriCore Autonomous Agent Studio">
      <header className="agent-studio-header">
        <div className="agent-studio-title">
          <h2>AfriCore Agent</h2>
          <p>
            Executes workspace operations—scheduling meetings, setting up projects, managing CRM
            leads, preparing draft invoices, and running recurring routines with owner guardrails.
          </p>
        </div>
        <div className="agent-header-badges">
          <span className={`agent-shield-badge agent-shield-${resolvedKind}`}>
            <Icon name="shield" width={15} height={15} />
            {boundary?.isolation_label ||
              (resolvedKind === 'business'
                ? 'Business Sandboxed'
                : 'Personal + Dev Scope · Business Blocked')}
          </span>
          {overview?.provider && (
            <button
              type="button"
              className="agent-credits-pill"
              onClick={() => setSubTab('provider')}
              title="Configure LLM Provider or API Key (BYOK / Local)"
            >
              <Icon name="settings" width={14} height={14} />
              {overview.provider.billing_mode === 'byok_zero_credits'
                ? `${overview.provider.provider} · ${overview.provider.model} (BYOK · 0 cr)`
                : `Portal · ${overview.provider.model}`}
            </button>
          )}
          {billing && (
            <button
              type="button"
              className="agent-credits-pill"
              onClick={() => setSubTab('billing')}
              title="Open separate Agent Billing & Top-Ups"
            >
              <Icon name="bolt" width={14} height={14} />
              {billing.credits_remaining} / {billing.total_credits_pool} Agent Credits
            </button>
          )}
        </div>
      </header>

      <nav className="agent-subnav" role="tablist" aria-label="Agent workspace sections">
        {(
          [
            ['command', 'Command & Computer Use', pendingApprovals.length],
            ['routines', 'Routines', overview?.routines?.length || 0],
            ['permissions', 'Permissions & Sandbox', 0],
            ['provider', 'Model & API Keys', 0],
            ['billing', 'Credits & Top-Ups', 0],
            ['memory', 'Workspace Memory', overview?.memory?.length || 0],
          ] as [StudioTab, string, number][]
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={subTab === id}
            onClick={() => setSubTab(id)}
          >
            {label}
            {count > 0 && <span className="agent-count-pill">{count}</span>}
          </button>
        ))}
      </nav>

      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="alert one-time" role="status">
          {notice}
        </div>
      )}

      {!overview && !error && (
        <div className="skeleton" role="status">
          Initializing autonomous agent workspace…
        </div>
      )}

      {overview && subTab === 'command' && (
        <div className="agent-grid-2">
          <div className="agent-card">
            <h3>Instruct AfriCore Agent</h3>
            <p className="agent-card-muted">
              Tell the agent what to execute. Write operations follow your owner permission matrix
              (ask approval vs. autonomous).
            </p>
            <div className="agent-quick-chips">
              {quickPrompts.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="agent-quick-chip"
                  disabled={busy}
                  onClick={() => void runInstruction(item)}
                >
                  {item}
                </button>
              ))}
            </div>
            <form
              className="agent-composer"
              onSubmit={(e) => {
                e.preventDefault();
                void runInstruction();
              }}
            >
              <input
                ref={studioFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  if (e.target.files) void multimodal.addImageFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              {multimodal.attachments.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                  {multimodal.attachments.map((att, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 8px',
                        border: '1px solid #d1d5db',
                        borderRadius: 10,
                        background: '#f9fafb',
                        fontSize: 12,
                      }}
                    >
                      <img
                        src={att.data_url}
                        alt={att.filename}
                        style={{ width: 24, height: 24, objectFit: 'cover', borderRadius: 6 }}
                      />
                      <span>{att.filename}</span>
                      <button
                        type="button"
                        className="quiet-button"
                        style={{ padding: '0 4px', minHeight: 20 }}
                        onClick={() => multimodal.removeAttachment(idx)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {(multimodal.recording || multimodal.transcribing || multimodal.voiceNote) && (
                <p style={{ margin: '0 0 6px', fontSize: 12, color: multimodal.recording ? '#b91c1c' : '#0f766e' }}>
                  {multimodal.recording
                    ? `Recording voice (${multimodal.recordSeconds}s)${multimodal.liveSpeech ? `: "${multimodal.liveSpeech}"` : '…'}`
                    : multimodal.transcribing
                      ? 'Transcribing voice clip…'
                      : multimodal.voiceNote}
                </p>
              )}
              <label className="field">
                <span>Instruction, voice note, or image analysis task (Privacy Shield Active)</span>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onPaste={(e) => {
                    const files = Array.from(e.clipboardData?.files || []).filter((f) =>
                      f.type.startsWith('image/'),
                    );
                    if (files.length) void multimodal.addImageFiles(files);
                  }}
                  placeholder="e.g. Fetch my Q4 Plan document, search the web for SME tax deadlines, analyze Inventory, or attach a receipt image…"
                  disabled={busy}
                  minLength={2}
                  maxLength={2500}
                />
              </label>
              <div className="agent-composer-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={multimodal.recording ? 'danger-button' : 'secondary-button'}
                    disabled={busy || multimodal.transcribing}
                    onClick={() =>
                      multimodal.recording
                        ? multimodal.stopVoiceRecording()
                        : void multimodal.startVoiceRecording()
                    }
                  >
                    {multimodal.recording ? `Stop recording (${multimodal.recordSeconds}s)` : 'Record voice'}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => studioFileInputRef.current?.click()}
                  >
                    Attach image
                  </button>
                  <label className="agent-toggle-label">
                    <input
                      type="checkbox"
                      checked={driveLive}
                      onChange={(e) => setDriveLive(e.target.checked)}
                    />
                    Live Computer Use
                  </label>
                </div>
                <button
                  className="button"
                  disabled={busy || (prompt.trim().length < 2 && multimodal.attachments.length === 0)}
                >
                  {busy ? 'Agent working…' : 'Run autonomously'}
                </button>
              </div>
            </form>

            {pendingApprovals.length > 0 && (
              <div style={{ display: 'grid', gap: 10 }}>
                <h3>Pending Approvals ({pendingApprovals.length})</h3>
                {pendingApprovals.map((item: any) => {
                  const fields: any[] = item.payload?.sandbox_clone?.editable_fields || [];
                  const isEditing = editingApprovalId === item.id;
                  return (
                    <article key={item.id} className="agent-approval-card">
                      <div className="agent-run-top">
                        <strong>{item.action_summary}</strong>
                        <span className="agent-status-chip agent-status-pending">
                          Approval required
                        </span>
                      </div>
                      <p className="agent-card-muted">
                        Tool: <code>{item.tool_name}</code> · Target workspace:{' '}
                        <code>{item.target_workspace_id.slice(0, 8)}</code>
                      </p>
                      {isEditing && fields.length > 0 && (
                        <div className="agent-clone-editor-grid" style={{ marginBottom: 10 }}>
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
                                      setEditedParams((prev) => ({
                                        ...prev,
                                        [field.key]: e.target.value,
                                      }))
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
                        {fields.length > 0 && (
                          <button
                            type="button"
                            className="secondary-button"
                            disabled={busy}
                            onClick={() => {
                              if (isEditing) {
                                setEditingApprovalId(null);
                              } else {
                                setEditedParams({});
                                setEditingApprovalId(item.id);
                                if (item.run_id) setSelectedRunId(item.run_id);
                              }
                            }}
                          >
                            {isEditing ? 'Close Edit' : 'Edit'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="button"
                          disabled={busy}
                          onClick={() => void decideApproval(item.id, 'approve')}
                        >
                          {isEditing ? 'Save & Approve Live' : 'Approve & Execute Live'}
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={busy}
                          onClick={() => void decideApproval(item.id, 'reject')}
                        >
                          Reject
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <div style={{ display: 'grid', gap: 10 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0 }}>Agent Conversation</h3>
                  <select
                    aria-label="Select agent conversation"
                    value={activeConvId}
                    onChange={(e) => setActiveConvId(e.target.value)}
                    style={{
                      minHeight: 32,
                      padding: '4px 10px',
                      borderRadius: 7,
                      border: '1px solid #d1d5db',
                      background: '#ffffff',
                      fontSize: 12.5,
                      maxWidth: 280,
                    }}
                  >
                    {!(overview?.conversations || []).some((c: any) => c.id === activeConvId) && (
                      <option value={activeConvId}>New conversation</option>
                    )}
                    {(overview?.conversations || []).map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.title} ({c.message_count})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setActiveConvId('conv_' + crypto.randomUUID());
                    setPrompt('');
                    setNotice('Started a new agent conversation.');
                  }}
                >
                  + New conversation
                </button>
              </div>
              {(() => {
                const activeConvRuns = runs
                  .filter((r: any) => String(r.conversation_id || `conv_${r.id}`) === activeConvId)
                  .sort((a: any, b: any) =>
                    String(a.created_at || '').localeCompare(String(b.created_at || '')),
                  );
                if (!activeConvRuns.length && !(busy && pendingPrompt)) {
                  return (
                    <p className="agent-card-muted">
                      New conversation started. Tap a quick action above or type any instruction.
                    </p>
                  );
                }
                return (
                  <>
                    {activeConvRuns.map((run: any) => (
                      <article key={run.id} className="agent-run-card">
                        <div className="agent-run-top">
                          <span>
                            <code>{run.tool_name}</code> · {run.credits_used} cr ·{' '}
                            {new Date(run.created_at).toLocaleTimeString()}
                          </span>
                          <span className={`agent-status-chip agent-status-${run.status}`}>
                            {run.status.replaceAll('_', ' ')}
                          </span>
                        </div>
                        <p className="agent-run-prompt">{run.prompt}</p>
                        <div className="agent-run-summary">
                          <AgentMarkdown text={run.summary || ''} />
                        </div>
                        {Array.isArray(run.result?.data?.recommended_actions) &&
                          run.result.data.recommended_actions.length > 0 && (
                            <div className="agent-followup-chips" style={{ marginTop: 6 }}>
                              {run.result.data.recommended_actions.map((act: any, idx: number) => (
                                <button
                                  key={idx}
                                  type="button"
                                  className="agent-followup-btn"
                                  disabled={busy}
                                  onClick={() => void runInstruction(act.action_prompt)}
                                >
                                  <Icon name="bolt" width={12} height={12} />
                                  <span>{act.title}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        <div className="agent-approval-actions">
                          <button
                            type="button"
                            className="quiet-button"
                            onClick={() => setSelectedRunId(run.id)}
                          >
                            Watch Computer Use ({run.steps?.length || 0} steps)
                          </button>
                          {run.result?.destination && onOpenDestination && (
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => onOpenDestination(run.result.destination)}
                            >
                              Open {run.result.destination.tab}{' '}
                              <Icon name="right" width={14} height={14} />
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                    {busy && pendingPrompt && (
                      <article className="agent-working-card" aria-live="polite">
                        <p className="agent-run-prompt" style={{ margin: 0 }}>
                          {pendingPrompt}
                        </p>
                        <div className="agent-working-row">
                          <span className="agent-working-dots" aria-hidden="true">
                            <span />
                            <span />
                            <span />
                          </span>
                          <span>Agent is working — operating Computer Use on the right…</span>
                        </div>
                        <div className="agent-working-shimmer" aria-hidden="true" />
                      </article>
                    )}
                  </>
                );
              })()}
            </div>
          </div>

          <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
            {(() => {
              if (busy && pendingPrompt) {
                const workingBp: SandboxCloneBlueprint = {
                  clone_kind: 'intelligence',
                  page_title: 'AfriCore Virtual Screen',
                  section_label: 'Operating workspace tools…',
                  primary_cta: 'Open in Workspace',
                  tool_id: 'working',
                  target_tab: 'Workspace',
                  currency,
                  staged_params: { prompt: pendingPrompt },
                  editable_fields: [],
                };
                return (
                  <SandboxCloneStage
                    embedded
                    isWorking
                    workingPrompt={pendingPrompt}
                    blueprint={workingBp}
                    steps={[]}
                    status="running"
                    editedParams={{}}
                    onChangeParam={() => {}}
                    onPlaybackDone={() => {}}
                    onDismiss={() => {}}
                    widthPx={520}
                    onWidthChange={() => {}}
                  />
                );
              }
              if (selectedRun) {
                const linkedApproval = pendingApprovals.find(
                  (ap: any) => ap.run_id === selectedRun.id || ap.id === selectedRun.result?.approval_id,
                );
                const bp: SandboxCloneBlueprint =
                  selectedRun.result?.sandbox_clone ||
                  linkedApproval?.payload?.sandbox_clone || {
                    clone_kind:
                      selectedRun.tool_name === 'web_research' ||
                      selectedRun.tool_name === 'read_public_url'
                        ? 'research'
                        : 'intelligence',
                    page_title: `AfriCore ${selectedRun.result?.destination?.tab || 'Intelligence'}`,
                    section_label: selectedRun.tool_name || 'Workspace Inspection',
                    primary_cta: 'Open in Workspace',
                    tool_id: selectedRun.tool_name || 'analyze_business',
                    target_tab: selectedRun.result?.destination?.tab || 'Overview',
                    target_app: selectedRun.result?.destination?.app,
                    currency,
                    staged_params: {
                      prompt: selectedRun.prompt || '',
                      summary: selectedRun.summary || '',
                    },
                    editable_fields: [],
                  };
                return (
                  <SandboxCloneStage
                    embedded
                    blueprint={bp}
                    steps={selectedRun.steps || []}
                    status={selectedRun.status}
                    editedParams={editedParams}
                    onChangeParam={(key, val) =>
                      setEditedParams((prev) => ({ ...prev, [key]: val }))
                    }
                    onPlaybackDone={() => {}}
                    onDismiss={() => setSelectedRunId('')}
                    widthPx={520}
                    onWidthChange={() => {}}
                    approvalId={linkedApproval?.id || null}
                    busy={busy}
                    runSummary={selectedRun.summary || ''}
                    error={error}
                    onApprove={
                      linkedApproval
                        ? () => void decideApproval(linkedApproval.id, 'approve')
                        : undefined
                    }
                    onReject={
                      linkedApproval
                        ? () => void decideApproval(linkedApproval.id, 'reject')
                        : undefined
                    }
                    onOpenDestination={
                      selectedRun.result?.destination && onOpenDestination
                        ? () => onOpenDestination(selectedRun.result.destination)
                        : undefined
                    }
                  />
                );
              }
              return (
                <section className="agent-card">
                  <h3>Live Computer Use Stage</h3>
                  <p className="agent-card-muted">
                    Send any instruction on the left to watch the Agent operate AfriCore live in
                    this split-screen virtual workspace — with cursor tracking, live field entry,
                    and one-click Edit / Approve controls.
                  </p>
                </section>
              );
            })()}

            <section className="agent-card">
              <h3>Workspace Isolation Guarantee</h3>
              <p className="agent-card-muted">{boundary?.sandbox_policy}</p>
              <div className="agent-boundary-box">
                <h4>Authorized Targets</h4>
                <ul>
                  {(boundary?.linked_workspaces || []).map((w: any) => (
                    <li key={w.id}>
                      <strong>{w.name}</strong> ({w.kind}) —{' '}
                      {w.relation === 'current' ? 'Active workspace' : 'Personal ↔ Dev bridge'}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="agent-boundary-box">
                <h4>Hard-Blocked by Server</h4>
                <ul>
                  {(boundary?.blocked_kinds || []).map((blocked: string) => (
                    <li key={blocked}>{blocked.replaceAll('_', ' ')} workspaces (HTTP 403)</li>
                  ))}
                </ul>
              </div>
            </section>
          </div>
        </div>
      )}

      {overview && subTab === 'routines' && (
        <div className="agent-grid-2">
          <section className="agent-card">
            <h3>Active Routines ({overview.routines?.length || 0})</h3>
            <p className="agent-card-muted">
              Inspired by Townie routines: repeatable schedules and briefings your agent prepares
              automatically within your workspace boundaries.
            </p>
            {!overview.routines?.length && (
              <p className="agent-card-muted">
                No routines yet. Install a recommended template or create your own.
              </p>
            )}
            {(overview.routines || []).map((r: any) => (
              <article key={r.id} className="agent-run-card">
                <div className="agent-run-top">
                  <strong>{r.name}</strong>
                  <span className="agent-status-chip">
                    {r.enabled ? 'Active' : 'Paused'} · {r.execution_mode.replaceAll('_', ' ')}
                  </span>
                </div>
                <p className="agent-card-muted">
                  {r.schedule_label} · Tool: <code>{r.tool_name}</code>
                </p>
                <p className="agent-run-summary">{r.prompt}</p>
                {r.last_run_at && (
                  <p className="agent-card-muted">
                    Last run: {new Date(r.last_run_at).toLocaleString()} ({r.last_status})
                  </p>
                )}
                <div className="agent-approval-actions">
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => void runRoutineNow(r.id)}
                  >
                    Run now
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={async () => {
                      await api(`/agent/routines/${r.id}`, 'PATCH', { enabled: !r.enabled });
                      await loadOverview();
                    }}
                  >
                    {r.enabled ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    className="quiet-button"
                    disabled={busy}
                    onClick={async () => {
                      await api(`/agent/routines/${r.id}`, 'DELETE', {});
                      await loadOverview();
                    }}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </section>

          <div style={{ display: 'grid', gap: 14 }}>
            <section className="agent-card">
              <h3>Recommended Templates</h3>
              {routinePresets.map((preset) => (
                <div key={preset.name} className="agent-run-card">
                  <strong>{preset.name}</strong>
                  <p className="agent-card-muted">{preset.description}</p>
                  <p className="agent-card-muted">{preset.schedule_label}</p>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={() =>
                      void saveRoutine({
                        ...preset,
                        execution_mode: 'autonomous',
                      })
                    }
                  >
                    Add routine
                  </button>
                </div>
              ))}
            </section>

            <form
              className="agent-card"
              onSubmit={(e) => {
                e.preventDefault();
                void saveRoutine();
              }}
            >
              <h3>Create Custom Routine</h3>
              <label className="field">
                <span>Routine name</span>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={routineName}
                  onChange={(e) => setRoutineName(e.target.value)}
                  placeholder="e.g. Friday Receivables Check"
                />
              </label>
              <label className="field">
                <span>Schedule</span>
                <input
                  required
                  value={routineSchedule}
                  onChange={(e) => setRoutineSchedule(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Capability</span>
                <select value={routineTool} onChange={(e) => setRoutineTool(e.target.value)}>
                  {(overview.tools || []).map((t: any) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Execution guardrail</span>
                <select
                  value={routineMode}
                  onChange={(e) => setRoutineMode(e.target.value as any)}
                >
                  <option value="approval_required">Ask approval before executing</option>
                  <option value="autonomous">Run autonomously</option>
                </select>
              </label>
              <label className="field">
                <span>Instruction</span>
                <textarea
                  required
                  minLength={3}
                  value={routinePrompt}
                  onChange={(e) => setRoutinePrompt(e.target.value)}
                  placeholder="Describe what the agent should do each run…"
                />
              </label>
              <button className="button" disabled={busy || routineName.trim().length < 2}>
                Save routine
              </button>
            </form>
          </div>
        </div>
      )}

      {overview && subTab === 'permissions' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <section className="agent-card">
            <h3>Agent Identity &amp; Work Discussions @Username</h3>
            <p className="agent-card-muted">
              Set the handle employees use to mention this agent inside Work Discussions (for
              example <code>@{policy?.agent_handle || 'continua-agent'}</code>).
            </p>
            <form
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: 12,
                alignItems: 'end',
              }}
              onSubmit={(e) => {
                e.preventDefault();
                void updatePermissions({
                  agent_handle: agentHandleDraft.replace(/^@+/, '').trim().toLowerCase(),
                  agent_display_name: agentNameDraft.trim(),
                });
              }}
            >
              <label className="field">
                <span>Agent @username (must end with &quot;agent&quot;)</span>
                <input
                  disabled={!overview.can_manage_policy || busy}
                  value={agentHandleDraft}
                  onChange={(e) => setAgentHandleDraft(e.target.value)}
                  placeholder="continua-agent"
                  required
                />
              </label>
              <label className="field">
                <span>Agent display name</span>
                <input
                  disabled={!overview.can_manage_policy || busy}
                  value={agentNameDraft}
                  onChange={(e) => setAgentNameDraft(e.target.value)}
                  placeholder="Continua Agent"
                  required
                />
              </label>
              {overview.can_manage_policy && (
                <button className="button" disabled={busy || agentHandleDraft.trim().length < 2}>
                  Save @{agentHandleDraft.replace(/^@+/, '') || 'agent'}
                </button>
              )}
            </form>
          </section>

          <section className="agent-card">
            <h3>Workspace Sandboxing & Autonomy Policy</h3>
            <p className="agent-card-muted">{boundary?.sandbox_policy}</p>
            <div className="agent-boundary-grid">
              <div className="agent-boundary-box">
                <h4>Global Autonomy Mode</h4>
                <select
                  disabled={!overview.can_manage_policy || busy}
                  value={policy?.autonomy_mode || 'supervised'}
                  onChange={(e) => void updatePermissions({ autonomy_mode: e.target.value })}
                >
                  <option value="read_only">Read-Only (Analysis only, writes blocked)</option>
                  <option value="supervised">
                    Supervised (Restraint-first — follow per-tool permissions)
                  </option>
                  <option value="autonomous">
                    Full Workspace Autonomy (Execute permitted tools without pausing)
                  </option>
                </select>
              </div>
              <div className="agent-boundary-box">
                <h4>Computer Use & Workspace Bridge</h4>
                <label className="agent-toggle-label">
                  <input
                    type="checkbox"
                    disabled={!overview.can_manage_policy || busy}
                    checked={!!policy?.computer_use_enabled}
                    onChange={(e) =>
                      void updatePermissions({ computer_use_enabled: e.target.checked })
                    }
                  />
                  Enable Live Computer Use visibility
                </label>
                {resolvedKind === 'business' ? (
                  <p className="agent-card-muted" style={{ marginTop: 8 }}>
                    Cross-workspace bridge is <strong>permanently disabled</strong> for Business
                    workspaces.
                  </p>
                ) : (
                  <label className="agent-toggle-label" style={{ marginTop: 8 }}>
                    <input
                      type="checkbox"
                      disabled={!overview.can_manage_policy || busy}
                      checked={!!policy?.cross_dev_bridge_enabled}
                      onChange={(e) =>
                        void updatePermissions({ cross_dev_bridge_enabled: e.target.checked })
                      }
                    />
                    Allow Personal ↔ Developer bridge (Business stays blocked)
                  </label>
                )}
              </div>
            </div>
            {resolvedKind === 'business' && (
              <div className="agent-boundary-box" style={{ marginTop: 12 }}>
                <h4>Default Roles Allowed to Use Floating Agent</h4>
                <p className="agent-card-muted" style={{ marginTop: 2 }}>
                  Other workspace members cannot spam the Floating Agent unless explicitly granted
                  access in Team settings. All members can always mention{' '}
                  <code>@{policy?.agent_handle || 'workspace-agent'}</code> in Work Discussions.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {allWorkspaceRoles.map((r) => {
                    const activeRoles: string[] = policy?.floating_agent_roles || [
                      'owner',
                      'admin',
                      'finance',
                      'accountant',
                      'hr',
                      'operations',
                    ];
                    const checked = r === 'owner' || activeRoles.includes(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        className={checked ? 'button' : 'secondary-button'}
                        style={{ padding: '4px 10px', fontSize: 12, minHeight: 28 }}
                        disabled={!overview.can_manage_policy || busy || r === 'owner'}
                        onClick={() => {
                          const next = checked
                            ? activeRoles.filter((x) => x !== r)
                            : [...new Set([...activeRoles, r])];
                          void updatePermissions({ floating_agent_roles: next });
                        }}
                      >
                        {checked ? `✓ ${r.replaceAll('_', ' ')}` : `+ ${r.replaceAll('_', ' ')}`}
                      </button>
                    );
                  })}
                </div>
                <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #e5e7eb' }}>
                  <h4 style={{ margin: '0 0 4px' }}>Per-Role Monthly Agent Credit Caps</h4>
                  <p className="agent-card-muted" style={{ marginTop: 0 }}>
                    Limit how many Agent credits each role can spend per month (blank = workspace pool).
                    Individual overrides can also be set per member in Team settings.
                  </p>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))',
                      gap: 8,
                      marginTop: 8,
                    }}
                  >
                    {allWorkspaceRoles
                      .filter((r) => r !== 'owner')
                      .map((r) => {
                        const currentCap = policy?.role_credit_limits?.[r] ?? null;
                        return (
                          <label
                            key={r}
                            className="field"
                            style={{ gap: 4, fontSize: 12 }}
                          >
                            <span style={{ textTransform: 'capitalize' }}>
                              {r.replaceAll('_', ' ')}
                            </span>
                            <select
                              aria-label={`Monthly credit cap for ${r}`}
                              disabled={!overview.can_manage_policy || busy}
                              value={currentCap === null ? '' : String(currentCap)}
                              onChange={(e) => {
                                const val = e.target.value === '' ? null : Number(e.target.value);
                                void updatePermissions({
                                  role_credit_limits: {
                                    ...(policy?.role_credit_limits || {}),
                                    [r]: val,
                                  },
                                });
                              }}
                            >
                              <option value="">Unlimited (pool)</option>
                              <option value="0">0 credits (blocked)</option>
                              <option value="15">15 credits / mo</option>
                              <option value="30">30 credits / mo</option>
                              <option value="50">50 credits / mo</option>
                              <option value="100">100 credits / mo</option>
                              <option value="250">250 credits / mo</option>
                            </select>
                          </label>
                        );
                      })}
                  </div>
                </div>
              </div>
            )}
          </section>

          <section className="agent-card">
            <h3>Owner Capability Permission Matrix</h3>
            <p className="agent-card-muted">
              {overview.can_manage_policy
                ? 'Choose which actions this agent can run autonomously, ask approval for, or never touch inside this workspace.'
                : 'Only a workspace owner or administrator can change agent permissions.'}
            </p>
            <div>
              {(overview.tools || []).map((tool: any) => (
                <div key={tool.id} className="agent-permission-row">
                  <div>
                    <strong>{tool.name}</strong>{' '}
                    <span className="agent-status-chip">
                      {tool.access_kind} · {tool.credit_cost} cr
                    </span>
                    <p className="agent-card-muted">{tool.description}</p>
                  </div>
                  <select
                    aria-label={`Permission for ${tool.name}`}
                    disabled={!overview.can_manage_policy || busy}
                    value={tool.permission}
                    onChange={(e) =>
                      void updatePermissions({
                        permissions: { [tool.id]: e.target.value },
                      })
                    }
                  >
                    <option value="disabled">Disabled</option>
                    <option value="approval_required">Ask Approval</option>
                    <option value="autonomous">Autonomous</option>
                  </select>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {overview && subTab === 'provider' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <section className="agent-card">
            <div className="agent-run-top">
              <div>
                <span className="eyebrow">HERMES PORTAL MODEL ROUTING · BYOK / LOCAL LLM / MANAGED CREDITS</span>
                <h3>Model &amp; API Key Configuration</h3>
              </div>
              <span className="agent-credits-pill">
                {overview.provider?.billing_mode === 'byok_zero_credits'
                  ? 'BYOK / Local · 0 Platform Credits'
                  : 'AfriCore Portal · Managed Credits'}
              </span>
            </div>
            <p className="agent-card-muted">
              Plug in your own API key (OpenAI, Anthropic Claude, Google Gemini, OpenRouter, DeepSeek)
              or point to a Local LLM (Ollama, LM Studio, vLLM) for <strong>0 AfriCore platform credits</strong>.
              Or leave it on <strong>AfriCore Portal</strong> to use your workspace credit subscription and top-ups with zero API key setup.
            </p>

            <div className="agent-plan-grid" style={{ marginTop: 12 }}>
              {(overview.provider?.providers || []).map((p: any) => {
                const selected = providerId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={selected ? 'agent-plan-card agent-plan-active' : 'agent-plan-card'}
                    style={{ textAlign: 'left', cursor: 'pointer' }}
                    onClick={() => {
                      setProviderId(p.id);
                      setProviderModel(p.default_model || '');
                      setProviderBaseUrl(p.default_base_url || '');
                      setProviderTestResult(null);
                    }}
                  >
                    <strong>{p.label}</strong>
                    <p className="agent-card-muted" style={{ margin: '4px 0 6px' }}>
                      {p.tagline}
                    </p>
                    <small style={{ color: p.billing_mode === 'byok_zero_credits' ? '#166534' : '#475569', fontWeight: 600 }}>
                      {p.billing_mode === 'byok_zero_credits'
                        ? '0 platform credits / run'
                        : 'Uses Agent Credit Pool'}
                    </small>
                  </button>
                );
              })}
            </div>

            {(() => {
              const activeDef =
                (overview.provider?.providers || []).find((p: any) => p.id === providerId) || null;
              return (
                <form
                  style={{ display: 'grid', gap: 12, marginTop: 16 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveProvider(false);
                  }}
                >
                  <div className="agent-boundary-grid">
                    <label className="agent-boundary-box" style={{ display: 'grid', gap: 6 }}>
                      <strong>Model ID</strong>
                      <input
                        type="text"
                        value={providerModel}
                        disabled={!overview.can_manage_policy || busy}
                        onChange={(e) => setProviderModel(e.target.value)}
                        placeholder={activeDef?.default_model || 'gpt-4.1-mini'}
                      />
                      {activeDef?.suggested_models?.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {activeDef.suggested_models.map((m: string) => (
                            <button
                              key={m}
                              type="button"
                              className="agent-quick-chip"
                              disabled={!overview.can_manage_policy || busy}
                              onClick={() => setProviderModel(m)}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      )}
                    </label>

                    <div className="agent-boundary-box" style={{ display: 'grid', gap: 8 }}>
                      {activeDef?.supports_custom_base_url && (
                        <label style={{ display: 'grid', gap: 4 }}>
                          <strong>Local / OpenAI-Compatible Base URL</strong>
                          <input
                            type="url"
                            value={providerBaseUrl}
                            disabled={!overview.can_manage_policy || busy}
                            onChange={(e) => setProviderBaseUrl(e.target.value)}
                            placeholder="http://127.0.0.1:11434/v1"
                          />
                        </label>
                      )}
                      {providerId !== 'africore_portal' && (
                        <label style={{ display: 'grid', gap: 4 }}>
                          <strong>
                            {activeDef?.requires_api_key ? 'API Key (Encrypted at Rest)' : 'Optional API Key'}
                          </strong>
                          <input
                            type="password"
                            autoComplete="new-password"
                            value={providerApiKey}
                            disabled={!overview.can_manage_policy || busy}
                            onChange={(e) => setProviderApiKey(e.target.value)}
                            placeholder={
                              overview.provider?.has_api_key && overview.provider?.provider === providerId
                                ? `Saved (${overview.provider.api_key_hint}) — leave blank to keep`
                                : 'Paste provider API key…'
                            }
                          />
                          <small className="agent-card-muted">
                            {activeDef?.docs_hint || 'Keys are encrypted with workspace-bound AES-256-GCM and never returned in plaintext.'}
                          </small>
                        </label>
                      )}
                      <label style={{ display: 'grid', gap: 4 }}>
                        <strong>Max Tool Steps per Request (1–8)</strong>
                        <select
                          value={providerMaxTurns}
                          disabled={!overview.can_manage_policy || busy}
                          onChange={(e) => setProviderMaxTurns(Number(e.target.value))}
                        >
                          {[2, 3, 4, 5, 6, 8].map((n) => (
                            <option key={n} value={n}>
                              Up to {n} chained tool steps
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="agent-toggle-label">
                        <input
                          type="checkbox"
                          checked={providerFallback}
                          disabled={!overview.can_manage_policy || busy}
                          onChange={(e) => setProviderFallback(e.target.checked)}
                        />
                        Fall back to built-in workspace engine if external LLM is unreachable
                      </label>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                    <button
                      type="submit"
                      className="button"
                      disabled={!overview.can_manage_policy || busy}
                    >
                      Save Model &amp; Key Settings
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={!overview.can_manage_policy || testingProvider || busy}
                      onClick={() => void runProviderSmokeTest()}
                    >
                      {testingProvider ? 'Testing connection…' : 'Test Connection'}
                    </button>
                    {overview.provider?.has_api_key && overview.can_manage_policy && (
                      <button
                        type="button"
                        className="quiet-button"
                        disabled={busy}
                        onClick={() => void saveProvider(true)}
                      >
                        Clear Saved API Key
                      </button>
                    )}
                  </div>

                  {providerTestResult && (
                    <div
                      className={providerTestResult.ok ? 'alert one-time' : 'alert error'}
                      role="status"
                    >
                      <strong>
                        {providerTestResult.ok ? 'Connection OK' : 'Connection Diagnostic'} ({providerTestResult.latency_ms}ms):
                      </strong>{' '}
                      {providerTestResult.diagnostic}
                    </div>
                  )}
                </form>
              );
            })()}
          </section>
        </div>
      )}

      {overview && subTab === 'billing' && billing && (
        <div style={{ display: 'grid', gap: 16 }}>
          <section className="agent-card">
            <div className="agent-run-top">
              <div>
                <span className="eyebrow">SEPARATE BILLING STREAM · EXCLUDED FROM ALL-APPS CAP</span>
                <h3>Agent Credit Wallet ({billing.period})</h3>
              </div>
              <span className="agent-credits-pill">
                Estimated: {formatAgentMoney(billing.total_estimated_minor, billing.currency)} · Due:
                KSh 0.00 (Evaluation)
              </span>
            </div>
            <p className="agent-card-muted">
              {billing.policy_note}{' '}
              <strong>Have your own API key or Local LLM?</strong>{' '}
              <button
                type="button"
                className="quiet-button"
                style={{ padding: '0 4px', textDecoration: 'underline', minHeight: 0 }}
                onClick={() => setSubTab('provider')}
              >
                Switch to BYOK / Local LLM for 0 platform credits
              </button>
              .
            </p>

            <div className="agent-meter-bar" role="progressbar" aria-valuenow={billing.credits_used} aria-valuemax={billing.total_credits_pool}>
              <div
                className="agent-meter-fill"
                style={{
                  width: `${Math.min(100, Math.round((billing.credits_used / Math.max(1, billing.total_credits_pool)) * 100))}%`,
                }}
              />
            </div>
            <div className="agent-run-top">
              <span>
                Used: <strong>{billing.credits_used} credits</strong> · Remaining:{' '}
                <strong>{billing.credits_remaining} credits</strong> (Pool: {billing.included_credits}{' '}
                plan + {billing.bonus_credits} bonus/top-up)
              </span>
              <span>
                Overage: {billing.overage_credits} cr @{' '}
                {formatAgentMoney(billing.overage_unit_minor, billing.currency)}/cr
              </span>
            </div>

            <div className="agent-plan-grid">
              {(billing.available_plans || []).map((plan: any) => {
                const active = billing.plan?.id === plan.id;
                return (
                  <article
                    key={plan.id}
                    className={active ? 'agent-plan-card agent-plan-active' : 'agent-plan-card'}
                  >
                    <strong>{plan.name}</strong>
                    <div>
                      <strong>{formatAgentMoney(plan.monthly_minor, plan.currency)}</strong> / month
                    </div>
                    <p className="agent-card-muted">{plan.summary}</p>
                    <button
                      type="button"
                      className={active ? 'secondary-button' : 'button'}
                      disabled={active || !overview.can_manage_policy || busy}
                      onClick={() => void updateBilling({ plan_tier: plan.id })}
                    >
                      {active ? 'Current Agent Plan' : `Switch to ${plan.name}`}
                    </button>
                  </article>
                );
              })}
            </div>

            <div style={{ marginTop: 18 }}>
              <h4 style={{ margin: '0 0 8px' }}>Instant Credit Top-Up Packs (When Credits Deplete)</h4>
              <div className="agent-plan-grid">
                {(
                  billing.topup_packs || [
                    { id: 'pack_100', label: 'Boost 100', credits: 100, price_minor: 50000, currency: 'KES', unit_label: 'KSh 5 / credit', tagline: 'Quick top-up when monthly credits run low' },
                    { id: 'pack_300', label: 'Operations 300', credits: 300, price_minor: 120000, currency: 'KES', unit_label: 'KSh 4 / credit', tagline: 'Best for daily research, summaries, and approvals' },
                    { id: 'pack_1000', label: 'Scale 1,000', credits: 1000, price_minor: 320000, currency: 'KES', unit_label: 'KSh 3.20 / credit', tagline: 'High-volume autonomous routines and multi-tool workflows' },
                  ]
                ).map((pack: any) => (
                  <article key={pack.id} className="agent-plan-card">
                    <strong>
                      {pack.label} (+{pack.credits} credits)
                    </strong>
                    <div>
                      <strong>{formatAgentMoney(pack.price_minor, pack.currency)}</strong>{' '}
                      <small className="agent-card-muted">({pack.unit_label})</small>
                    </div>
                    <p className="agent-card-muted">{pack.tagline}</p>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={!overview.can_manage_policy || busy}
                      onClick={() => void purchaseTopUpPack(pack.id)}
                    >
                      + Top Up {pack.credits} Credits
                    </button>
                  </article>
                ))}
              </div>
            </div>

            <div className="agent-boundary-grid">
              <form
                className="agent-boundary-box"
                onSubmit={(e) => {
                  e.preventDefault();
                  const minor = capInput.trim() === '' ? null : Math.round(Number(capInput) * 100);
                  void updateBilling({ monthly_spend_cap_minor: minor });
                }}
              >
                <h4>Monthly Agent Spend Cap (KES)</h4>
                <div className="agent-composer-row">
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={capInput}
                    disabled={!overview.can_manage_policy || busy}
                    onChange={(e) => setCapInput(e.target.value)}
                    placeholder="No cap"
                  />
                  <button
                    className="secondary-button"
                    disabled={!overview.can_manage_policy || busy}
                  >
                    Save cap
                  </button>
                </div>
                <label className="agent-toggle-label" style={{ marginTop: 8 }}>
                  <input
                    type="checkbox"
                    checked={!!billing.hard_stop}
                    disabled={!overview.can_manage_policy || busy}
                    onChange={(e) => void updateBilling({ hard_stop: e.target.checked })}
                  />
                  Hard-stop agent runs if monthly cap is reached
                </label>
              </form>

              <div className="agent-boundary-box">
                <h4>Credit Cost Schedule</h4>
                <ul>
                  <li>Analysis / Read briefing: 1 credit</li>
                  <li>Scheduled Routine run: 2 credits</li>
                  <li>Autonomous Tool Action: 3 credits</li>
                  <li>Live Computer Use workflow: 5 credits</li>
                </ul>
                {overview.environment === 'sandbox' && overview.can_manage_policy && (
                  <button
                    type="button"
                    className="secondary-button"
                    style={{ marginTop: 8 }}
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await api('/agent/billing/credits', 'POST', {
                          credits: 100,
                          reason: 'Sandbox evaluation credit top-up',
                        });
                        setNotice('Added +100 sandbox evaluation Agent Credits.');
                        await loadOverview();
                      } catch (e) {
                        setError((e as Error).message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    + Add 100 Sandbox Evaluation Credits
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="agent-card">
            <h3>Separate Agent Credit Ledger</h3>
            {billing.ledger?.length ? (
              <DataTable>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Type</th>
                    <th>Credits</th>
                    <th>Overage Est.</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {billing.ledger.map((row: any) => (
                    <tr key={row.id}>
                      <td>{new Date(row.created_at).toLocaleString()}</td>
                      <td>{row.entry_type}</td>
                      <td>
                        <code>{row.credits_delta > 0 ? `+${row.credits_delta}` : row.credits_delta}</code>
                      </td>
                      <td>{formatAgentMoney(row.estimated_minor, row.currency)}</td>
                      <td>{row.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            ) : (
              <p className="agent-card-muted">No agent credit transactions recorded this period yet.</p>
            )}
          </section>
        </div>
      )}

      {overview && subTab === 'memory' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <section className="agent-card">
            <div className="agent-run-top">
              <div>
                <span className="eyebrow">HERMES CONTINUOUS LEARNING MEMORY · ENCRYPTED &amp; WORKSPACE-ISOLATED</span>
                <h3>
                  Living Memory ({overview.memory?.length || 0} facts ·{' '}
                  {overview.memory_blocks?.auto_learned_count || 0} auto-learned)
                </h3>
              </div>
              <span className="agent-credits-pill">
                {resolvedKind.toUpperCase()} ISOLATED
              </span>
            </div>
            <p className="agent-card-muted">
              Your agent automatically learns durable workspace facts and preferences after every
              conversation, updates outdated entries instead of duplicating them, and keeps{' '}
              <strong>{resolvedKind}</strong> memory strictly encrypted and isolated.
            </p>
            {overview.memory_blocks && (
              <div className="agent-boundary-grid" style={{ marginTop: 10 }}>
                <div className="agent-boundary-box">
                  <h4>
                    User Profile Block ({overview.memory_blocks.user_profile?.chars_used || 0} /{' '}
                    {overview.memory_blocks.user_profile?.char_budget || 1375} chars)
                  </h4>
                  <div className="agent-meter-bar">
                    <div
                      className="agent-meter-fill"
                      style={{ width: `${overview.memory_blocks.user_profile?.utilization_pct || 0}%` }}
                    />
                  </div>
                  <small className="agent-card-muted">
                    {overview.memory_blocks.user_profile?.entries || 0} preference / style entries
                  </small>
                </div>
                <div className="agent-boundary-box">
                  <h4>
                    Workspace Knowledge Block ({overview.memory_blocks.workspace_memory?.chars_used || 0} /{' '}
                    {overview.memory_blocks.workspace_memory?.char_budget || 2200} chars)
                  </h4>
                  <div className="agent-meter-bar">
                    <div
                      className="agent-meter-fill"
                      style={{ width: `${overview.memory_blocks.workspace_memory?.utilization_pct || 0}%` }}
                    />
                  </div>
                  <small className="agent-card-muted">
                    {overview.memory_blocks.workspace_memory?.entries || 0} durable business / workspace facts
                  </small>
                </div>
              </div>
            )}
          </section>

          <div className="agent-grid-2">
            <section className="agent-card">
              <h3>Saved &amp; Learned Memory ({overview.memory?.length || 0})</h3>
              {!overview.memory?.length && (
                <p className="agent-card-muted">
                  No memories yet. Chat with your agent or teach it a rule on the right — it will
                  also learn automatically as you work.
                </p>
              )}
              {(overview.memory || []).map((item: any) => (
                <div key={item.id} className="agent-run-card agent-memory-card">
                  <div className="agent-run-top">
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className="agent-status-chip">
                        {(item.scope || 'workspace_memory') === 'user_profile' ? 'User profile' : 'Workspace'}
                      </span>
                      <span className="agent-status-chip">
                        {String(item.category || 'preference').replaceAll('_', ' ')}
                      </span>
                      <span
                        className="agent-status-chip"
                        style={{
                          background: item.source === 'auto_learned' ? '#ecfdf5' : '#f1f5f9',
                          color: item.source === 'auto_learned' ? '#166534' : '#334155',
                        }}
                      >
                        {item.source === 'auto_learned' ? 'Auto-learned' : 'Manual'}
                        {item.hit_count > 1 ? ` · ×${item.hit_count}` : ''}
                      </span>
                    </div>
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      <button
                        type="button"
                        className="quiet-button"
                        onClick={() => {
                          setEditingMemoryId(editingMemoryId === item.id ? null : item.id);
                          setEditingMemoryText(item.content);
                        }}
                      >
                        {editingMemoryId === item.id ? 'Cancel' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        className="quiet-button"
                        onClick={async () => {
                          await api(`/agent/memory/${item.id}`, 'DELETE', {});
                          await loadOverview();
                        }}
                      >
                        Forget
                      </button>
                    </div>
                  </div>
                  {editingMemoryId === item.id ? (
                    <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
                      <textarea
                        rows={2}
                        value={editingMemoryText}
                        onChange={(e) => setEditingMemoryText(e.target.value)}
                      />
                      <button
                        type="button"
                        className="button"
                        disabled={busy || editingMemoryText.trim().length < 3}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await api(`/agent/memory/${item.id}`, 'PATCH', {
                              content: editingMemoryText.trim(),
                              category: item.category,
                              scope: item.scope || 'workspace_memory',
                            });
                            setEditingMemoryId(null);
                            setNotice('Memory updated.');
                            await loadOverview();
                          } catch (err) {
                            setError((err as Error).message);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Save change
                      </button>
                    </div>
                  ) : (
                    <p className="agent-run-summary">{item.content}</p>
                  )}
                </div>
              ))}
            </section>

            <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
              <form
                className="agent-card"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (memoryText.trim().length < 3 || busy) return;
                  setBusy(true);
                  try {
                    await api('/agent/memory', 'POST', {
                      category: memoryCategory,
                      scope: memoryScope,
                      content: memoryText.trim(),
                    });
                    setMemoryText('');
                    setNotice('Encrypted memory saved to workspace.');
                    await loadOverview();
                  } catch (err) {
                    setError((err as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <h3>Teach Your Agent</h3>
                <label className="field">
                  <span>Memory store</span>
                  <select
                    value={memoryScope}
                    onChange={(e) => setMemoryScope(e.target.value as any)}
                  >
                    <option value="workspace_memory">Workspace Knowledge (business / ops facts)</option>
                    <option value="user_profile">User Profile (personal style &amp; preferences)</option>
                  </select>
                </label>
                <label className="field">
                  <span>Category</span>
                  <select
                    value={memoryCategory}
                    onChange={(e) => setMemoryCategory(e.target.value as any)}
                  >
                    <option value="business_context">Workspace context</option>
                    <option value="workflow_rule">Workflow rule</option>
                    <option value="preference">Preference</option>
                    <option value="tone">Communication tone</option>
                    <option value="user_profile">User profile</option>
                  </select>
                </label>
                <label className="field">
                  <span>Memory note</span>
                  <textarea
                    required
                    minLength={3}
                    maxLength={800}
                    value={memoryText}
                    onChange={(e) => setMemoryText(e.target.value)}
                    placeholder="e.g. Always schedule client calls in EAT mornings between 9am and 11am, and report figures in KES."
                  />
                </label>
                <button className="button" disabled={busy || memoryText.trim().length < 3}>
                  Save encrypted memory
                </button>
              </form>

              <form
                className="agent-card"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!sessionQuery.trim()) return;
                  try {
                    const res = await api(
                      '/agent/sessions/search?' + new URLSearchParams({ q: sessionQuery.trim() }),
                    );
                    setSessionHits(res.hits || []);
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              >
                <h3>Search Past Sessions (Episodic Recall)</h3>
                <div className="agent-composer-row">
                  <input
                    type="search"
                    value={sessionQuery}
                    onChange={(e) => setSessionQuery(e.target.value)}
                    placeholder="Search past agent conversations in this workspace…"
                  />
                  <button className="secondary-button" disabled={!sessionQuery.trim()}>
                    Recall
                  </button>
                </div>
                {sessionHits.map((hit: any) => (
                  <div key={hit.run_id} className="agent-run-card" style={{ marginTop: 8 }}>
                    <div className="agent-run-top">
                      <code>{hit.tool_name}</code>
                      <small>{hit.created_at ? new Date(hit.created_at).toLocaleDateString() : ''}</small>
                    </div>
                    <p className="agent-run-prompt">{hit.prompt}</p>
                    <p className="agent-run-summary">{hit.summary}</p>
                  </div>
                ))}
              </form>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
