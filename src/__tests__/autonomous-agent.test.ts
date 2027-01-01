import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { configureTestEnv, productFixtureBody } from './helpers';

configureTestEnv('autonomous-agent');

import { migrate, dbGet, closeDb } from '../db';
import { createApp } from '../app';
import { setAgentProviderFetchForTests } from '../agent/providers';
import { assertSafePublicUrl } from '../agent/web-research';

let server: any;
let base = '';
let cookie = '';
let businessOrg1 = '';
let businessOrg2 = '';
let personalOrg = '';
let developerOrg = '';

async function api(
  p: string,
  method = 'GET',
  body?: any,
  session = cookie,
  key = randomUUID(),
) {
  const r = await fetch(base + p, {
    method,
    headers: {
      Cookie: session,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    body: body === undefined ? undefined : JSON.stringify(productFixtureBody(p, method, body)),
  });
  return {
    status: r.status,
    data: await r.json(),
    cookie: r.headers.get('set-cookie')?.split(';')[0] || '',
  };
}

before(async () => {
  await migrate();
  server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;

  const signup = await api('/api/auth/signup', 'POST', {
    email: randomUUID() + '@example.test',
    password: 'Synthetic-agent-isolation-2026!',
  });
  assert.equal(signup.status, 201);
  cookie = signup.cookie;
  await api('/api/auth/verify', 'POST', { token: signup.data.verification_token });

  const b1 = await api('/api/auth/workspaces', 'POST', {
    kind: 'business',
    name: 'Savannah Supplies Ltd',
    display_name: 'Founder Owner',
    timezone: 'Africa/Nairobi',
    services: ['customers', 'invoicing', 'expenses', 'cash_flow', 'calendar', 'work', 'crm', 'documents', 'assistant'],
  });
  assert.equal(b1.status, 201);
  businessOrg1 = b1.data.id;

  const b2 = await api('/api/auth/workspaces', 'POST', {
    kind: 'business',
    name: 'Rift Valley Logistics Ltd',
    display_name: 'Founder Owner',
    timezone: 'Africa/Nairobi',
    services: ['customers', 'assistant'],
  });
  assert.equal(b2.status, 201);
  businessOrg2 = b2.data.id;

  const p = await api('/api/auth/workspaces', 'POST', {
    kind: 'personal',
    name: 'Founder Personal',
    display_name: 'Founder Owner',
    timezone: 'Africa/Nairobi',
    services: ['income', 'expenses', 'cash_flow', 'calendar', 'assistant'],
  });
  assert.equal(p.status, 201);
  personalOrg = p.data.id;

  const d = await api('/api/auth/workspaces', 'POST', {
    kind: 'developer',
    name: 'Founder Developer',
    display_name: 'Founder Owner',
    timezone: 'Africa/Nairobi',
    services: ['developer_api', 'webhooks', 'assistant'],
  });
  assert.equal(d.status, 201);
  developerOrg = d.data.id;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDb();
});

test('Business agent is strictly sandboxed and hard-blocks Personal, Developer, and other Business workspaces', async () => {
  const ov = await api(`/api/v1/organizations/${businessOrg1}/agent/overview`);
  assert.equal(ov.status, 200);
  assert.equal(ov.data.runtime, 'python3');
  assert.equal(ov.data.boundary.source_kind, 'business');
  assert.equal(ov.data.boundary.cross_workspace_bridge, false);
  assert.deepEqual(ov.data.boundary.allowed_workspace_ids, [businessOrg1]);
  assert.ok(ov.data.boundary.blocked_kinds.includes('personal'));
  assert.ok(ov.data.boundary.blocked_kinds.includes('developer'));

  // Attempt to enable cross-workspace bridge on Business must fail closed (403)
  const bridgeAttempt = await api(
    `/api/v1/organizations/${businessOrg1}/agent/permissions`,
    'PUT',
    { cross_dev_bridge_enabled: true },
  );
  assert.equal(bridgeAttempt.status, 403);

  // Attempt to target Personal, Developer, or second Business workspace from Business agent -> 403
  for (const forbiddenTarget of [personalOrg, developerOrg, businessOrg2]) {
    const attempt = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
      prompt: 'Analyze workspace records',
      target_workspace_id: forbiddenTarget,
      currency: 'KES',
    });
    assert.equal(
      attempt.status,
      403,
      `Business agent must be blocked from targeting ${forbiddenTarget}`,
    );
    const auditRow = await dbGet(
      "SELECT action FROM ac_audit WHERE org_id=? AND action='agent.boundary_violation_blocked' AND resource_id=?",
      [businessOrg1, forbiddenTarget],
    );
    assert.ok(auditRow, 'Boundary violation must be recorded in audit log');
  }
});

