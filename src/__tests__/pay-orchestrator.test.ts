import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { configureTestEnv, productFixtureBody } from './helpers';

configureTestEnv('pay-orchestrator');

import { migrate, closeDb } from '../db';
import { createApp } from '../app';

let server: any;
let base = '';
let ownerCookie = '';
let orgId = '';

async function api(p: string, method = 'GET', body?: any, key = randomUUID()) {
  const r = await fetch(base + p, {
    method,
    headers: {
      Cookie: ownerCookie,
      'Content-Type': 'application/json',
      'X-Environment': 'sandbox',
      'Idempotency-Key': key,
    },
    body: body === undefined ? undefined : JSON.stringify(productFixtureBody(p, method, body)),
  });
  let data: any = null;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  return {
    status: r.status,
    data,
    cookie: r.headers.get('set-cookie')?.split(';')[0] || '',
  };
}

before(async () => {
  await migrate();
  server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;

  const su = await api('/api/auth/signup', 'POST', {
    email: `pay-owner-${randomUUID()}@example.test`,
    password: 'StrongPassword2026!',
  });
  assert.equal(su.status, 201);
  ownerCookie = su.cookie;
  await api('/api/auth/verify', 'POST', { token: su.data.verification_token });

  const ws = await api('/api/auth/workspaces', 'POST', {
    kind: 'business',
    name: 'AfriCore Pay Test Ltd',
    display_name: 'Pay Owner',
    timezone: 'Africa/Nairobi',
    services: ['payments', 'invoicing', 'customers'],
  });
  assert.equal(ws.status, 201);
  orgId = ws.data.id;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await closeDb();
});

test('AfriCore Pay v2 orchestrates intents, smart routing, splits, Radar rules, links, and disputes', async () => {
  const overview0 = await api(`/api/v1/organizations/${orgId}/pay/overview`);
  assert.equal(overview0.status, 200);
  assert.equal(overview0.data.treasury.gross_volume_minor, 0);
  assert.equal(overview0.data.mode, 'sandbox_orchestration');

  // 1. Add a Split Payout rule (10% marketplace commission)
  const splitRes = await api(`/api/v1/organizations/${orgId}/pay/splits`, 'POST', {
    recipient_name: 'Platform Treasury',
    recipient_account: 'MPESA-PAYBILL-880100',
    share_type: 'bps',
    share_bps: 1000,
    fixed_minor: 0,
    enabled: true,
  });
  assert.equal(splitRes.status, 201);
  const splitRuleId = splitRes.data.id;

  // 2. Create a KES 25,000 M-Pesa Payment Intent -> auto-routed, Radar scored, split computed
  const intentRes = await api(`/api/v1/organizations/${orgId}/pay/intents`, 'POST', {
    amount_minor: 2_500_000,
    currency: 'KES',
    rail: 'mpesa_stk',
    description: 'Wholesale flour consignment',
    payer_name: 'Wanjiku Traders',
    payer_ref: '+254712345678',
    apply_splits: true,
  });
  assert.equal(intentRes.status, 201);
  assert.equal(intentRes.data.rail, 'mpesa_stk');
  assert.equal(intentRes.data.status, 'requires_action');
  assert.equal(intentRes.data.radar.verdict, 'allow');
  assert.equal(intentRes.data.splits.allocations.length, 1);
  assert.equal(intentRes.data.splits.balanced, true);
  assert.ok(intentRes.data.splits.splits_total_minor > 0);

  // 3. Simulate sandbox settlement
  const settleRes = await api(
    `/api/v1/organizations/${orgId}/pay/intents/${intentRes.data.id}/simulate`,
    'POST',
    { action: 'succeed', note: 'Sandbox STK confirmed' },
  );
  assert.equal(settleRes.status, 200);
  assert.equal(settleRes.data.status, 'succeeded');
  assert.ok(settleRes.data.settled_at);

  // 4. Add a Radar rule blocking transactions over 500,000 minor (KES 5,000)
  const ruleRes = await api(`/api/v1/organizations/${orgId}/pay/radar/rules`, 'POST', {
    name: 'Block high-value unverified card',
    rule_type: 'max_amount_minor',
    threshold_minor: 500_000,
    action: 'block',
    enabled: true,
  });
  assert.equal(ruleRes.status, 201);

  const blockedIntent = await api(`/api/v1/organizations/${orgId}/pay/intents`, 'POST', {
    amount_minor: 900_000,
    currency: 'KES',
    rail: 'card_3ds',
    description: 'High risk order',
    payer_name: 'Unknown Buyer',
  });
  assert.equal(blockedIntent.status, 201);
  assert.equal(blockedIntent.data.radar.verdict, 'block');
  assert.equal(blockedIntent.data.status, 'blocked');

  // 5. Create & toggle a reusable Payment Link
  const linkRes = await api(`/api/v1/organizations/${orgId}/pay/links`, 'POST', {
    title: 'Annual Maintenance Plan',
    description: 'Annual enterprise support renewal',
    amount_minor: 1_200_000,
    currency: 'KES',
    allowed_rails: ['mpesa_stk', 'card_3ds'],
    reusable: true,
  });
  assert.equal(linkRes.status, 201);
  assert.ok(linkRes.data.checkout_path.startsWith('/pay/'));

  const toggleRes = await api(
    `/api/v1/organizations/${orgId}/pay/links/${linkRes.data.id}`,
    'PATCH',
    { active: false },
  );
  assert.equal(toggleRes.status, 200);
  assert.equal(toggleRes.data.active, false);

  // 6. Open a Dispute and submit POD evidence
  const disputeRes = await api(`/api/v1/organizations/${orgId}/pay/disputes`, 'POST', {
    intent_id: intentRes.data.id,
    reason: 'product_not_received',
    summary: 'Buyer claims carton 2 was missing at gate delivery',
  });
  assert.equal(disputeRes.status, 201);
  assert.equal(disputeRes.data.status, 'opened');

  const evidenceRes = await api(
    `/api/v1/organizations/${orgId}/pay/disputes/${disputeRes.data.id}/evidence`,
    'POST',
    {
      evidence_type: 'logistics_pod',
      reference_id: 'POD-2026-8812',
      notes: 'Courier GPS and signed waybill by J. Kamau at Gate B',
      resolution: 'won',
    },
  );
  assert.equal(evidenceRes.status, 200);
  assert.equal(evidenceRes.data.status, 'won');

  // 7. Verify overview aggregates everything accurately
  const overview1 = await api(`/api/v1/organizations/${orgId}/pay/overview`);
  assert.equal(overview1.status, 200);
  assert.equal(overview1.data.treasury.gross_volume_minor, 2_500_000);
  assert.equal(overview1.data.treasury.blocked_count, 1);
  assert.equal(overview1.data.links.length, 1);
  assert.equal(overview1.data.disputes.length, 1);

  // Cleanup delete rule endpoints work cleanly
  const delSplit = await api(`/api/v1/organizations/${orgId}/pay/splits/${splitRuleId}`, 'DELETE', {});
  assert.equal(delSplit.status, 200);
});
