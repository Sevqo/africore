import { audit, fail, type Access } from '../platform/auth';
import { now, seal, unseal } from '../platform/crypto';
import { all, atomic, change, create } from '../operations/store';

export type AgentProviderId =
  | 'africore_portal'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'openrouter'
  | 'deepseek'
  | 'local_openai';

export type AgentBillingMode = 'platform_credits' | 'byok_zero_credits';

export interface AgentProviderDefinition {
  id: AgentProviderId;
  label: string;
  tagline: string;
  requires_api_key: boolean;
  supports_custom_base_url: boolean;
  default_base_url: string;
  default_model: string;
  suggested_models: string[];
  billing_mode: AgentBillingMode;
  docs_hint: string;
}

export const AGENT_PROVIDER_CATALOG: AgentProviderDefinition[] = [
  {
    id: 'africore_portal',
    label: 'AfriCore Portal (Managed Credits)',
    tagline: 'Zero API key setup. Uses your workspace Agent Credit plan and top-up packs.',
    requires_api_key: false,
    supports_custom_base_url: false,
    default_base_url: '',
    default_model: 'gpt-4.1-mini',
    suggested_models: ['gpt-4.1-mini', 'gpt-4o-mini', 'claude-sonnet-4-20250514', 'gemini-2.5-flash'],
    billing_mode: 'platform_credits',
    docs_hint: 'Subscribe or top up credits inside Agent Billing. Falls back safely to deterministic workspace engine if no platform key is active.',
  },
  {
    id: 'openai',
    label: 'OpenAI (BYOK)',
    tagline: 'Bring your own OpenAI API key. 0 AfriCore platform credits charged.',
    requires_api_key: true,
    supports_custom_base_url: false,
    default_base_url: 'https://api.openai.com/v1',
    default_model: 'gpt-4.1-mini',
    suggested_models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4o', 'o4-mini'],
    billing_mode: 'byok_zero_credits',
    docs_hint: 'Create a key at platform.openai.com/api-keys. Stored encrypted at rest.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude (BYOK)',
    tagline: 'Bring your own Anthropic API key for Claude models. 0 platform credits charged.',
    requires_api_key: true,
    supports_custom_base_url: false,
    default_base_url: 'https://api.anthropic.com/v1',
    default_model: 'claude-sonnet-4-20250514',
    suggested_models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
    billing_mode: 'byok_zero_credits',
    docs_hint: 'Create a key at console.anthropic.com. Stored encrypted at rest.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini (BYOK)',
    tagline: 'Bring your own Google AI Studio key for Gemini 2.5 models. 0 platform credits charged.',
    requires_api_key: true,
    supports_custom_base_url: false,
    default_base_url: 'https://generativelanguage.googleapis.com/v1beta',
    default_model: 'gemini-2.5-flash',
    suggested_models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    billing_mode: 'byok_zero_credits',
    docs_hint: 'Create a key at aistudio.google.com/apikey. Stored encrypted at rest.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (BYOK · 200+ Models)',
    tagline: 'Route across OpenAI, Claude, Gemini, DeepSeek, and free models with one key. 0 platform credits.',
    requires_api_key: true,
    supports_custom_base_url: false,
    default_base_url: 'https://openrouter.ai/api/v1',
    default_model: 'openai/gpt-4.1-mini',
    suggested_models: [
      'openai/gpt-4.1-mini',
      'anthropic/claude-sonnet-4',
      'google/gemini-2.5-flash',
      'deepseek/deepseek-chat-v3-0324',
      'meta-llama/llama-3.3-70b-instruct:free',
    ],
    billing_mode: 'byok_zero_credits',
    docs_hint: 'Create a key at openrouter.ai/keys. Ideal for Hermes-style multi-model routing.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek (BYOK)',
    tagline: 'Low-cost DeepSeek Chat and Reasoner via your own API key. 0 platform credits charged.',
    requires_api_key: true,
    supports_custom_base_url: false,
    default_base_url: 'https://api.deepseek.com/v1',
    default_model: 'deepseek-chat',
    suggested_models: ['deepseek-chat', 'deepseek-reasoner'],
    billing_mode: 'byok_zero_credits',
    docs_hint: 'Create a key at platform.deepseek.com. Stored encrypted at rest.',
  },
  {
    id: 'local_openai',
    label: 'Local / Custom LLM (Ollama, LM Studio, vLLM)',
    tagline: 'Connect any OpenAI-compatible local or self-hosted endpoint. 0 platform credits charged.',
    requires_api_key: false,
    supports_custom_base_url: true,
    default_base_url: 'http://127.0.0.1:11434/v1',
    default_model: 'llama3.2',
    suggested_models: ['llama3.2', 'qwen2.5:14b', 'mistral', 'gemma3', 'deepseek-r1:8b'],
    billing_mode: 'byok_zero_credits',
    docs_hint: 'Point to your Ollama (/v1), LM Studio, vLLM, or self-hosted OpenAI-compatible HTTPS endpoint.',
  },
];