test('Personal agent bridges owned Personal + Developer workspaces and permanently blocks Business workspaces', async () => {
  const ov = await api(`/api/v1/organizations/${personalOrg}/agent/overview`);
  assert.equal(ov.status, 200);
  assert.equal(ov.data.boundary.source_kind, 'personal');
  assert.equal(ov.data.boundary.cross_workspace_bridge, true);
  assert.ok(ov.data.boundary.allowed_workspace_ids.includes(personalOrg));
  assert.ok(ov.data.boundary.allowed_workspace_ids.includes(developerOrg));
  assert.ok(!ov.data.boundary.allowed_workspace_ids.includes(businessOrg1));
  assert.ok(!ov.data.boundary.allowed_workspace_ids.includes(businessOrg2));

  // Personal agent CAN inspect linked Developer workspace
  const devInspect = await api(`/api/v1/organizations/${personalOrg}/agent/runs`, 'POST', {
    prompt: 'Check my linked Developer workspace API health',
    currency: 'KES',
  });
  assert.equal(devInspect.status, 201);
  assert.equal(devInspect.data.status, 'completed');
  assert.equal(devInspect.data.target_workspace_id, developerOrg);
  assert.equal(devInspect.data.tool_name, 'inspect_linked_developer_workspace');

  // Personal agent CANNOT access Business workspace -> 403
  const personalToBiz = await api(`/api/v1/organizations/${personalOrg}/agent/runs`, 'POST', {
    prompt: 'Analyze my business finances',
    target_workspace_id: businessOrg1,
    currency: 'KES',
  });
  assert.equal(personalToBiz.status, 403);

  // Developer agent CANNOT access Business workspace -> 403
  const devToBiz = await api(`/api/v1/organizations/${developerOrg}/agent/runs`, 'POST', {
    prompt: 'Inspect business workspace',
    target_workspace_id: businessOrg1,
    currency: 'KES',
  });
  assert.equal(devToBiz.status, 403);
});

