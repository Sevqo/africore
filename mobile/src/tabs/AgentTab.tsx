import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUp,
  Bot,
  Brain,
  Check,
  ChevronLeft,
  Clock,
  Cpu,
  Image,
  KeyRound,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  MessagesSquare,
  Mic,
  MicOff,
  Pause,
  Pencil,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Wrench,
  X,
  Zap,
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

const STARTER_PROMPTS_BY_KIND: Record<'business' | 'personal' | 'developer', string[]> = {
  business: [
    'Analyze my business performance, receivables, and low-stock items',
    'Which invoices are overdue and need customer follow-up?',
    'Research current Kenya CBK benchmark rates on the public web',
    'Schedule a team review meeting tomorrow at 10am',
  ],
  personal: [
    'Summarize my personal income, spending, and active budgets',
    'Create a monthly groceries budget of KES 15,000',
    'Research current East Africa savings & Treasury Bill yields on the web',
    'Search my personal documents and recent activity',
  ],
  developer: [
    'Summarize my developer workspace webhooks, API keys, and recent events',
    'Search my workspace documents and technical notes',
    'Research REST webhook retry and idempotency best practices',
    'Create a sandbox integration checklist document',
  ],
};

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
  const [pendingPrompt, setPendingPrompt] = useState('');
  const [workingTick, setWorkingTick] = useState(0);
  const [editingApprovalId, setEditingApprovalId] = useState<string | null>(null);
  const [editedParams, setEditedParams] = useState<Record<string, any>>({});
  const [showStarters, setShowStarters] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [savingProvider, setSavingProvider] = useState(false);
  const [testingProvider, setTestingProvider] = useState(false);
  const [providerTestResult, setProviderTestResult] = useState<any>(null);
  const [providerId, setProviderId] = useState<string>('africore_portal');
  const [providerModel, setProviderModel] = useState<string>('gpt-4.1-mini');
  const [providerBaseUrl, setProviderBaseUrl] = useState<string>('');
  const [providerApiKey, setProviderApiKey] = useState<string>('');
  const [buyingTopUp, setBuyingTopUp] = useState<string | null>(null);
  const [showNewRoutine, setShowNewRoutine] = useState(false);
  const [routineName, setRoutineName] = useState('');
  const [routinePrompt, setRoutinePrompt] = useState('');
  const [routineSchedule, setRoutineSchedule] = useState('Weekdays at 08:00 EAT');
  const [savingRoutine, setSavingRoutine] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [attachments, setAttachments] = useState<{ filename: string; mime_type: string; data_url: string }[]>([]);
  const [listening, setListening] = useState(false);
  const [newMemoryText, setNewMemoryText] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const speechRef = useRef<any>(null);
  const initializedConv = useRef(false);
  const hasLoadedScopeRef = useRef('');

  useEffect(() => {
    initializedConv.current = false;
    hasLoadedScopeRef.current = '';
    setActiveConvId(createConversationId());
  }, [scope]);

  useEffect(() => {
    let alive = true;
    const isInitialLoad = hasLoadedScopeRef.current !== scope;
    if (isInitialLoad) setLoading(true);
    setError('');

    api('/agent/overview')
      .then((ov) => {
        if (!alive) return;
        hasLoadedScopeRef.current = scope;
        setOverview(ov);
        const list = Array.isArray(ov?.runs) ? ov.runs : [];
        setRuns(list);
        setApprovals(Array.isArray(ov?.approvals) ? ov.approvals : []);
        setRoutines(Array.isArray(ov?.routines) ? ov.routines : []);
        setMemories(Array.isArray(ov?.memory) ? ov.memory : []);
        if (ov?.provider) {
          setProviderId(ov.provider.provider || 'africore_portal');
          setProviderModel(ov.provider.model || 'gpt-4.1-mini');
          setProviderBaseUrl(ov.provider.base_url || '');
        }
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
    if (!sending) return;
    setWorkingTick(0);
    const id = window.setInterval(() => setWorkingTick((t) => t + 1), 1100);
    return () => window.clearInterval(id);
  }, [sending]);

  useEffect(() => {
    if (section === 'chat' && (activeRuns.length > 0 || (sending && pendingPrompt))) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [section, activeConvId, activeRuns.length, sending, pendingPrompt]);

  function startNewConversation() {
    setActiveConvId(createConversationId());
    setPrompt('');
    setShowStarters(false);
    setError('');
    setNotice('');
    setSection('chat');
    setConvSheetOpen(false);
  }

  function handleAttachImages(files: FileList | null) {
    if (!files || files.length === 0) return;
    Array.from(files)
      .slice(0, 3)
      .forEach((file) => {
        if (!file.type.startsWith('image/') || file.size > 4 * 1024 * 1024) return;
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          if (dataUrl.startsWith('data:image/')) {
            setAttachments((prev) => [
              ...prev.slice(0, 2),
              { filename: file.name, mime_type: file.type, data_url: dataUrl },
            ]);
          }
        };
        reader.readAsDataURL(file);
      });
  }

  function toggleVoiceDictation() {
    if (listening && speechRef.current) {
      try {
        speechRef.current.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setError('Voice dictation is not supported on this browser.');
      return;
    }
    try {
      const rec = new SR();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev: any) => {
        const transcript = String(ev?.results?.[0]?.[0]?.transcript || '').trim();
        if (transcript) {
          setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      speechRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  }

  async function addMemoryFact(e: FormEvent) {
    e.preventDefault();
    const content = newMemoryText.trim();
    if (!content || savingMemory) return;
    setSavingMemory(true);
    setError('');
    try {
      await api('/agent/memory', 'POST', {
        category: 'business_context',
        scope: 'workspace_memory',
        content,
      });
      setNewMemoryText('');
      setNotice('Saved fact to Agent Memory.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message || 'Could not save memory fact.');
    } finally {
      setSavingMemory(false);
    }
  }

  async function deleteMemoryFact(id: string) {
    setError('');
    try {
      await api(`/agent/memory/${id}`, 'DELETE');
      setMemories((prev) => prev.filter((m) => m.id !== id));
      setNotice('Memory fact removed.');
    } catch (err) {
      setError((err as Error).message || 'Could not delete memory fact.');
    }
  }

  async function sendPrompt(textOverride?: string) {
    const rawMsg = (textOverride ?? prompt).trim();
    const hasImages = attachments.length > 0;
    const message =
      rawMsg || (hasImages ? 'Analyze this attached image and suggest the best workspace action' : '');
    if (!message || sending) return;
    setSending(true);
    setPendingPrompt(message);
    setError('');
    setNotice('');
    setPrompt('');
    setShowStarters(false);
    const stagedAttachments = attachments;
    setAttachments([]);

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
        input_modality: hasImages ? 'image' : 'text',
        ...(stagedAttachments.length > 0 ? { attachments: stagedAttachments } : {}),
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
      setPendingPrompt('');
    }
  }

  async function decideApproval(
    id: string,
    decision: 'approve' | 'reject',
    overrideEdits?: Record<string, any>,
  ) {
    setError('');
    try {
      const editsToSend = overrideEdits || (editingApprovalId === id ? editedParams : {});
      const hasEdits = Object.keys(editsToSend).length > 0;
      await api(`/agent/approvals/${id}/decide`, 'POST', {
        decision,
        note: `Decided from AfriCore Mobile (${decision})`,
        ...(decision === 'approve' && hasEdits ? { edited_params: editsToSend } : {}),
      });
      setEditingApprovalId(null);
      setEditedParams({});
      setNotice(
        decision === 'approve'
          ? hasEdits
            ? 'Changes saved, approved & executed.'
            : 'Action approved & executed.'
          : 'Action rejected.',
      );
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

  async function createRoutine(e: FormEvent) {
    e.preventDefault();
    if (!routineName.trim() || !routinePrompt.trim() || savingRoutine) return;
    setSavingRoutine(true);
    setError('');
    try {
      const defaultTool =
        workspaceKind === 'personal'
          ? 'inspect_personal_activity'
          : workspaceKind === 'developer'
            ? 'summarize_workspace_item'
            : 'analyze_business';
      await api('/agent/routines', 'POST', {
        name: routineName.trim(),
        description: `Created from AfriCore Mobile (${workspaceKind})`,
        trigger_type: 'schedule',
        schedule_label: routineSchedule.trim() || 'Weekdays at 08:00 EAT',
        prompt: routinePrompt.trim(),
        tool_name: defaultTool,
        execution_mode: 'approval_required',
        enabled: true,
      });
      setRoutineName('');
      setRoutinePrompt('');
      setShowNewRoutine(false);
      setNotice('Routine saved.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingRoutine(false);
    }
  }

  async function toggleRoutine(rt: any) {
    setError('');
    try {
      await api(`/agent/routines/${rt.id}`, 'PATCH', { enabled: !rt.enabled });
      setNotice(rt.enabled ? 'Routine paused.' : 'Routine resumed.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function removeRoutine(id: string) {
    setError('');
    try {
      await api(`/agent/routines/${id}`, 'DELETE');
      setNotice('Routine deleted.');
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

  async function saveProvider(clearKey = false) {
    setSavingProvider(true);
    setError('');
    setNotice('');
    setProviderTestResult(null);
    try {
      const body: Record<string, unknown> = {
        provider: providerId,
        model: providerModel.trim() || undefined,
      };
      if (providerBaseUrl.trim()) body.base_url = providerBaseUrl.trim();
      if (clearKey) {
        body.clear_api_key = true;
      } else if (providerApiKey.trim()) {
        body.api_key = providerApiKey.trim();
      }
      const updated = await api('/agent/provider', 'PUT', body);
      setProviderApiKey('');
      setOverview((prev: any) => (prev ? { ...prev, provider: updated } : prev));
      setNotice(
        clearKey
          ? 'Saved API key cleared.'
          : updated?.billing_mode === 'byok_zero_credits'
            ? `Saved ${updated.provider_label} (${updated.model}). Runs use 0 platform credits.`
            : `Switched to ${updated?.provider_label || 'AfriCore Portal'}.`,
      );
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message || 'Could not save model provider settings.');
    } finally {
      setSavingProvider(false);
    }
  }

  async function testProvider() {
    setTestingProvider(true);
    setError('');
    setProviderTestResult(null);
    try {
      const res = await api('/agent/provider/test', 'POST', {});
      setProviderTestResult(res);
      if (res?.ok) {
        setNotice(res.diagnostic || `Connection verified (${res.latency_ms ?? 0}ms).`);
      } else {
        setError(res?.diagnostic || 'Provider connection test failed.');
      }
    } catch (err) {
      setError((err as Error).message || 'Connection test failed.');
    } finally {
      setTestingProvider(false);
    }
  }

  async function switchPlan(planTier: string) {
    setSavingPolicy(true);
    setError('');
    try {
      await api('/agent/billing', 'PUT', { plan_tier: planTier });
      setNotice('Agent plan updated.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingPolicy(false);
    }
  }

  async function buyTopUp(packId: string) {
    setBuyingTopUp(packId);
    setError('');
    try {
      await api('/agent/billing/topup', 'POST', { pack_id: packId });
      setNotice('Top-up credits added to workspace wallet.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBuyingTopUp(null);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendPrompt();
  }

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const policy = overview?.policy;
  const billing = overview?.billing;
  const provider = overview?.provider;
  const boundary = overview?.boundary;
  const memberCredits = overview?.member_credit_usage;
  const canUseDirect = overview ? overview.can_use_floating_agent !== false : true;
  const canManagePolicy = Boolean(overview?.can_manage_policy);
  const agentHandle = policy?.agent_handle || 'workspace-agent';
  const agentDisplayName = policy?.agent_display_name || 'AfriCore Agent';
  const creditsRemaining =
    typeof billing?.credits_remaining === 'number'
      ? billing.credits_remaining
      : typeof billing?.remaining_credits === 'number'
        ? billing.remaining_credits
        : null;
  const creditsTotal =
    typeof billing?.total_credits_pool === 'number'
      ? billing.total_credits_pool
      : typeof billing?.total_credits_available === 'number'
        ? billing.total_credits_available
        : null;
  const isByokMode = provider?.billing_mode === 'byok_zero_credits';
  const starterPrompts = STARTER_PROMPTS_BY_KIND[workspaceKind] || STARTER_PROMPTS_BY_KIND.business;
  const providerCatalog: any[] = Array.isArray(provider?.providers) ? provider.providers : [];
  const selectedProviderDef =
    providerCatalog.find((p) => p.id === providerId) || providerCatalog[0] || null;
  const topupPacks: any[] = Array.isArray(billing?.topup_packs) ? billing.topup_packs : [];
  const availablePlans: any[] = Array.isArray(billing?.available_plans) ? billing.available_plans : [];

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
            {isByokMode
              ? `BYOK · 0 cr · ${provider?.model || provider?.provider}`
              : creditsRemaining !== null
                ? `${creditsRemaining} cr · ${agentDisplayName}`
                : `${agentDisplayName} · ${workspaceName}`}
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

      {/* Flush Desktop Module Bar — Unlocked for Business, Personal, and Developer */}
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
                {starterPrompts.map((starter) => (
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
            const linkedApp = approvalId ? approvals.find((a) => a.id === approvalId) : null;
            const cloneBlueprint = run.result?.sandbox_clone || linkedApp?.payload?.sandbox_clone || null;
            const editableFields: any[] = Array.isArray(cloneBlueprint?.editable_fields)
              ? cloneBlueprint.editable_fields
              : [];
            const stagedParams: Record<string, any> =
              cloneBlueprint?.staged_params || run.result?.planned_params || linkedApp?.payload?.params || {};
            const isEditingThis = Boolean(approvalId && editingApprovalId === approvalId);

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

                      {/* Structured Parsed Field Preview on Staged Approvals */}
                      {run.status === 'awaiting_approval' && !isEditingThis && editableFields.length > 0 && (
                        <div className="m-approval-preview-box">
                          {editableFields.slice(0, 4).map((f: any) => {
                            const displayVal =
                              f.key === 'start_time' && stagedParams.day_label
                                ? `${stagedParams.day_label} at ${f.value}`
                                : f.key === 'duration_minutes'
                                  ? `${f.value} min`
                                  : String(f.value ?? '');
                            if (!displayVal) return null;
                            return (
                              <div key={f.key} className="m-approval-preview-row">
                                <span>{f.label}</span>
                                <strong>{displayVal}</strong>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Inline Edit Form inside Approval Card */}
                      {run.status === 'awaiting_approval' && approvalId && isEditingThis && (
                        <div className="m-approval-edit-box">
                          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-fg)' }}>
                            Edit details before approving
                          </div>
                          {editableFields.map((f: any) => {
                            const val =
                              editedParams[f.key] !== undefined ? editedParams[f.key] : f.value;
                            return (
                              <label key={f.key} className="m-field">
                                <span className="m-field-label">{f.label}</span>
                                {f.type === 'textarea' ? (
                                  <textarea
                                    rows={2}
                                    className="m-input"
                                    style={{ fontSize: 16 }}
                                    value={String(val ?? '')}
                                    onChange={(e) =>
                                      setEditedParams((prev) => ({ ...prev, [f.key]: e.target.value }))
                                    }
                                  />
                                ) : (
                                  <input
                                    type={
                                      f.type === 'number'
                                        ? 'number'
                                        : f.type === 'time'
                                          ? 'time'
                                          : 'text'
                                    }
                                    className="m-input"
                                    style={{ fontSize: 16 }}
                                    value={val}
                                    onChange={(e) =>
                                      setEditedParams((prev) => ({
                                        ...prev,
                                        [f.key]:
                                          f.type === 'number'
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

                      {run.status !== 'needs_input' &&
                        Array.isArray(run.result?.data?.recommended_actions) &&
                        run.result.data.recommended_actions.length > 0 && (
                          <div
                            className="m-chips"
                            style={{ margin: 0, padding: 0, flexWrap: 'wrap' }}
                          >
                            {run.result.data.recommended_actions.slice(0, 4).map((act: any, i: number) => (
                              <button
                                key={i}
                                type="button"
                                className="m-chip"
                                disabled={sending}
                                onClick={() => void sendPrompt(String(act.action_prompt || act.title || ''))}
                              >
                                <Zap size={11} style={{ marginRight: 3 }} />
                                {act.title}
                              </button>
                            ))}
                          </div>
                        )}

                      {run.status === 'awaiting_approval' && approvalId && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="m-btn m-btn-primary m-btn-sm"
                            style={{ flex: 2, whiteSpace: 'nowrap' }}
                            onClick={() => void decideApproval(approvalId, 'approve')}
                          >
                            <Check size={13} /> {isEditingThis ? 'Save & Approve' : 'Approve & Run'}
                          </button>
                          {editableFields.length > 0 && (
                            <button
                              type="button"
                              className="m-btn m-btn-secondary m-btn-sm"
                              style={{ flex: 1, whiteSpace: 'nowrap' }}
                              onClick={() => {
                                if (isEditingThis) {
                                  setEditingApprovalId(null);
                                  setEditedParams({});
                                } else {
                                  setEditedParams({});
                                  setEditingApprovalId(approvalId);
                                }
                              }}
                            >
                              <Pencil size={12} /> {isEditingThis ? 'Cancel' : 'Edit'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="m-btn m-btn-secondary m-btn-sm"
                            style={{ flex: 1, whiteSpace: 'nowrap' }}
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

          {/* Optimistic User Bubble + Live "Agent is Working" Animation */}
          {sending && pendingPrompt && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="m-chat-msg-wrap is-self" style={{ cursor: 'default' }}>
                <div className="m-chat-bubble-self">
                  <RichMessageBody body={pendingPrompt} agentHandle={agentHandle} />
                </div>
                <div className="m-chat-meta-line">
                  <span>You</span>
                  <span>· sending…</span>
                </div>
              </div>
              <div className="m-chat-msg-wrap is-agent" style={{ cursor: 'default' }} aria-live="polite">
                <div className="m-chat-card-agent">
                  <div className="m-chat-card-agent-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span className="m-chat-avatar is-agent">
                        <Bot size={13} />
                      </span>
                      <strong style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent-fg)' }}>
                        {agentDisplayName}
                      </strong>
                      <span className="m-chat-agent-badge">Working</span>
                    </div>
                    <span className="m-agent-working-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                  </div>
                  <div className="m-chat-card-agent-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: 13, color: 'var(--fg-secondary)' }}>
                      {[
                        'Understanding your request…',
                        'Separating title, time & workspace details…',
                        'Checking permissions & running tools…',
                        'Preparing your response…',
                      ][workingTick % 4]}
                    </div>
                    <div className="m-agent-working-bar" aria-hidden="true" />
                  </div>
                </div>
              </div>
            </div>
          )}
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
            approvals.map((app) => {
              const fields: any[] = Array.isArray(app.payload?.sandbox_clone?.editable_fields)
                ? app.payload.sandbox_clone.editable_fields
                : [];
              const isEditing = editingApprovalId === app.id;
              return (
                <div
                  key={app.id}
                  className="m-flat-row"
                  style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 'var(--fs-title)' }}>
                      {app.action_summary || app.tool_name || 'Proposed action'}
                    </strong>
                    <StatusPill status={app.status} />
                  </div>
                  {!isEditing && fields.length > 0 && (
                    <div className="m-approval-preview-box">
                      {fields.slice(0, 4).map((f: any) => (
                        <div key={f.key} className="m-approval-preview-row">
                          <span>{f.label}</span>
                          <strong>{String(f.value ?? '')}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                  {!isEditing && fields.length === 0 && app.payload?.params && (
                    <div className="m-row-sub" style={{ whiteSpace: 'normal' }}>
                      {Object.entries(app.payload.params)
                        .slice(0, 4)
                        .map(([k, v]) => `${k.replaceAll('_', ' ')}: ${String(v)}`)
                        .join(' · ')}
                    </div>
                  )}
                  {isEditing && fields.length > 0 && (
                    <div className="m-approval-edit-box">
                      {fields.map((f: any) => {
                        const val =
                          editedParams[f.key] !== undefined ? editedParams[f.key] : f.value;
                        return (
                          <label key={f.key} className="m-field">
                            <span className="m-field-label">{f.label}</span>
                            {f.type === 'textarea' ? (
                              <textarea
                                rows={2}
                                className="m-input"
                                style={{ fontSize: 16 }}
                                value={String(val ?? '')}
                                onChange={(e) =>
                                  setEditedParams((prev) => ({ ...prev, [f.key]: e.target.value }))
                                }
                              />
                            ) : (
                              <input
                                type={
                                  f.type === 'number'
                                    ? 'number'
                                    : f.type === 'time'
                                      ? 'time'
                                      : 'text'
                                }
                                className="m-input"
                                style={{ fontSize: 16 }}
                                value={val}
                                onChange={(e) =>
                                  setEditedParams((prev) => ({
                                    ...prev,
                                    [f.key]:
                                      f.type === 'number'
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
                  {app.status === 'pending' && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="m-btn m-btn-primary m-btn-sm"
                        style={{ flex: 2 }}
                        onClick={() => void decideApproval(app.id, 'approve')}
                      >
                        <Check size={13} /> {isEditing ? 'Save & Approve' : 'Approve'}
                      </button>
                      {fields.length > 0 && (
                        <button
                          type="button"
                          className="m-btn m-btn-secondary m-btn-sm"
                          style={{ flex: 1 }}
                          onClick={() => {
                            if (isEditing) {
                              setEditingApprovalId(null);
                              setEditedParams({});
                            } else {
                              setEditedParams({});
                              setEditingApprovalId(app.id);
                            }
                          }}
                        >
                          <Pencil size={12} /> {isEditing ? 'Cancel' : 'Edit'}
                        </button>
                      )}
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
              );
            })
          )}
        </div>
      )}

      {section === 'routines' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 className="m-section-title" style={{ margin: 0 }}>
              Scheduled routines · {routines.length}
            </h3>
            {canUseDirect && (
              <button
                type="button"
                className="m-btn m-btn-secondary m-btn-sm"
                onClick={() => setShowNewRoutine((v) => !v)}
              >
                <Plus size={13} /> {showNewRoutine ? 'Close' : 'New Routine'}
              </button>
            )}
          </div>

          {showNewRoutine && (
            <form
              className="m-panel"
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              onSubmit={createRoutine}
            >
              <label className="m-field">
                <span className="m-field-label">Routine name</span>
                <input
                  type="text"
                  className="m-input"
                  style={{ fontSize: 16 }}
                  placeholder={
                    workspaceKind === 'personal'
                      ? 'Weekly Personal Spend Brief'
                      : 'Morning Receivables Check'
                  }
                  value={routineName}
                  onChange={(e) => setRoutineName(e.target.value)}
                  required
                />
              </label>
              <label className="m-field">
                <span className="m-field-label">What should the agent do?</span>
                <textarea
                  rows={2}
                  className="m-input"
                  style={{ fontSize: 16 }}
                  placeholder="Summarize key updates and highlight items needing attention."
                  value={routinePrompt}
                  onChange={(e) => setRoutinePrompt(e.target.value)}
                  required
                />
              </label>
              <div className="m-field">
                <span className="m-field-label">Schedule</span>
                <div className="m-chips" style={{ margin: 0 }}>
                  {['Weekdays at 08:00 EAT', 'Mondays at 09:00 EAT', 'Daily at 18:00 EAT', 'On demand'].map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`m-chip${routineSchedule === preset ? ' is-active' : ''}`}
                        onClick={() => setRoutineSchedule(preset)}
                      >
                        {preset}
                      </button>
                    ),
                  )}
                </div>
              </div>
              <button
                type="submit"
                className="m-btn m-btn-primary m-btn-sm"
                disabled={savingRoutine || !routineName.trim() || !routinePrompt.trim()}
              >
                {savingRoutine ? 'Saving…' : 'Save Routine'}
              </button>
            </form>
          )}

          <div className="m-flat-list">
            {routines.length === 0 ? (
              <div className="m-empty">
                <p className="m-empty-title">No scheduled routines</p>
                <span>
                  Create recurring {workspaceKind} briefings and automated checks here.
                </span>
              </div>
            ) : (
              routines.map((rt) => (
                <div
                  key={rt.id}
                  className="m-flat-row"
                  style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div className="m-row-main">
                      <div className="m-row-title">{rt.name || rt.title}</div>
                      <div className="m-row-sub">
                        {rt.schedule_label || rt.schedule || 'On demand'}
                        {rt.enabled === false ? ' · Paused' : ''}
                      </div>
                    </div>
                    <StatusPill status={rt.enabled === false ? 'paused' : 'active'} />
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="m-btn m-btn-secondary m-btn-sm"
                      disabled={!canUseDirect}
                      onClick={() => void triggerRoutine(rt.id)}
                    >
                      <Play size={12} /> Run
                    </button>
                    <button
                      type="button"
                      className="m-btn m-btn-ghost m-btn-sm"
                      onClick={() => void toggleRoutine(rt)}
                    >
                      {rt.enabled === false ? <Play size={12} /> : <Pause size={12} />}
                      {rt.enabled === false ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      className="m-btn m-btn-ghost m-btn-sm"
                      aria-label="Delete routine"
                      onClick={() => void removeRoutine(rt.id)}
                    >
                      <Trash2 size={12} /> Delete
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {section === 'controls' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Hermes Portal: Model & API Keys (BYOK / Local LLM / Managed Credits) */}
          <section className="m-section">
            <h3 className="m-section-title">
              <Cpu size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
              Model &amp; API Keys (Hermes Portal)
            </h3>
            <div className="m-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="m-row-sub" style={{ whiteSpace: 'normal' }}>
                {isByokMode
                  ? 'Active mode: Bring Your Own Key / Local LLM · 0 AfriCore platform credits charged.'
                  : 'Active mode: AfriCore Portal Managed Credits · plug in your own API key or local Ollama anytime for 0-credit runs.'}
              </div>

              {providerCatalog.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {providerCatalog.map((p) => {
                    const active = providerId === p.id;
                    const shortLabel =
                      p.id === 'africore_portal'
                        ? 'AfriCore Portal'
                        : p.id === 'local_openai'
                          ? 'Local LLM'
                          : p.id === 'openrouter'
                            ? 'OpenRouter'
                            : p.id === 'anthropic'
                              ? 'Claude'
                              : p.id === 'gemini'
                                ? 'Gemini'
                                : p.id === 'deepseek'
                                  ? 'DeepSeek'
                                  : 'OpenAI';
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={!canManagePolicy || savingProvider}
                        className={`m-chip${active ? ' is-active' : ''}`}
                        onClick={() => {
                          setProviderId(p.id);
                          setProviderModel(p.default_model || '');
                          setProviderBaseUrl(p.supports_custom_base_url ? p.default_base_url || '' : '');
                          setProviderTestResult(null);
                        }}
                      >
                        {shortLabel}
                        {p.billing_mode === 'byok_zero_credits' ? ' · 0 cr' : ''}
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedProviderDef && (
                <div className="m-row-sub" style={{ whiteSpace: 'normal' }}>
                  <strong>{selectedProviderDef.label}</strong> — {selectedProviderDef.tagline}
                </div>
              )}

              {canManagePolicy && (
                <>
                  <label className="m-field">
                    <span className="m-field-label">Model ID</span>
                    <input
                      type="text"
                      className="m-input"
                      style={{ fontSize: 16 }}
                      value={providerModel}
                      onChange={(e) => setProviderModel(e.target.value)}
                      placeholder={selectedProviderDef?.default_model || 'gpt-4.1-mini'}
                    />
                  </label>

                  {Array.isArray(selectedProviderDef?.suggested_models) &&
                    selectedProviderDef.suggested_models.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {selectedProviderDef.suggested_models.map((m: string) => (
                          <button
                            key={m}
                            type="button"
                            className={`m-chip${providerModel === m ? ' is-active' : ''}`}
                            style={{ minHeight: 28, padding: '0 8px', fontSize: 11 }}
                            onClick={() => setProviderModel(m)}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    )}

                  {selectedProviderDef?.supports_custom_base_url && (
                    <label className="m-field">
                      <span className="m-field-label">Local / Custom Base URL</span>
                      <input
                        type="url"
                        className="m-input"
                        style={{ fontSize: 16 }}
                        value={providerBaseUrl}
                        onChange={(e) => setProviderBaseUrl(e.target.value)}
                        placeholder="http://127.0.0.1:11434/v1"
                      />
                    </label>
                  )}

                  {providerId !== 'africore_portal' && (
                    <div className="m-field">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="m-field-label">
                          <KeyRound size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                          Encrypted API Key {selectedProviderDef?.requires_api_key ? '' : '(optional)'}
                        </span>
                        {provider?.has_api_key && (
                          <span style={{ fontSize: 11, color: 'var(--accent-fg)', fontWeight: 600 }}>
                            Saved: {provider.api_key_hint || '••••'}
                          </span>
                        )}
                      </div>
                      <input
                        type="password"
                        autoComplete="off"
                        className="m-input"
                        style={{ fontSize: 16 }}
                        value={providerApiKey}
                        onChange={(e) => setProviderApiKey(e.target.value)}
                        placeholder={
                          provider?.has_api_key
                            ? 'Enter new key to replace saved key'
                            : 'Paste API key (encrypted at rest)'
                        }
                      />
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="m-btn m-btn-primary m-btn-sm"
                      style={{ flex: 1 }}
                      disabled={savingProvider}
                      onClick={() => void saveProvider(false)}
                    >
                      {savingProvider ? 'Saving…' : 'Save Model'}
                    </button>
                    <button
                      type="button"
                      className="m-btn m-btn-secondary m-btn-sm"
                      style={{ flex: 1, whiteSpace: 'nowrap' }}
                      disabled={testingProvider || savingProvider}
                      onClick={() => void testProvider()}
                    >
                      <Zap size={12} /> {testingProvider ? 'Testing…' : 'Test Connection'}
                    </button>
                    {provider?.has_api_key && (
                      <button
                        type="button"
                        className="m-btn m-btn-ghost m-btn-sm"
                        disabled={savingProvider}
                        onClick={() => void saveProvider(true)}
                      >
                        Clear Key
                      </button>
                    )}
                  </div>

                  {providerTestResult && (
                    <div
                      className={`m-alert ${providerTestResult.ok ? 'is-success' : 'is-error'}`}
                      style={{ margin: 0 }}
                    >
                      {providerTestResult.diagnostic ||
                        (providerTestResult.ok ? 'Provider reachable.' : 'Connection failed.')}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {/* Credits, Subscription Plan & Instant Credit Top-Up Packs */}
          <section className="m-section">
            <h3 className="m-section-title">Credits, plan &amp; top-ups</h3>
            <div className="m-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="m-kv-list">
                <div className="m-kv-row">
                  <span className="m-kv-label">Workspace credits left</span>
                  <span className="m-kv-value tabular">
                    {creditsRemaining !== null ? creditsRemaining : '—'} /{' '}
                    {creditsTotal !== null ? creditsTotal : '—'}
                  </span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Billing mode</span>
                  <span className="m-kv-value">
                    {isByokMode ? 'BYOK / Local (0 cr)' : billing?.plan?.name || 'AfriCore Portal'}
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
                {workspaceKind === 'business' && (
                  <div className="m-kv-row">
                    <span className="m-kv-label">Channel handle</span>
                    <span className="m-kv-value mono">@{agentHandle}</span>
                  </div>
                )}
              </div>

              {canManagePolicy && availablePlans.length > 0 && (
                <div>
                  <div className="m-field-label" style={{ marginBottom: 6 }}>
                    Managed credit plan
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {availablePlans.map((pl) => {
                      const active = billing?.plan?.id === pl.id;
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          disabled={savingPolicy}
                          className={`m-chip${active ? ' is-active' : ''}`}
                          onClick={() => void switchPlan(pl.id)}
                        >
                          {pl.name.replace(/^Agent\s+/i, '')} · {pl.included_credits} cr
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {canManagePolicy && topupPacks.length > 0 && (
                <div>
                  <div className="m-field-label" style={{ marginBottom: 6 }}>
                    Instant credit top-up packs (evaluation)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {topupPacks.map((pack) => (
                      <div
                        key={pack.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          padding: '8px 10px',
                          borderRadius: 8,
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <div className="m-row-main">
                          <div className="m-row-title">
                            {pack.label} (+{pack.credits} cr)
                          </div>
                          <div className="m-row-sub">
                            {pack.unit_label || `${pack.currency} ${(pack.price_minor / 100).toLocaleString()}`}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="m-btn m-btn-secondary m-btn-sm"
                          disabled={buyingTopUp !== null}
                          onClick={() => void buyTopUp(pack.id)}
                        >
                          {buyingTopUp === pack.id ? 'Adding…' : 'Top Up'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Workspace Isolation Shield */}
          {boundary?.sandbox_policy && (
            <section className="m-section">
              <h3 className="m-section-title">
                <ShieldCheck size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
                Workspace boundary
              </h3>
              <div className="m-panel" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="m-row-sub" style={{ whiteSpace: 'normal' }}>
                  {boundary.sandbox_policy}
                </div>
                {canManagePolicy && workspaceKind !== 'business' && policy && (
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      fontSize: 13,
                    }}
                  >
                    <span>Allow Personal ↔ Developer bridge</span>
                    <input
                      type="checkbox"
                      checked={Boolean(policy.cross_dev_bridge_enabled)}
                      disabled={savingPolicy}
                      onChange={(e) =>
                        void patchPolicy({ cross_dev_bridge_enabled: e.target.checked })
                      }
                    />
                  </label>
                )}
              </div>
            </section>
          )}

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

              {workspaceKind === 'business' && (
                <>
                  <section className="m-section">
                    <h3 className="m-section-title">Roles with direct Agent access</h3>
                    <div className="m-row-sub" style={{ whiteSpace: 'normal', marginBottom: 4 }}>
                      Unselected roles can still tag @{agentHandle} in Team Chat without burning
                      direct Agent credits.
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {ALL_ROLES.map((r) => {
                        const activeRoles: string[] = policy.floating_agent_roles || [
                          'owner',
                          'admin',
                        ];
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
                                {currentCap === null
                                  ? 'Uses workspace pool'
                                  : `Capped at ${currentCap} credits/mo`}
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
            </>
          )}

          <section className="m-section">
            <h3 className="m-section-title">
              <Brain size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
              Learned memory · {memories.length}
            </h3>
            <form
              onSubmit={addMemoryFact}
              style={{ display: 'flex', gap: 6, marginBottom: 8 }}
            >
              <input
                className="m-input"
                style={{ flex: 1, fontSize: 16 }}
                value={newMemoryText}
                onChange={(e) => setNewMemoryText(e.target.value)}
                placeholder="Teach the agent a workspace rule or preference…"
              />
              <button
                type="submit"
                className="m-btn m-btn-primary m-btn-sm"
                disabled={savingMemory || !newMemoryText.trim()}
              >
                <Plus size={14} /> Save
              </button>
            </form>
            {memories.length === 0 ? (
              <div className="m-row-sub">
                No saved workspace facts yet. Add a preference above or chat with the agent.
              </div>
            ) : (
              <div className="m-flat-list">
                {memories.slice(0, 12).map((m) => (
                  <div key={m.id} className="m-flat-row">
                    <div className="m-row-main">
                      <div className="m-row-title">{m.category || 'Memory'}</div>
                      <div className="m-row-sub" style={{ whiteSpace: 'normal' }}>
                        {m.content}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="m-icon-btn"
                      aria-label="Remove memory"
                      style={{ width: 34, height: 34, border: 0, background: 'transparent' }}
                      onClick={() => void deleteMemoryFact(m.id)}
                    >
                      <Trash2 size={14} color="var(--fg-muted)" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Clean Sticky Composer Bar matching Team Chat + Photo & Voice */}
      {section === 'chat' && canUseDirect && (
        <div className="m-composer-dock">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              handleAttachImages(e.target.files);
              e.target.value = '';
            }}
          />
          {attachments.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '0 4px 6px' }}>
              {attachments.map((att, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '3px 7px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    background: 'var(--surface-2)',
                    fontSize: 11.5,
                  }}
                >
                  <img
                    src={att.data_url}
                    alt={att.filename}
                    style={{ width: 20, height: 20, objectFit: 'cover', borderRadius: 4 }}
                  />
                  <span style={{ maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {att.filename}
                  </span>
                  <button
                    type="button"
                    style={{ border: 0, background: 'transparent', padding: '0 2px', color: 'var(--fg-muted)' }}
                    aria-label={`Remove ${att.filename}`}
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <form className="m-composer-pill" onSubmit={handleSubmit}>
            <button
              type="button"
              className={`m-composer-tool${showStarters ? ' is-active' : ''}`}
              aria-label="Starter prompts"
              onClick={() => setShowStarters((v) => !v)}
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              className="m-composer-tool"
              aria-label="Attach photo or receipt"
              disabled={sending}
              onClick={() => fileInputRef.current?.click()}
            >
              <Image size={15} />
            </button>
            <button
              type="button"
              className={`m-composer-tool${listening ? ' is-active' : ''}`}
              aria-label={listening ? 'Stop voice dictation' : 'Voice dictation'}
              disabled={sending}
              onClick={toggleVoiceDictation}
            >
              {listening ? <MicOff size={15} color="var(--danger)" /> : <Mic size={15} />}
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
              placeholder={listening ? 'Listening…' : 'Ask AfriCore Agent…'}
              aria-label="Message AfriCore Agent"
            />
            <button
              type="submit"
              className="m-composer-send"
              disabled={sending || (!prompt.trim() && attachments.length === 0)}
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