const PROVIDER_MAP = new Map<AgentProviderId, AgentProviderDefinition>(
  AGENT_PROVIDER_CATALOG.map((p) => [p.id, p]),
);

export interface PublicAgentProviderConfig {
  provider: AgentProviderId;
  provider_label: string;
  model: string;
  base_url: string;
  has_api_key: boolean;
  api_key_hint: string;
  billing_mode: AgentBillingMode;
  live_llm_ready: boolean;
  platform_llm_available: boolean;
  max_turns: number;
  temperature: number;
  fallback_to_deterministic: boolean;
  last_tested_at: string | null;
  last_test_status: 'untested' | 'ok' | 'error';
  last_test_message: string;
  updated_at: string | null;
  providers: AgentProviderDefinition[];
}

export interface ResolvedProviderRuntime {
  provider: AgentProviderId;
  model: string;
  base_url: string;
  api_key: string;
  billing_mode: AgentBillingMode;
  live_llm_ready: boolean;
  max_turns: number;
  temperature: number;
  fallback_to_deterministic: boolean;
}

export interface LlmToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: LlmToolCall[];
  tool_call_id?: string;
  tool_name?: string;
}

export interface LlmTurnResult {
  text: string;
  tool_calls: LlmToolCall[];
  provider: AgentProviderId;
  model: string;
  finish_reason: string;
  prompt_tokens?: number;
  completion_tokens?: number;
}

function keyContext(a: Access, provider: string): string {
  return JSON.stringify(['agent-provider-key', a.org, a.environment, provider]);
}

function maskApiKey(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••';
  return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}

function isBlockedMetadataHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === '169.254.169.254' ||
    h === 'metadata.google.internal' ||
    h === 'metadata' ||
    h.startsWith('169.254.') ||
    h === '0.0.0.0' ||
    h === '::'
  ) {
    return true;
  }
  return false;
}

export function validateCustomProviderBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw fail(400, 'Provider base URL must be a valid HTTP or HTTPS URL');
  }
  if (parsed.username || parsed.password) {
    fail(400, 'Provider base URL must not contain embedded credentials');
  }
  const host = parsed.hostname.toLowerCase();
  if (isBlockedMetadataHost(host)) {
    fail(400, 'Blocked internal metadata host in provider base URL');
  }
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  if (parsed.protocol === 'http:' && !isLoopback) {
    fail(400, 'Custom remote LLM endpoints must use HTTPS (HTTP is allowed only for localhost/127.0.0.1)');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    fail(400, 'Provider base URL must use http:// (localhost only) or https://');
  }
  return trimmed;
}

function detectPlatformManagedLlm(): {
  provider: AgentProviderId;
  api_key: string;
  base_url: string;
  default_model: string;
} | null {
  if ((process.env.AFRICORE_AI_DISABLED || '').toLowerCase() === 'true') return null;
  const openaiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (openaiKey) {
    return {
      provider: 'openai',
      api_key: openaiKey,
      base_url: 'https://api.openai.com/v1',
      default_model: (process.env.AFRICORE_AI_MODEL || 'gpt-4.1-mini').trim() || 'gpt-4.1-mini',
    };
  }
  const anthropicKey = (process.env.ANTHROPIC_API_KEY || '').trim();
  if (anthropicKey) {
    return {
      provider: 'anthropic',
      api_key: anthropicKey,
      base_url: 'https://api.anthropic.com/v1',
      default_model: 'claude-sonnet-4-20250514',
    };
  }
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (geminiKey) {
    return {
      provider: 'gemini',
      api_key: geminiKey,
      base_url: 'https://generativelanguage.googleapis.com/v1beta',
      default_model: 'gemini-2.5-flash',
    };
  }
  const openrouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
  if (openrouterKey) {
    return {
      provider: 'openrouter',
      api_key: openrouterKey,
      base_url: 'https://openrouter.ai/api/v1',
      default_model: 'openai/gpt-4.1-mini',
    };
  }
  return null;
}