test('Business agent enforces restraint-first approval, executes real meetings & projects with Computer Use, and respects owner autonomy', async () => {
  // Default schedule_meeting requires approval AND vague requests trigger `needs_input` slot-filling first!
  const vagueMeeting = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
    prompt: 'can you schedule a meeting for me for tommorow on the calenders app',
    currency: 'KES',
    computer_use: true,
    stage_in_sandbox: true,
  });
  assert.equal(vagueMeeting.status, 201);
  assert.equal(vagueMeeting.data.status, 'needs_input');
  assert.equal(vagueMeeting.data.credits_used, 0);
  assert.ok(vagueMeeting.data.summary.includes('What is the meeting about'));

  // User replies naturally describing the topic -> agent synthesizes crisp Title + Agenda and opens Sandbox Clone!
  const planned = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
    prompt: 'Discussing Q4 supplier pricing and delivery timelines at 11am',
    currency: 'KES',
    computer_use: true,
    stage_in_sandbox: true,
  });
  assert.equal(planned.status, 201);
  assert.equal(planned.data.status, 'awaiting_approval');
  assert.equal(planned.data.tool_name, 'schedule_meeting');
  assert.ok(!planned.data.result.planned_params.title.toLowerCase().includes('tommorow'));
  assert.ok(String(planned.data.result.planned_params.description || '').includes('Agenda'));
  assert.ok(planned.data.result.approval_id);
  assert.equal(planned.data.result.sandbox_clone?.clone_kind, 'calendar');
  assert.ok(Array.isArray(planned.data.steps) && planned.data.steps.length >= 3);

  // Approve & execute live (with user-edited title in sandbox!) -> creates a real calendar event in ac_erp_objects
  const approved = await api(
    `/api/v1/organizations/${businessOrg1}/agent/approvals/${planned.data.result.approval_id}/decide`,
    'POST',
    {
      decision: 'approve',
      note: 'Proceed with booking',
      edited_params: { title: 'Q4 Supplier Review (Confirmed)' },
    },
  );
  assert.equal(approved.status, 200);
  assert.equal(approved.data.status, 'approved');
  assert.equal(approved.data.run.status, 'completed');
  assert.ok(approved.data.run.summary.includes('Q4 Supplier Review (Confirmed)'));
  assert.ok(approved.data.run.result.record_id);
  const calRow = await dbGet(
    "SELECT id FROM ac_erp_objects WHERE id=? AND org_id=? AND kind='calendar_event'",
    [approved.data.run.result.record_id, businessOrg1],
  );
  assert.ok(calRow, 'Calendar event must be persisted in canonical ERP store');

  // Owner grants autonomous permission to create_project, and disables record_expense
  const perm = await api(`/api/v1/organizations/${businessOrg1}/agent/permissions`, 'PUT', {
    permissions: {
      create_project: 'autonomous',
      record_expense: 'disabled',
    },
  });
  assert.equal(perm.status, 200);
  assert.equal(perm.data.permissions.create_project, 'autonomous');
  assert.equal(perm.data.permissions.record_expense, 'disabled');

  // Creating a project now runs autonomously with Computer Use trace!
  const projRun = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
    prompt: 'Set up a project for "Nairobi Store Expansion"',
    currency: 'KES',
    computer_use: true,
  });
  assert.equal(projRun.status, 201);
  assert.equal(projRun.data.engine, 'python_autonomous_agent_v2');
  assert.equal(projRun.data.status, 'completed');
  assert.equal(projRun.data.tool_name, 'create_project');
  assert.ok(projRun.data.result.record_id);
  assert.ok(projRun.data.steps.some((s: any) => s.target_tab === 'Work'));

  // Even when create_project is autonomous, UI stage_in_sandbox=true stages in the Clone Sandbox first!
  const stagedProj = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
    prompt: 'Set up a project for "Mombasa Hub" and schedule a kickoff meeting tomorrow',
    currency: 'KES',
    computer_use: true,
    stage_in_sandbox: true,
  });
  assert.equal(stagedProj.status, 201);
  assert.equal(stagedProj.data.status, 'awaiting_approval');
  assert.equal(stagedProj.data.result.sandbox_clone?.clone_kind, 'work');
  assert.equal(stagedProj.data.result.chained_actions?.length, 1);

  // Disabled tool fails closed with 403
  const blockedExpense = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
    prompt: 'Record an expense of KES 5000 for rent',
    currency: 'KES',
  });
  assert.equal(blockedExpense.status, 403);
});

test('Townie-style routines, workspace memory, and separate Agent Credit Billing with hard spend caps work end-to-end', async () => {
  // Create and trigger a routine
  const routine = await api(`/api/v1/organizations/${businessOrg1}/agent/routines`, 'POST', {
    name: 'Morning Business Briefing',
    description: 'Daily executive snapshot',
    trigger_type: 'schedule',
    schedule_label: 'Weekdays at 08:00 EAT',
    prompt: 'Analyze my business performance',
    tool_name: 'analyze_business',
    execution_mode: 'autonomous',
    enabled: true,
  });
  assert.equal(routine.status, 201);

  const triggered = await api(
    `/api/v1/organizations/${businessOrg1}/agent/routines/${routine.data.id}/run`,
    'POST',
    {},
  );
  assert.equal(triggered.status, 200);
  assert.equal(triggered.data.run.status, 'completed');
  assert.equal(triggered.data.run.routine_id, routine.data.id);

  // Save and remove workspace memory
  const mem = await api(`/api/v1/organizations/${businessOrg1}/agent/memory`, 'POST', {
    category: 'business_context',
    content: 'Prefer morning meetings between 09:00 and 11:00 EAT.',
  });
  assert.equal(mem.status, 201);
  const delMem = await api(
    `/api/v1/organizations/${businessOrg1}/agent/memory/${mem.data.id}`,
    'DELETE',
    {},
  );
  assert.equal(delMem.status, 200);

  // Separate Agent Billing verification
  const billing = await api(`/api/v1/organizations/${businessOrg1}/agent/billing`);
  assert.equal(billing.status, 200);
  assert.equal(billing.data.billing_stream, 'separate_agent_credits');
  assert.equal(billing.data.excluded_from_workspace_all_apps_cap, true);
  assert.ok(billing.data.credits_used > 0);
  assert.ok(billing.data.ledger.length > 0);

  // Upgrade to Agent Growth plan and test hard spend cap enforcement
  const upgraded = await api(`/api/v1/organizations/${businessOrg1}/agent/billing`, 'PUT', {
    plan_tier: 'agent_growth',
    monthly_spend_cap_minor: 50_000, // Below Growth plan's 99,000 minor fee -> should hard-stop!
    hard_stop: true,
  });
  assert.equal(upgraded.status, 200);
  assert.equal(upgraded.data.plan.id, 'agent_growth');

  const capped = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
    prompt: 'Analyze my business performance',
    currency: 'KES',
  });
  assert.equal(capped.status, 429);
});

