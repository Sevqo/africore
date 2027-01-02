import { dbGet } from '../db/adapter';
import { type Access } from '../platform/auth';
import { permitted } from '../platform/domain';
import { memberCanUseApp, type MemberAccessOverride } from '../platform/member-access';
import type { WorkspaceKind } from '../marketplace/catalog';
import { assertAgentTargetAllowed } from './isolation';
import {
  callProviderWithTools,
  type LlmChatMessage,
  type ResolvedProviderRuntime,
} from './providers';
import {
  AGENT_TOOL_CATALOG,
  executeAgentTool,
  type AgentToolDefinition,
  type ComputerUseStep,
} from './tools';
import { buildLlmToolDeclarations } from './extended-tools';
import type { AgentPermissionMode } from './contracts';

export interface LlmLoopInput {
  access: Access;
  sourceKind: WorkspaceKind;
  policy: {
    autonomy_mode: 'read_only' | 'supervised' | 'autonomous';
    computer_use_enabled: boolean;
    cross_dev_bridge_enabled: boolean;
    agent_handle: string;
    agent_display_name: string;
    permissions: Record<string, AgentPermissionMode>;
  };
  memberOverride: MemberAccessOverride;
  memory: { category: string; scope?: string; content: string }[];
  recentConversationTurns: { prompt: string; summary: string }[];
  prompt: string;
  currency: string;
  stageInSandbox: boolean;
  runtime: ResolvedProviderRuntime;
  runId: string;
}

export type LlmLoopOutcome =
  | {
      kind: 'completed';
      summary: string;
      tool_name: string;
      steps: ComputerUseStep[];
      executed_tools: string[];
      destination: { tab: string; app?: string; section?: string; workspace_id: string; workspace_kind: WorkspaceKind };
      data: Record<string, unknown>;
      provider: string;
      model: string;
    }
  | {
      kind: 'awaiting_approval';
      tool: AgentToolDefinition;
      params: Record<string, unknown>;
      summary: string;
      steps: ComputerUseStep[];
      provider: string;
      model: string;
    };

function effectiveToolPermission(
  tool: AgentToolDefinition,
  policy: LlmLoopInput['policy'],
  stageInSandbox: boolean,
): AgentPermissionMode {
  const configured = policy.permissions[tool.id] || tool.default_permission;
  if (configured === 'disabled') return 'disabled';
  if (tool.access_kind === 'write') {
    if (policy.autonomy_mode === 'read_only') return 'disabled';
    if (stageInSandbox && policy.computer_use_enabled) return 'approval_required';
    if (policy.autonomy_mode === 'autonomous') return 'autonomous';
    return configured;
  }
  return configured;
}

function buildAllowedTools(input: LlmLoopInput): AgentToolDefinition[] {
  const { access: a, sourceKind, policy, memberOverride } = input;
  return AGENT_TOOL_CATALOG.filter((tool) => {
    if (!tool.workspace_kinds.includes(sourceKind)) return false;
    if (tool.cross_workspace_bridge) {
      if (sourceKind === 'business' || !policy.cross_dev_bridge_enabled) return false;
    }
    if (!permitted(a.role, tool.required_capability)) return false;
    if (sourceKind === 'business' && tool.target_app && !['owner', 'admin'].includes(a.role)) {
      if (!memberCanUseApp(a.role, tool.target_app, sourceKind, memberOverride)) return false;
    }
    const mode = effectiveToolPermission(tool, policy, input.stageInSandbox);
    return mode !== 'disabled';
  });
}