async function loadStoredProviderRow(a: Access) {
  const rows = await all(a, 'agent_provider_config');
  return rows[0] || null;
}

function unsealStoredKey(a: Access, row: any, provider: AgentProviderId): string {
  if (!row?.api_key_sealed) return '';
  try {
    return unseal(String(row.api_key_sealed), keyContext(a, provider));
  } catch {
    return '';
  }
}

export async function resolveAgentProviderRuntime(a: Access): Promise<ResolvedProviderRuntime> {
  const row = await loadStoredProviderRow(a);
  const provider: AgentProviderId =
    row?.provider && PROVIDER_MAP.has(row.provider) ? row.provider : 'africore_portal';
  const def = PROVIDER_MAP.get(provider)!;
  const maxTurns = Math.min(8, Math.max(1, Number(row?.max_turns ?? 5)));
  const temperature = Math.min(1, Math.max(0, Number(row?.temperature ?? 0.2)));
  const fallback = row?.fallback_to_deterministic !== false;

  if (provider === 'africore_portal') {
    const platform = detectPlatformManagedLlm();
    if (!platform) {
      return {
        provider: 'africore_portal',
        model: String(row?.model || def.default_model),
        base_url: '',
        api_key: '',
        billing_mode: 'platform_credits',
        live_llm_ready: false,
        max_turns: maxTurns,
        temperature,
        fallback_to_deterministic: fallback,
      };
    }
    return {
      provider: platform.provider,
      model: String(row?.model || platform.default_model),
      base_url: platform.base_url,
      api_key: platform.api_key,
      billing_mode: 'platform_credits',
      live_llm_ready: true,
      max_turns: maxTurns,
      temperature,
      fallback_to_deterministic: fallback,
    };
  }

  const rawKey = unsealStoredKey(a, row, provider);
  const baseUrl = def.supports_custom_base_url
    ? String(row?.base_url || def.default_base_url)
    : def.default_base_url;
  const model = String(row?.model || def.default_model);
  const ready = def.requires_api_key ? Boolean(rawKey) : Boolean(baseUrl && model);

  return {
    provider,
    model,
    base_url: baseUrl,
    api_key: rawKey,
    billing_mode: ready ? 'byok_zero_credits' : 'platform_credits',
    live_llm_ready: ready,
    max_turns: maxTurns,
    temperature,
    fallback_to_deterministic: fallback,
  };
}

export async function getAgentProviderConfig(a: Access): Promise<PublicAgentProviderConfig> {
  const row = await loadStoredProviderRow(a);
  const provider: AgentProviderId =
    row?.provider && PROVIDER_MAP.has(row.provider) ? row.provider : 'africore_portal';
  const def = PROVIDER_MAP.get(provider)!;
  const platform = detectPlatformManagedLlm();
  const hasKey = Boolean(row?.api_key_sealed);
  const baseUrl = def.supports_custom_base_url
    ? String(row?.base_url || def.default_base_url)
    : def.default_base_url;
  const liveReady =
    provider === 'africore_portal'
      ? Boolean(platform)
      : def.requires_api_key
        ? hasKey
        : Boolean(baseUrl && (row?.model || def.default_model));
  const billingMode: AgentBillingMode =
    provider === 'africore_portal' ? 'platform_credits' : liveReady ? 'byok_zero_credits' : 'platform_credits';

  return {
    provider,
    provider_label: def.label,
    model: String(row?.model || def.default_model),
    base_url: baseUrl,
    has_api_key: hasKey,
    api_key_hint: String(row?.api_key_hint || ''),
    billing_mode: billingMode,
    live_llm_ready: liveReady,
    platform_llm_available: Boolean(platform),
    max_turns: Math.min(8, Math.max(1, Number(row?.max_turns ?? 5))),
    temperature: Math.min(1, Math.max(0, Number(row?.temperature ?? 0.2))),
    fallback_to_deterministic: row?.fallback_to_deterministic !== false,
    last_tested_at: row?.last_tested_at || null,
    last_test_status: row?.last_test_status || 'untested',
    last_test_message: String(row?.last_test_message || ''),
    updated_at: row?.updated_at || null,
    providers: AGENT_PROVIDER_CATALOG,
  };
}