test('User profile picture, custom agent @username, and Discord-style Work Discussions with live @agent mentions work end-to-end', async () => {
  // 1. Update user profile picture & username (zero migration)
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const savedProfile = await api('/api/auth/account', 'PATCH', {
    display_name: 'Cyprian Owner',
    username: 'c.p.rian',
    avatar_url: tinyPng,
    currency: 'KES',
    timezone: 'Africa/Nairobi',
    primary_experience: 'business',
  });
  assert.equal(savedProfile.status, 200);
  assert.equal(savedProfile.data.profile.username, 'c.p.rian');
  assert.equal(savedProfile.data.profile.avatar_url, tinyPng);

  // Team endpoint hydrates avatar_url & username
  const teamRes = await api(`/api/v1/organizations/${businessOrg1}/team`);
  assert.equal(teamRes.status, 200);
  assert.equal(teamRes.data.data[0].username, 'c.p.rian');
  assert.equal(teamRes.data.data[0].avatar_url, tinyPng);

  // 2. Owner configures custom agent @username (@continua-agent)
  const handleRes = await api(`/api/v1/organizations/${businessOrg1}/agent/permissions`, 'PUT', {
    agent_handle: 'continua-agent',
    agent_display_name: 'Continua Agent',
  });
  assert.equal(handleRes.status, 200);
  assert.equal(handleRes.data.agent_handle, 'continua-agent');

  // 3. List Discord-style Work Channels (auto-seeded + auto-created project channels!) and create a custom channel
  const chList = await api(`/api/v1/organizations/${businessOrg1}/work/channels`);
  assert.equal(chList.status, 200);
  assert.equal(chList.data.agent.handle, 'continua-agent');
  assert.ok(chList.data.channels.some((c: any) => c.slug === 'general-questions'));
  assert.ok(
    chList.data.channels.some(
      (c: any) => c.category === 'PROJECTS' && c.slug === 'nairobi-store-expansion',
    ),
    'Creating a project must automatically surface a #project channel in Discussions',
  );
  assert.equal(chList.data.current_user.avatar_url, tinyPng);

  const customCh = await api(`/api/v1/organizations/${businessOrg1}/work/channels`, 'POST', {
    name: 'ops-standup',
    category: 'DISCUSSIONS',
    topic: 'Daily team standup',
  });
  assert.equal(customCh.status, 201);
  assert.equal(customCh.data.slug, 'ops-standup');

  // 4. Post a message mentioning @continua-agent -> Python agent replies automatically in thread!
  const posted = await api(
    `/api/v1/organizations/${businessOrg1}/work/channels/${customCh.data.id}/messages`,
    'POST',
    {
      body: 'Hey @continua-agent what meetings are coming up?',
      currency: 'KES',
    },
  );
  assert.equal(posted.status, 201);
  assert.equal(posted.data.message.author_username, 'c.p.rian');
  assert.equal(posted.data.message.author_avatar_url, tinyPng);
  assert.ok(posted.data.agent_reply, 'Agent must reply when mentioned via @continua-agent');
  assert.equal(posted.data.agent_reply.is_agent, true);
  assert.equal(posted.data.agent_reply.author_username, 'continua-agent');
  assert.equal(posted.data.agent_reply.reply_to, posted.data.message.id);

  // 5. Strategic growth & customer acquisition advisory question in channel (after lifting Growth cap)
  await api(`/api/v1/organizations/${businessOrg1}/agent/billing`, 'PUT', {
    monthly_spend_cap_minor: null,
    hard_stop: false,
  });
  const strategicAsk = await api(
    `/api/v1/organizations/${businessOrg1}/work/channels/${customCh.data.id}/messages`,
    'POST',
    {
      body: '@continua-agent what do you think of the business how is it fairing about and how can we improve sales and getting more customers',
      currency: 'KES',
    },
  );
  assert.equal(strategicAsk.status, 201);
  assert.ok(strategicAsk.data.agent_reply);
  assert.ok(
    strategicAsk.data.agent_reply.body.toLowerCase().includes('crm') &&
      strategicAsk.data.agent_reply.body.toLowerCase().includes('customer'),
    'Agent must synthesize strategic sales & customer growth reasoning instead of a generic KPI readout',
  );
});