function buildSystemPrompt(
  input: LlmLoopInput,
  workspaceName: string,
  allowedTools: AgentToolDefinition[],
): string {
  const { sourceKind, policy, memory, currency } = input;
  const isolationRule =
    sourceKind === 'business'
      ? `STRICT BUSINESS WORKSPACE ISOLATION: You are locked permanently inside Business workspace "${workspaceName}". You must NEVER access, request, or reference Personal or Developer workspaces or any other tenant.`
      : sourceKind === 'personal'
        ? `STRICT PERSONAL WORKSPACE ISOLATION: You are scoped strictly to Personal workspace "${workspaceName}". Never access any Business workspace.${policy.cross_dev_bridge_enabled ? ' Linked Developer sandbox bridge is explicitly enabled by the owner.' : ''}`
        : `STRICT DEVELOPER SANDBOX ISOLATION: You are scoped strictly to Developer sandbox "${workspaceName}". Never access Business workspaces.`;

  const memLines = memory
    .slice(0, 12)
    .map((m) => `- [${m.category}] ${m.content}`)
    .join('\n');

  return [
    `You are ${policy.agent_display_name} (@${policy.agent_handle}), an autonomous workspace operator running inside AfriCore.`,
    isolationRule,
    `Workspace currency: ${currency}. Autonomy mode: ${policy.autonomy_mode}.`,
    `Core capabilities: You have ${allowedTools.length} live workspace & research tools. Always call the appropriate read/search/inspect tools to fetch live, real data from this workspace BEFORE answering — never guess or fabricate monetary amounts, invoice statuses, stock levels, or counts.`,
    `Formatting: Produce crisp, well-structured answers using short bold headings (**Heading**), bullet points (•), and numbered action steps (1., 2., 3.) when summarizing or recommending actions. Distinguish confirmed inflows vs open receivables clearly.`,
    `Safety: Never fabricate payment confirmations, never expose raw credentials or private keys, and call write tools cleanly (any approval-gated write tool will automatically pause for owner review in the Sandbox Approval Queue).`,
    memLines ? `Saved workspace & user memory:\n${memLines}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function runLlmAgentLoop(input: LlmLoopInput): Promise<LlmLoopOutcome> {
  const { access: a, sourceKind, policy, prompt, currency, runtime, runId, stageInSandbox } = input;
  const orgRow = await dbGet('SELECT name FROM ac_organizations WHERE id=?', [a.org]).catch(() => null);
  const workspaceName = String(orgRow?.name || 'Workspace');

  const allowedTools = buildAllowedTools(input);
  const toolMap = new Map(allowedTools.map((t) => [t.id, t]));
  const toolDeclarations = buildLlmToolDeclarations(allowedTools);

  const messages: LlmChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(input, workspaceName, allowedTools) },
  ];

  // Include up to 6 prior turns strictly from THIS conversation_id
  for (const prev of input.recentConversationTurns.slice(-6)) {
    if (prev.prompt) messages.push({ role: 'user', content: prev.prompt.slice(0, 1000) });
    if (prev.summary) messages.push({ role: 'assistant', content: prev.summary.slice(0, 1400) });
  }
  messages.push({ role: 'user', content: prompt });

  const steps: ComputerUseStep[] = [];
  const executedTools: string[] = [];
  const toolResultsData: Record<string, unknown> = {};
  let lastDestination: {
    tab: string;
    app?: string;
    section?: string;
    workspace_id: string;
    workspace_kind: WorkspaceKind;
  } = {
    tab: 'Overview',
    workspace_id: a.org,
    workspace_kind: sourceKind,
  };

  const maxTurns = Math.min(8, Math.max(1, runtime.max_turns || 5));
  const verifiedTarget = await assertAgentTargetAllowed(a, a.org, {
    crossDevBridgeEnabled: policy.cross_dev_bridge_enabled,
  });

  for (let turnIdx = 0; turnIdx < maxTurns; turnIdx++) {
    const turn = await callProviderWithTools(runtime, messages, toolDeclarations);

    if (!turn.tool_calls || turn.tool_calls.length === 0) {
      const finalSummary =
        turn.text ||
        (executedTools.length > 0
          ? `Completed ${executedTools.length} workspace tool check(s).`
          : 'Completed your workspace request.');
      return {
        kind: 'completed',
        summary: finalSummary,
        tool_name: executedTools[0] || (sourceKind === 'personal' ? 'analyze_personal_finances' : 'analyze_business'),
        steps,
        executed_tools: executedTools,
        destination: lastDestination,
        data: {
          executed_tools: executedTools,
          tool_results: toolResultsData,
          provider: turn.provider,
          model: turn.model,
        },
        provider: turn.provider,
        model: turn.model,
      };
    }

    messages.push({
      role: 'assistant',
      content: turn.text || '',
      tool_calls: turn.tool_calls,
    });

    for (const tc of turn.tool_calls.slice(0, 4)) {
      const toolDef = toolMap.get(tc.name);
      if (!toolDef) {
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          tool_name: tc.name,
          content: JSON.stringify({
            error: `Tool "${tc.name}" is disabled or not permitted in this ${sourceKind} workspace.`,
          }),
        });
        continue;
      }

      const effMode = effectiveToolPermission(toolDef, policy, stageInSandbox);
      if (effMode === 'disabled') {
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          tool_name: tc.name,
          content: JSON.stringify({ error: `Tool "${tc.name}" is disabled by workspace policy.` }),
        });
        continue;
      }

      // Restraint-first approval gate for write tools
      if (toolDef.access_kind === 'write' && effMode === 'approval_required') {
        steps.push({
          step_index: steps.length + 1,
          phase: 'awaiting_approval',
          label: `Stage ${toolDef.name} for approval`,
          detail: turn.text || `Review proposed action before committing to ${workspaceName}.`,
          target_tab: toolDef.target_tab,
          target_app: toolDef.target_app,
          target_element: toolDef.name,
          cursor_hint: { x_pct: 52, y_pct: 48 },
          status: 'pending_approval',
          duration_ms: 80,
        });
        return {
          kind: 'awaiting_approval',
          tool: toolDef,
          params: tc.arguments || {},
          summary:
            turn.text ||
            `Staged **${toolDef.name}** for your approval before modifying ${workspaceName}.`,
          steps,
          provider: turn.provider,
          model: turn.model,
        };
      }

      // Execute authorized read tool (or explicitly autonomous write tool)
      const startedAt = Date.now();
      try {
        const exec = await executeAgentTool(
          verifiedTarget.access,
          verifiedTarget.targetKind,
          toolDef,
          tc.arguments || {},
          currency,
          `${runId}-${turnIdx}-${steps.length}`,
        );
        executedTools.push(toolDef.id);
        toolResultsData[toolDef.id] = { summary: exec.summary, record_id: exec.record_id || null };
        if (exec.destination) lastDestination = exec.destination;
        steps.push({
          step_index: steps.length + 1,
          phase: toolDef.access_kind === 'write' ? 'execute' : 'observe',
          label: toolDef.name,
          detail: exec.summary.slice(0, 180),
          target_tab: exec.destination?.tab || toolDef.target_tab,
          target_app: exec.destination?.app || toolDef.target_app,
          target_element: toolDef.id,
          cursor_hint: { x_pct: 45, y_pct: 36 },
          status: 'completed',
          duration_ms: Math.max(20, Date.now() - startedAt),
        });
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          tool_name: tc.name,
          content: JSON.stringify({
            summary: exec.summary,
            record_id: exec.record_id || null,
            data: exec.data,
          }).slice(0, 5800),
        });
      } catch (err) {
        const errMsg = (err as Error).message || 'Tool execution failed';
        steps.push({
          step_index: steps.length + 1,
          phase: 'observe',
          label: `${toolDef.name} (blocked/error)`,
          detail: errMsg.slice(0, 180),
          target_tab: toolDef.target_tab,
          target_app: toolDef.target_app,
          target_element: toolDef.id,
          cursor_hint: { x_pct: 45, y_pct: 36 },
          status: 'failed',
          duration_ms: Math.max(20, Date.now() - startedAt),
        });
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          tool_name: tc.name,
          content: JSON.stringify({ error: errMsg }),
        });
      }
    }
  }

  // Final synthesis turn without tool calls if max_turns reached after gathering observations
  const finalTurn = await callProviderWithTools(runtime, messages, []);
  return {
    kind: 'completed',
    summary:
      finalTurn.text ||
      steps
        .filter((s) => s.status === 'completed')
        .map((s) => `• **${s.label}**: ${s.detail}`)
        .join('\n') ||
      'Completed workspace tool execution.',
    tool_name: executedTools[0] || 'workspace_search',
    steps,
    executed_tools: executedTools,
    destination: lastDestination,
    data: {
      executed_tools: executedTools,
      tool_results: toolResultsData,
      provider: finalTurn.provider,
      model: finalTurn.model,
    },
    provider: finalTurn.provider,
    model: finalTurn.model,
  };
}
