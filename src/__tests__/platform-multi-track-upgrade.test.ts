import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { configureTestEnv } from './helpers';
configureTestEnv('platform-multi-track-upgrade');
import { migrate, closeDb } from '../db';
import { createApp } from '../app';

let server: any, base: string, org: string, cookie: string;

async function api(path: string, method = 'GET', body?: any, key = randomUUID(), extraHeaders: Record<string, string> = {}) {
  const r = await fetch(base + path, {
    method,
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: r.status,
    data: await r.json().catch(() => ({})),
    cookie: r.headers.get('set-cookie')?.split(';')[0] || '',
  };
}

before(async () => {
  await migrate();
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + (server.address() as any).port;
  const s = await api('/api/auth/signup', 'POST', {
    email: randomUUID() + '@example.test',
    password: 'Synthetic-multi-track-2026!',
  });
  cookie = s.cookie;
  await api('/api/auth/verify', 'POST', { token: s.data.verification_token });
  // Deliberately omit 'work' service to verify Team Chat works independently of Work app installation
  const ws = await api('/api/auth/workspaces', 'POST', {
    kind: 'business',
    name: 'AfriCore Multi-Track Upgrade Ltd',
    display_name: 'Upgrade Owner',
    services: ['customers', 'invoicing', 'payments', 'cash_flow', 'orders'],
  });
  assert.equal(ws.status, 201, JSON.stringify(ws.data));
  org = ws.data.id;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await closeDb();
});

test('Workspace Database Manager supports overview, snapshots, portable export, clone, routing guard, and sandbox reset', async () => {
  const root = `/api/v1/organizations/${org}/database`;

  const ov = await api(`${root}/overview`);
  assert.equal(ov.status, 200, JSON.stringify(ov.data));
  assert.ok(['shared_neon_rls', 'sqlite_local', 'dedicated_postgres'].includes(ov.data.isolation_mode));
  assert.ok(ov.data.counts && typeof ov.data.counts.records === 'number');

  const snap = await api(`${root}/snapshots`, 'POST', { label: 'Pre-launch backup' });
  assert.equal(snap.status, 201, JSON.stringify(snap.data));
  assert.equal(snap.data.label, 'Pre-launch backup');

  const exp = await api(`${root}/export`);
  assert.equal(exp.status, 200, JSON.stringify(exp.data));
  assert.equal(exp.data.workspace?.id || exp.data.organization?.id, org);

  const cloned = await api(`${root}/clone`, 'POST', {
    name: 'AfriCore Cloned Staging Workspace',
    include_products: true,
    include_customers: true,
  });
  assert.equal(cloned.status, 201, JSON.stringify(cloned.data));
  const clonedOrgId = cloned.data.cloned_workspace_id;
  assert.ok(clonedOrgId, JSON.stringify(cloned.data));
  assert.notEqual(clonedOrgId, org);

  const routingDenied = await api(`${root}/routing`, 'PUT', {
    db_alias: 'ac_custom_neon',
    backup_retention_days: 30,
    dedicated_dsn: 'postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/db?sslmode=verify-full',
  });
  assert.equal(routingDenied.status, 403);

  const badReset = await api(`${root}/sandbox-reset`, 'POST', { confirm_phrase: 'WRONG' });
  assert.equal(badReset.status, 400);

  const okReset = await api(`${root}/sandbox-reset`, 'POST', {
    confirm_phrase: 'RESET SANDBOX',
    keep_catalog: true,
  });
  assert.equal(okReset.status, 200, JSON.stringify(okReset.data));
  assert.equal(okReset.data.environment, 'sandbox');
});

test('AfriCore Pay Tinker-style orchestration: BYOP connectors, failover retry, partial refund reversal, offerings/entitlements, cost calculator, public pay link, and signed PSP webhook', async () => {
  const root = `/api/v1/organizations/${org}/pay`;

  // 1. Connect Stripe BYOP credentials
  const webhookSecret = 'whsec_test_tinker_style_secret_2026';
  const conn = await api(`${root}/connectors`, 'POST', {
    provider: 'stripe',
    label: 'Primary Stripe Sandbox',
    mode: 'own_provider',
    currencies: ['USD', 'KES'],
    credentials: {
      publishable_key: 'pk_test_1234567890',
      secret_key: 'sk_test_supersecretvalue',
      webhook_secret: webhookSecret,
    },
    enabled: true,
  });
  assert.equal(conn.status, 201, JSON.stringify(conn.data));
  assert.equal(conn.data.provider, 'stripe');
  assert.ok(!JSON.stringify(conn.data).includes('sk_test_supersecretvalue'), 'Secret key must never be returned in plaintext');

  // 2. Create routing rule
  const rule = await api(`${root}/routing-rules`, 'POST', {
    name: 'Prefer Stripe for USD',
    currency: 'USD',
    primary_rail: 'stripe',
    failover_rails: ['apple_pay', 'paypal', 'card_3ds'],
    enabled: true,
  });
  assert.equal(rule.status, 201, JSON.stringify(rule.data));

  // 3. Create intent -> fail -> failover_retry -> succeed -> partial refund
  const intent = await api(`${root}/intents`, 'POST', {
    amount_minor: 50000,
    currency: 'USD',
    description: 'Annual SaaS Subscription',
    payer_ref: 'buyer@example.test',
  });
  assert.equal(intent.status, 201, JSON.stringify(intent.data));
  assert.equal(intent.data.rail, 'stripe');
  assert.ok(Array.isArray(intent.data.failover_chain) && intent.data.failover_chain.length >= 1);

  const failed = await api(`${root}/intents/${intent.data.id}/simulate`, 'POST', { action: 'fail' });
  assert.equal(failed.status, 200);
  assert.equal(failed.data.status, 'failed');

  const retried = await api(`${root}/intents/${intent.data.id}/simulate`, 'POST', { action: 'failover_retry' });
  assert.equal(retried.status, 200, JSON.stringify(retried.data));
  assert.equal(retried.data.status, 'requires_action');
  assert.notEqual(retried.data.rail, 'stripe');

  const succeeded = await api(`${root}/intents/${intent.data.id}/simulate`, 'POST', { action: 'succeed' });
  assert.equal(succeeded.status, 200);
  assert.equal(succeeded.data.status, 'succeeded');

  const refunded = await api(`${root}/intents/${intent.data.id}/simulate`, 'POST', {
    action: 'refund',
    amount_minor: 20000,
    note: 'Partial courtesy refund',
  });
  assert.equal(refunded.status, 200, JSON.stringify(refunded.data));
  assert.equal(refunded.data.refunded_minor, 20000);

  // 4. Offerings + Entitlements lookup
  const offering = await api(`${root}/offerings`, 'POST', {
    code: 'pro_suite',
    name: 'Pro Business Suite',
    entitlement_key: 'analytics_pro',
    currency: 'USD',
    packages: [{ id: 'monthly', label: 'Monthly', interval: 'monthly', amount_minor: 2900, trial_days: 0 }],
    enabled: true,
  });
  assert.equal(offering.status, 201, JSON.stringify(offering.data));

  const granted = await api(`${root}/entitlements`, 'POST', {
    customer_ref: 'buyer@example.test',
    offering_code: 'pro_suite',
    entitlement_key: 'analytics_pro',
    source: 'manual_grant',
  });
  assert.equal(granted.status, 201, JSON.stringify(granted.data));

  const check = await api(`${root}/customers/${encodeURIComponent('buyer@example.test')}/entitlements`);
  assert.equal(check.status, 200, JSON.stringify(check.data));
  const activeKeys = check.data.active_entitlements || check.data.entitlements?.map((e: any) => e.entitlement_key) || [];
  assert.ok(activeKeys.includes('analytics_pro'), JSON.stringify(check.data));

  // 5. Renewal recovery
  const ren = await api(`${root}/renewals`, 'POST', {
    customer_ref: 'buyer-ke@example.test',
    customer_name: 'Amina Hassan',
    phone: '+254712345678',
    amount_minor: 150000,
    currency: 'KES',
    rail: 'mpesa_stk',
    plan_label: 'SME Monthly Plan',
  });
  assert.equal(ren.status, 201, JSON.stringify(ren.data));
  const adv = await api(`${root}/renewals/${ren.data.id}/action`, 'POST', { action: 'send_prompt' });
  assert.equal(adv.status, 200, JSON.stringify(adv.data));
  assert.equal(adv.data.attempts_sent, 1);

  // 6. Monthly cost calculator
  const calc = await api(`${root}/cost-estimate`, 'POST', {
    monthly_volume_minor: 10000000,
    transaction_count: 40,
    currency: 'KES',
  });
  assert.equal(calc.status, 200, JSON.stringify(calc.data));
  assert.ok(Array.isArray(calc.data.comparisons) && calc.data.comparisons.length >= 6, JSON.stringify(calc.data));

  // 7. Public hosted payment link (/api/public/pay/:slug)
  const link = await api(`${root}/links`, 'POST', {
    title: 'Invoice Deposit',
    currency: 'KES',
    amount_minor: 100000,
    allowed_rails: ['mpesa_stk', 'stripe', 'apple_pay'],
    reusable: true,
  });
  assert.equal(link.status, 201, JSON.stringify(link.data));
  const slug = link.data.slug;

  const pubGet = await fetch(`${base}/api/public/pay/${slug}`);
  assert.equal(pubGet.status, 200);
  const pubData: any = await pubGet.json();
  assert.equal(pubData.title, 'Invoice Deposit');

  const pubCheckout = await fetch(`${base}/api/public/pay/${slug}/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rail: 'apple_pay',
      payer_name: 'Amina Hassan',
      payer_ref: 'amina@example.test',
      outcome: 'succeed',
    }),
  });
  assert.equal(pubCheckout.status, 201);
  const pubCheckoutData: any = await pubCheckout.json();
  assert.equal(pubCheckoutData.status, 'succeeded');

  // 8. Signed inbound PSP webhook normalizer
  const intent2 = await api(`${root}/intents`, 'POST', {
    amount_minor: 7500,
    currency: 'USD',
    rail: 'stripe',
    description: 'Webhook verified checkout',
  });
  const webhookPayload = JSON.stringify({
    event_id: 'evt_' + randomUUID(),
    event_type: 'payment_intent.succeeded',
    intent_reference: intent2.data.reference,
    provider_reference: 'pi_test_999',
  });
  const sig = createHmac('sha256', webhookSecret).update(webhookPayload).digest('hex');

  const badWebhook = await fetch(`${base}/api/v1/callbacks/psp/${conn.data.id}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-africore-signature': 'deadbeef' },
    body: webhookPayload,
  });
  assert.equal(badWebhook.status, 401);

  const goodWebhook = await fetch(`${base}/api/v1/callbacks/psp/${conn.data.id}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-africore-signature': sig },
    body: webhookPayload,
  });
  assert.equal(goodWebhook.status, 200);
  const whData: any = await goodWebhook.json();
  assert.equal(whData.verified, true);
  assert.equal(whData.intent_status, 'succeeded');
});

test('Discord-style Team Chat works independently of Work app and supports channel edit, attachments, replies, reactions, search, and unread tracking', async () => {
  const root = `/api/v1/organizations/${org}/work/channels`;

  // Works even though 'work' service was NOT activated on this workspace
  const list1 = await api(root);
  assert.equal(list1.status, 200, JSON.stringify(list1.data));
  assert.ok(Array.isArray(list1.data.channels) && list1.data.channels.length >= 1);

  const createdCh = await api(root, 'POST', {
    name: 'ops-alerts',
    topic: 'Daily operations room',
  });
  assert.equal(createdCh.status, 201, JSON.stringify(createdCh.data));
  const chId = createdCh.data.id;

  const updatedCh = await api(`${root}/${encodeURIComponent(chId)}`, 'PATCH', {
    name: 'ops-command',
    topic: 'Updated operations hub',
  });
  assert.equal(updatedCh.status, 200, JSON.stringify(updatedCh.data));
  assert.equal(updatedCh.data.name, 'ops-command');

  const msg1 = await api(`${root}/${encodeURIComponent(chId)}/messages`, 'POST', {
    body: 'First shipment arrived at Nairobi depot',
    attachments: [
      {
        name: 'manifest.txt',
        mime: 'text/plain',
        size_bytes: 12,
        data_url: 'data:text/plain;base64,aGVsbG8gd29ybGQ=',
      },
    ],
  });
  assert.equal(msg1.status, 201, JSON.stringify(msg1.data));
  assert.equal(msg1.data.message.attachments.length, 1);

  const reply = await api(`${root}/${encodeURIComponent(chId)}/messages`, 'POST', {
    body: 'Confirmed unloading now',
    reply_to: msg1.data.message.id,
  });
  assert.equal(reply.status, 201, JSON.stringify(reply.data));
  assert.ok(reply.data.message.reply_preview);

  // React preserves reply_preview
  const reacted = await api(
    `${root}/${encodeURIComponent(chId)}/messages/${reply.data.message.id}/reactions`,
    'POST',
    { emoji: '✅' },
  );
  assert.equal(reacted.status, 200, JSON.stringify(reacted.data));
  const reactedMsg = reacted.data.message || reacted.data;
  assert.ok(reactedMsg.reply_preview, 'reply_preview must be preserved on reaction: ' + JSON.stringify(reacted.data));
  assert.equal(reactedMsg.reactions[0].emoji, '✅');

  // Edit preserves reply_preview
  const edited = await api(
    `${root}/${encodeURIComponent(chId)}/messages/${reply.data.message.id}`,
    'PATCH',
    { body: 'Confirmed unloading complete!' },
  );
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
  const editedMsg = edited.data.message || edited.data;
  assert.ok(editedMsg.edited_at);
  assert.ok(editedMsg.reply_preview);

  // Search query & read tracking
  const searched = await api(`${root}/${encodeURIComponent(chId)}/messages?q=unloading`);
  assert.equal(searched.status, 200);
  const searchedMsgs = searched.data.data || searched.data.messages || [];
  assert.equal(searchedMsgs.length, 1);

  const marked = await api(`${root}/${encodeURIComponent(chId)}/read`, 'POST', {});
  assert.equal(marked.status, 200);
  assert.ok(marked.data.last_read_at);
});