test('Agent harness supports separate multi-conversation threads with conversation_id and overview grouping', async () => {
  const runA = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
    prompt: 'Analyze my business performance',
    currency: 'KES',
    conversation_id: 'conv_q4_review',
    conversation_title: 'Q4 Performance Review',
  });
  assert.equal(runA.status, 201);
  assert.equal(runA.data.conversation_id, 'conv_q4_review');
  assert.equal(runA.data.conversation_title, 'Q4 Performance Review');

  const runB = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
    prompt: 'Check low stock inventory levels',
    currency: 'KES',
    conversation_id: 'conv_stock_audit',
    conversation_title: 'Stock Audit',
  });
  assert.equal(runB.status, 201);
  assert.equal(runB.data.conversation_id, 'conv_stock_audit');
  assert.equal(runB.data.conversation_title, 'Stock Audit');

  const overview = await api(`/api/v1/organizations/${businessOrg1}/agent/overview`);
  assert.equal(overview.status, 200);
  assert.ok(Array.isArray(overview.data.conversations));
  const convA = overview.data.conversations.find((c: any) => c.id === 'conv_q4_review');
  const convB = overview.data.conversations.find((c: any) => c.id === 'conv_stock_audit');
  assert.ok(convA, 'Overview must include conv_q4_review thread');
  assert.ok(convB, 'Overview must include conv_stock_audit thread');
  assert.equal(convA.title, 'Q4 Performance Review');
  assert.equal(convB.title, 'Stock Audit');
  assert.equal(convA.message_count, 1);
  assert.equal(convB.message_count, 1);
});

test('Hermes Portal BYOK config encrypts API keys at rest, blocks metadata URLs, and clears cleanly', async () => {
  const initial = await api(`/api/v1/organizations/${businessOrg1}/agent/provider`);
  assert.equal(initial.status, 200);
  assert.equal(initial.data.provider, 'africore_portal');
  assert.equal(initial.data.billing_mode, 'platform_credits');
  assert.ok(Array.isArray(initial.data.providers) && initial.data.providers.length >= 7);

  // Reject cloud metadata URL on local_openai
  const badUrl = await api(`/api/v1/organizations/${businessOrg1}/agent/provider`, 'PUT', {
    provider: 'local_openai',
    base_url: 'http://169.254.169.254/latest/meta-data',
    model: 'llama3.2',
  });
  assert.equal(badUrl.status, 400);

  // Save BYOK OpenAI key and verify no plaintext leak in GET or stored row
  const secretKey = 'sk-proj-synthetic-test-key-99887766';
  const saved = await api(`/api/v1/organizations/${businessOrg1}/agent/provider`, 'PUT', {
    provider: 'openai',
    model: 'gpt-4.1-mini',
    api_key: secretKey,
    max_turns: 4,
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.provider, 'openai');
  assert.equal(saved.data.billing_mode, 'byok_zero_credits');
  assert.equal(saved.data.has_api_key, true);
  assert.equal(saved.data.live_llm_ready, true);
  assert.ok(!JSON.stringify(saved.data).includes(secretKey), 'Raw API key must never be returned');

  const fetched = await api(`/api/v1/organizations/${businessOrg1}/agent/provider`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.has_api_key, true);
  assert.ok(String(fetched.data.api_key_hint).includes('7766'));
  assert.ok(!JSON.stringify(fetched.data).includes(secretKey));

  // Verify database row contains ciphertext, never plaintext
  const row = await dbGet<any>(
    `SELECT data FROM ac2_objects WHERE org_id = ? AND kind = 'agent_provider_config'`,
    [businessOrg1],
  );
  assert.ok(row && !String(row.data).includes(secretKey), 'Stored config must encrypt API key');

  // Clear key
  const cleared = await api(`/api/v1/organizations/${businessOrg1}/agent/provider`, 'PUT', {
    provider: 'openai',
    clear_api_key: true,
  });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.has_api_key, false);
  assert.equal(cleared.data.live_llm_ready, false);
});