export async function updateAgentProviderConfig(
  a: Access,
  input: {
    provider: AgentProviderId;
    model?: string;
    base_url?: string;
    api_key?: string;
    clear_api_key?: boolean;
    max_turns?: number;
    temperature?: number;
    fallback_to_deterministic?: boolean;
  },
): Promise<PublicAgentProviderConfig> {
  if (a.api || !['owner', 'admin'].includes(a.role)) {
    fail(403, 'Workspace owner or admin is required to configure LLM provider and API keys');
  }
  const def = PROVIDER_MAP.get(input.provider);
  if (!def) throw fail(400, 'Unsupported LLM provider');

  const cleanModel = (input.model || '').trim() || def.default_model;
  const cleanBaseUrl = def.supports_custom_base_url
    ? validateCustomProviderBaseUrl(input.base_url || def.default_base_url)
    : def.default_base_url;

  await atomic(a, async () => {
    const existing = await loadStoredProviderRow(a);
    const providerChanged = existing && existing.provider !== input.provider;

    let apiKeySealed: string | null =
      providerChanged || input.clear_api_key ? null : existing?.api_key_sealed || null;
    let apiKeyHint = providerChanged || input.clear_api_key ? '' : String(existing?.api_key_hint || '');

    if (input.api_key && input.api_key.trim()) {
      const raw = input.api_key.trim();
      apiKeySealed = seal(raw, keyContext(a, input.provider), '2');
      apiKeyHint = maskApiKey(raw);
    }

    const next = {
      provider: input.provider,
      model: cleanModel,
      base_url: cleanBaseUrl,
      api_key_sealed: apiKeySealed,
      api_key_hint: apiKeyHint,
      max_turns: input.max_turns ?? existing?.max_turns ?? 5,
      temperature: input.temperature ?? existing?.temperature ?? 0.2,
      fallback_to_deterministic:
        input.fallback_to_deterministic ?? existing?.fallback_to_deterministic ?? true,
      last_tested_at: providerChanged || input.api_key ? null : existing?.last_tested_at || null,
      last_test_status: providerChanged || input.api_key ? 'untested' : existing?.last_test_status || 'untested',
      last_test_message: providerChanged || input.api_key ? '' : String(existing?.last_test_message || ''),
      updated_by: a.actor,
      updated_at: now(),
    };

    if (existing) {
      await change(a, existing, next);
    } else {
      await create(a, 'agent_provider_config', next);
    }
    await audit(a.org, a.actor, 'agent.provider_updated', `${input.provider}:${cleanModel}`);
  });

  return getAgentProviderConfig(a);
}

type FetchLike = typeof fetch;
let customFetchForTests: FetchLike | null = null;

/** Test-only hook to mock outbound LLM provider HTTP calls deterministically. */
export function setAgentProviderFetchForTests(fn: FetchLike | null) {
  customFetchForTests = fn;
}

function getFetch(): FetchLike {
  return customFetchForTests || globalThis.fetch;
}