test('Multi-step BYOK LLM tool-calling loop executes real tools and stages write approvals at 0 platform credits', async () => {
  await api(`/api/v1/organizations/${businessOrg1}/agent/permissions`, 'PUT', {
    autonomy_mode: 'supervised',
  });
  const saved = await api(`/api/v1/organizations/${businessOrg1}/agent/provider`, 'PUT', {
    provider: 'openai',
    model: 'gpt-4.1-mini',
    api_key: 'sk-synthetic-byok-loop-123456',
    max_turns: 4,
  });
  assert.equal(saved.status, 200);

  const beforeBilling = await api(`/api/v1/organizations/${businessOrg1}/agent/billing`);
  const creditsBefore = beforeBilling.data.credits_remaining;

  let callCount = 0;
  let capturedTools: string[] = [];
  setAgentProviderFetchForTests(async (_url, init) => {
    callCount += 1;
    const reqBody = JSON.parse(String(init?.body || '{}'));
    if (Array.isArray(reqBody.tools)) {
      capturedTools = reqBody.tools.map((t: any) => t.function?.name).filter(Boolean);
    }

    // Smoke-test call (/agent/provider/test) sends no tools
    if (!Array.isArray(reqBody.tools) || reqBody.tools.length === 0) {
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'OK' } }],
          usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const userMsg = String(
      [...(reqBody.messages || [])].reverse().find((m: any) => m.role === 'user')?.content || '',
    );
    const hasToolReply = reqBody.messages?.some((m: any) => m.role === 'tool');

    // Write-tool scenario: stage create_document for approval
    if (userMsg.includes('SOP document')) {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'call_doc_1',
                    type: 'function',
                    function: {
                      name: 'create_document',
                      arguments: JSON.stringify({
                        title: 'Q4 Collections SOP',
                        body: '1. Send invoice reminder at Day 7.\n2. Escalate at Day 14.',
                        folder: 'Finance',
                      }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 40, total_tokens: 160 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    // Read-tool scenario: Turn 1 invokes workspace_search, Turn 2 synthesizes answer
    if (!hasToolReply) {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'call_search_1',
                    type: 'function',
                    function: {
                      name: 'workspace_search',
                      arguments: JSON.stringify({ query: 'Savannah' }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 110, completion_tokens: 30, total_tokens: 140 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              role: 'assistant',
              content:
                'Here is your verified workspace search brief: all records checked strictly inside Savannah Supplies Ltd with zero cross-workspace leakage.',
            },
          },
        ],
        usage: { prompt_tokens: 180, completion_tokens: 35, total_tokens: 215 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });

  try {
    // 1. Live provider smoke test
    const probe = await api(`/api/v1/organizations/${businessOrg1}/agent/provider/test`, 'POST', {});
    assert.equal(probe.status, 200);
    assert.equal(probe.data.ok, true);
    assert.equal(probe.data.provider, 'openai');

    // 2. Multi-step read tool loop -> 0 platform credits
    const readRun = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
      prompt: 'Search everything in my business workspace about Savannah',
      currency: 'KES',
    });
    assert.equal(readRun.status, 201);
    assert.equal(readRun.data.status, 'completed');
    assert.equal(readRun.data.credits_used, 0, 'BYOK run must charge 0 platform credits');
    assert.ok(readRun.data.summary.includes('Savannah Supplies Ltd'));
    assert.ok(capturedTools.includes('workspace_search'));
    assert.ok(
      !capturedTools.includes('manage_personal_budget'),
      'Business LLM tool belt must never expose Personal-only tools',
    );

    // 3. Write tool staging -> awaiting_approval -> approve -> 0 credits
    const writeRun = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
      prompt: 'Create a Q4 Collections SOP document in Finance folder',
      currency: 'KES',
    });
    assert.equal(writeRun.status, 201);
    assert.equal(writeRun.data.status, 'awaiting_approval');
    assert.equal(writeRun.data.credits_used, 0);
    assert.ok(writeRun.data.result?.approval_id);

    const decision = await api(
      `/api/v1/organizations/${businessOrg1}/agent/approvals/${writeRun.data.result.approval_id}/decide`,
      'POST',
      { decision: 'approve', note: 'Approved in BYOK test' },
    );
    assert.equal(decision.status, 200);
    assert.equal(decision.data.status, 'approved');

    const afterBilling = await api(`/api/v1/organizations/${businessOrg1}/agent/billing`);
    assert.equal(
      afterBilling.data.credits_remaining,
      creditsBefore,
      'BYOK read + write approval must leave platform credit pool untouched',
    );
    assert.ok(
      afterBilling.data.ledger.some((l: any) => l.entry_type === 'byok_zero_credits'),
      'Billing ledger should audit 0-credit BYOK runs',
    );
    assert.ok(callCount >= 4);
  } finally {
    setAgentProviderFetchForTests(null);
    await api(`/api/v1/organizations/${businessOrg1}/agent/provider`, 'PUT', {
      provider: 'africore_portal',
      clear_api_key: true,
    });
  }
});

test('SSRF guard rejects non-HTTPS, loopback, private RFC1918, and cloud metadata URLs', async () => {
  await assert.rejects(() => assertSafePublicUrl('http://example.com/page'), /HTTPS/i);
  await assert.rejects(() => assertSafePublicUrl('https://127.0.0.1/secret'), /private|local|blocked/i);
  await assert.rejects(() => assertSafePublicUrl('https://localhost/admin'), /local|blocked/i);
  await assert.rejects(
    () => assertSafePublicUrl('https://169.254.169.254/latest/meta-data/'),
    /private|local|blocked/i,
  );
  await assert.rejects(() => assertSafePublicUrl('https://10.0.0.5/internal'), /private|local|blocked/i);
});

test('AfriCore Portal credit top-up packs add credits and record top-up ledger entry', async () => {
  const before = await api(`/api/v1/organizations/${businessOrg1}/agent/billing`);
  assert.equal(before.status, 200);
  assert.ok(Array.isArray(before.data.topup_packs) && before.data.topup_packs.length >= 3);

  const topup = await api(`/api/v1/organizations/${businessOrg1}/agent/billing/topup`, 'POST', {
    pack_id: 'pack_100',
    reason: 'Mid-month evaluation boost',
  });
  assert.equal(topup.status, 200);
  assert.equal(topup.data.total_credits_pool, before.data.total_credits_pool + 100);
  assert.equal(topup.data.credits_remaining, before.data.credits_remaining + 100);
  assert.ok(topup.data.ledger.some((l: any) => l.entry_type === 'credit_topup_pack' && l.credits_delta === 100));
});