function safeJsonParse(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function callOpenAiCompatible(
  runtime: ResolvedProviderRuntime,
  messages: LlmChatMessage[],
  tools: LlmToolDeclaration[],
  timeoutMs = 25_000,
): Promise<LlmTurnResult> {
  const endpoint = `${runtime.base_url.replace(/\/+$/, '')}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (runtime.api_key) {
    headers.Authorization = `Bearer ${runtime.api_key}`;
  }
  if (runtime.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://africore.dev';
    headers['X-Title'] = 'AfriCore Workspace Agent';
  }

  const formattedMessages = messages.map((m) => {
    if (m.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: m.tool_call_id || 'call_0',
        content: m.content,
      };
    }
    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      return {
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.tool_calls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments || {}),
          },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });

  const body: Record<string, unknown> = {
    model: runtime.model,
    messages: formattedMessages,
    temperature: runtime.temperature,
    max_tokens: 1400,
  };
  if (tools.length > 0) {
    body.tools = tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
    body.tool_choice = 'auto';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await getFetch()(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = `Provider returned HTTP ${res.status}`;
      try {
        const errJson = JSON.parse(text);
        const detail = errJson?.error?.message || errJson?.message;
        if (detail) msg = `${msg}: ${String(detail).slice(0, 220)}`;
      } catch {
        // ignore parse failure
      }
      throw new Error(msg);
    }
    const data = JSON.parse(text);
    const choice = data?.choices?.[0];
    const msgObj = choice?.message || {};
    const rawCalls = Array.isArray(msgObj.tool_calls) ? msgObj.tool_calls : [];
    const toolCalls: LlmToolCall[] = rawCalls
      .filter((tc: any) => tc?.function?.name)
      .map((tc: any, idx: number) => ({
        id: String(tc.id || `call_${idx}`),
        name: String(tc.function.name),
        arguments:
          typeof tc.function.arguments === 'string'
            ? safeJsonParse(tc.function.arguments)
            : tc.function.arguments && typeof tc.function.arguments === 'object'
              ? tc.function.arguments
              : {},
      }));
    const contentText =
      typeof msgObj.content === 'string'
        ? msgObj.content
        : Array.isArray(msgObj.content)
          ? msgObj.content
              .map((part: any) => (typeof part?.text === 'string' ? part.text : ''))
              .join('\n')
          : '';
    return {
      text: contentText.trim(),
      tool_calls: toolCalls,
      provider: runtime.provider,
      model: runtime.model,
      finish_reason: String(choice?.finish_reason || 'stop'),
      prompt_tokens: Number(data?.usage?.prompt_tokens || 0) || undefined,
      completion_tokens: Number(data?.usage?.completion_tokens || 0) || undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callAnthropic(
  runtime: ResolvedProviderRuntime,
  messages: LlmChatMessage[],
  tools: LlmToolDeclaration[],
  timeoutMs = 25_000,
): Promise<LlmTurnResult> {
  const endpoint = `${runtime.base_url.replace(/\/+$/, '')}/messages`;
  const systemText = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');

  const anthropicMessages: any[] = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') {
      anthropicMessages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: m.tool_call_id || 'tool_0',
            content: m.content,
          },
        ],
      });
    } else if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      const blocks: any[] = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.tool_calls) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.arguments || {} });
      }
      anthropicMessages.push({ role: 'assistant', content: blocks });
    } else {
      anthropicMessages.push({ role: m.role, content: m.content });
    }
  }

  const body: Record<string, unknown> = {
    model: runtime.model,
    max_tokens: 1400,
    temperature: runtime.temperature,
    system: systemText,
    messages: anthropicMessages,
  };
  if (tools.length > 0) {
    body.tools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
    }));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await getFetch()(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': runtime.api_key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = `Anthropic returned HTTP ${res.status}`;
      try {
        const errJson = JSON.parse(text);
        if (errJson?.error?.message) msg = `${msg}: ${String(errJson.error.message).slice(0, 220)}`;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const data = JSON.parse(text);
    const blocks = Array.isArray(data?.content) ? data.content : [];
    const textParts: string[] = [];
    const toolCalls: LlmToolCall[] = [];
    for (const block of blocks) {
      if (block?.type === 'text' && typeof block.text === 'string') {
        textParts.push(block.text);
      } else if (block?.type === 'tool_use' && block.name) {
        toolCalls.push({
          id: String(block.id || `tool_${toolCalls.length}`),
          name: String(block.name),
          arguments: block.input && typeof block.input === 'object' ? block.input : {},
        });
      }
    }
    return {
      text: textParts.join('\n').trim(),
      tool_calls: toolCalls,
      provider: 'anthropic',
      model: runtime.model,
      finish_reason: String(data?.stop_reason || 'end_turn'),
      prompt_tokens: Number(data?.usage?.input_tokens || 0) || undefined,
      completion_tokens: Number(data?.usage?.output_tokens || 0) || undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(
  runtime: ResolvedProviderRuntime,
  messages: LlmChatMessage[],
  tools: LlmToolDeclaration[],
  timeoutMs = 25_000,
): Promise<LlmTurnResult> {
  const endpoint = `${runtime.base_url.replace(/\/+$/, '')}/models/${encodeURIComponent(runtime.model)}:generateContent`;
  const systemText = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');

  const contents: any[] = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') {
      contents.push({
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: m.tool_name || 'workspace_tool',
              response: { result: m.content },
            },
          },
        ],
      });
    } else if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      const parts: any[] = [];
      if (m.content) parts.push({ text: m.content });
      for (const tc of m.tool_calls) {
        parts.push({ functionCall: { name: tc.name, args: tc.arguments || {} } });
      }
      contents.push({ role: 'model', parts });
    } else {
      contents.push({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      });
    }
  }

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature: runtime.temperature,
      maxOutputTokens: 1400,
    },
  };
  if (systemText) {
    body.systemInstruction = { parts: [{ text: systemText }] };
  }
  if (tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        })),
      },
    ];
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await getFetch()(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': runtime.api_key,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = `Gemini returned HTTP ${res.status}`;
      try {
        const errJson = JSON.parse(text);
        if (errJson?.error?.message) msg = `${msg}: ${String(errJson.error.message).slice(0, 220)}`;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const data = JSON.parse(text);
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const textParts: string[] = [];
    const toolCalls: LlmToolCall[] = [];
    for (const part of parts) {
      if (typeof part?.text === 'string') {
        textParts.push(part.text);
      } else if (part?.functionCall?.name) {
        toolCalls.push({
          id: `gemini_call_${toolCalls.length}`,
          name: String(part.functionCall.name),
          arguments:
            part.functionCall.args && typeof part.functionCall.args === 'object'
              ? part.functionCall.args
              : {},
        });
      }
    }
    return {
      text: textParts.join('\n').trim(),
      tool_calls: toolCalls,
      provider: 'gemini',
      model: runtime.model,
      finish_reason: String(data?.candidates?.[0]?.finishReason || 'STOP'),
      prompt_tokens: Number(data?.usageMetadata?.promptTokenCount || 0) || undefined,
      completion_tokens: Number(data?.usageMetadata?.candidatesTokenCount || 0) || undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function callProviderWithTools(
  runtime: ResolvedProviderRuntime,
  messages: LlmChatMessage[],
  tools: LlmToolDeclaration[],
  timeoutMs = 25_000,
): Promise<LlmTurnResult> {
  if (!runtime.live_llm_ready) {
    throw new Error('No live LLM provider is configured for this workspace.');
  }
  if (runtime.provider === 'anthropic') {
    return callAnthropic(runtime, messages, tools, timeoutMs);
  }
  if (runtime.provider === 'gemini') {
    return callGemini(runtime, messages, tools, timeoutMs);
  }
  return callOpenAiCompatible(runtime, messages, tools, timeoutMs);
}

/** Hermes doctor-style smoke test verifying configured LLM connectivity without leaking secrets. */
export async function testAgentProviderConnection(a: Access) {
  if (a.api || !['owner', 'admin'].includes(a.role)) {
    fail(403, 'Workspace owner or admin is required to test LLM provider connectivity');
  }
  const runtime = await resolveAgentProviderRuntime(a);
  const started = Date.now();
  const stamp = now();

  if (!runtime.live_llm_ready) {
    const message =
      runtime.provider === 'africore_portal'
        ? 'Platform managed LLM key is not active on this server. The workspace agent runs on its deterministic engine, or you can plug in your own API key (OpenAI, Claude, Gemini, OpenRouter, DeepSeek, or Local LLM).'
        : 'Save an API key (or base URL for Local LLM) before running a connection test.';
    return {
      ok: false,
      provider: runtime.provider,
      model: runtime.model,
      billing_mode: runtime.billing_mode,
      latency_ms: Date.now() - started,
      reply_preview: '',
      diagnostic: message,
      tested_at: stamp,
    };
  }

  let ok = false;
  let replyPreview = '';
  let diagnostic = '';
  try {
    const turn = await callProviderWithTools(
      runtime,
      [
        { role: 'system', content: 'You are running a connectivity smoke test. Reply with OK.' },
        { role: 'user', content: 'Reply with the single word OK.' },
      ],
      [],
      12_000,
    );
    ok = true;
    replyPreview = (turn.text || 'OK').slice(0, 80);
    diagnostic = `Connected to ${runtime.provider} (${runtime.model}) cleanly.`;
  } catch (err) {
    ok = false;
    diagnostic = (err as Error).message || 'Connection test failed.';
  }

  const existing = await loadStoredProviderRow(a);
  if (existing) {
    await change(a, existing, {
      last_tested_at: stamp,
      last_test_status: ok ? 'ok' : 'error',
      last_test_message: diagnostic.slice(0, 260),
    }).catch(() => {});
  }
  await audit(a.org, a.actor, 'agent.provider_tested', `${runtime.provider}:${ok ? 'ok' : 'error'}`);

  return {
    ok,
    provider: runtime.provider,
    model: runtime.model,
    billing_mode: runtime.billing_mode,
    latency_ms: Date.now() - started,
    reply_preview: replyPreview,
    diagnostic,
    tested_at: stamp,
  };
}