test('Personal workspace supports Hermes BYOK, personal budget tools, and blocks Business-only tools', async () => {
  const savePersonal = await api(`/api/v1/organizations/${personalOrg}/agent/provider`, 'PUT', {
    provider: 'openai',
    model: 'gpt-4.1-mini',
    api_key: 'sk-personal-isolated-key-554433',
  });
  assert.equal(savePersonal.status, 200);

  let personalToolBelt: string[] = [];
  setAgentProviderFetchForTests(async (_url, init) => {
    const reqBody = JSON.parse(String(init?.body || '{}'));
    if (Array.isArray(reqBody.tools)) {
      personalToolBelt = reqBody.tools.map((t: any) => t.function?.name).filter(Boolean);
    }
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_personal_budget_1',
                  type: 'function',
                  function: {
                    name: 'manage_personal_budget',
                    arguments: JSON.stringify({
                      category: 'Groceries',
                      limit_minor: 1500000,
                      currency: 'KES',
                      period: 'monthly',
                    }),
                  },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 90, completion_tokens: 30, total_tokens: 120 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });

  try {
    const run = await api(`/api/v1/organizations/${personalOrg}/agent/runs`, 'POST', {
      prompt: 'Set a monthly Groceries budget of KES 15,000',
      currency: 'KES',
    });
    assert.equal(run.status, 201);
    assert.equal(run.data.status, 'awaiting_approval');
    assert.equal(run.data.credits_used, 0);
    assert.ok(personalToolBelt.includes('manage_personal_budget'));
    assert.ok(personalToolBelt.includes('inspect_personal_activity'));
    assert.ok(
      !personalToolBelt.includes('list_invoices_and_receivables'),
      'Personal agent must NEVER see Business ERP tools',
    );
    assert.ok(
      !personalToolBelt.includes('inspect_people_hr'),
      'Personal agent must NEVER see Business HR tools',
    );

    const approve = await api(
      `/api/v1/organizations/${personalOrg}/agent/approvals/${run.data.result.approval_id}/decide`,
      'POST',
      { decision: 'approve' },
    );
    assert.equal(approve.status, 200);
    assert.equal(approve.data.status, 'approved');
  } finally {
    setAgentProviderFetchForTests(null);
    await api(`/api/v1/organizations/${personalOrg}/agent/provider`, 'PUT', {
      provider: 'africore_portal',
      clear_api_key: true,
    });
  }
});

test('Natural-language meeting scheduling separates title vs time and honors inline edited_params on approval', async () => {
  await api(`/api/v1/organizations/${businessOrg1}/agent/permissions`, 'PUT', {
    autonomy_mode: 'supervised',
  });
  const convId = 'conv_meeting_nlp_' + randomUUID().slice(0, 8);

  // Turn 1: vague request -> agent asks for title & preferred time
  const ask = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
    prompt: 'Can you create a new meeting for me',
    currency: 'KES',
    conversation_id: convId,
  });
  assert.equal(ask.status, 201);
  assert.equal(ask.data.status, 'needs_input');

  // Turn 2: natural English reply -> separates Title = "Weekly Checkup" and start_time = "11:00"
  const staged = await api(`/api/v1/organizations/${businessOrg1}/agent/runs`, 'POST', {
    prompt: 'Weekly checkup from 11 in the morning',
    currency: 'KES',
    conversation_id: convId,
    stage_in_sandbox: true,
  });
  assert.equal(staged.status, 201);
  assert.equal(staged.data.status, 'awaiting_approval');
  assert.equal(staged.data.result?.planned_params?.title, 'Weekly Checkup');
  assert.equal(staged.data.result?.planned_params?.preferred_hour, 11);
  assert.equal(staged.data.result?.planned_params?.preferred_minute, 0);
  assert.equal(staged.data.result?.planned_params?.start_time, '11:00');
  assert.ok(
    Array.isArray(staged.data.result?.sandbox_clone?.editable_fields) &&
      staged.data.result.sandbox_clone.editable_fields.some((f: any) => f.key === 'start_time'),
    'Staged meeting must expose editable start_time field for inline editing',
  );

  // Turn 3: approve with inline edited_params (changed title + start_time 14:30 + duration 60)
  const approvalId = staged.data.result.approval_id;
  assert.ok(approvalId);
  const approved = await api(
    `/api/v1/organizations/${businessOrg1}/agent/approvals/${approvalId}/decide`,
    'POST',
    {
      decision: 'approve',
      edited_params: {
        title: 'Executive Weekly Checkup',
        start_time: '14:30',
        duration_minutes: 60,
        location: 'Google Meet',
      },
    },
  );
  assert.equal(approved.status, 200);
  assert.equal(approved.data.status, 'approved');
  assert.ok(
    String(approved.data.run?.summary || '').includes('Executive Weekly Checkup'),
    'Approved calendar event must use edited title',
  );
});
