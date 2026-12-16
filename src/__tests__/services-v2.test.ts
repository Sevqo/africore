import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { configureTestEnv, productFixtureBody } from './helpers';

configureTestEnv('services-v2');
process.env.AFRISCORE_WEBHOOK_ALLOWED_HOSTS = 'hooks.africore.dev';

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
    email: `services-owner-${randomUUID()}@example.test`,
    password: 'StrongPassword2026!',
  });
  assert.equal(su.status, 201);
  ownerCookie = su.cookie;
  await api('/api/auth/verify', 'POST', { token: su.data.verification_token });

  const ws = await api('/api/auth/workspaces', 'POST', {
    kind: 'business',
    name: 'AfriCore Services V2 Ltd',
    display_name: 'Services Owner',
    timezone: 'Africa/Nairobi',
    services: [
      'payments',
      'invoicing',
      'customers',
      'orders',
      'expenses',
      'cash_flow',
      'reconciliation',
      'intelligence',
      'forecasting',
      'data',
      'connect',
      'fulfillment',
      'protected_payments',
      'passport',
      'verification',
      'credentials',
      'blockchain',
      'webhooks',
      'verification_api',
      'automations',
    ],
  });
  assert.equal(ws.status, 201, JSON.stringify(ws.data));
  orgId = ws.data.id;
});

after(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  await closeDb();
});

test('Pay v2 settlement auto-syncs ac_events, allocates invoice, and feeds Deep Intelligence & Multi-Scenario Forecasts', async () => {
  const cust = await api(`/api/v1/organizations/${orgId}/records/customers`, 'POST', {
    name: 'Nairobi Logistics Co',
    email: 'ap@nairobilogistics.test',
    phone: '+254700112233',
  });
  assert.equal(cust.status, 201);

  const inv = await api(`/api/v1/organizations/${orgId}/records/invoices`, 'POST', {
    customer_id: cust.data.id,
    reference: 'INV-SVC-001',
    currency: 'KES',
    issue_date: '2026-12-15',
    due_date: '2027-01-15',
    items: [{ description: 'Platform Retainer', quantity: 1, unit_price_minor: 250_000 }],
  });
  assert.equal(inv.status, 201, JSON.stringify(inv.data));
  const issued = await api(`/api/v1/organizations/${orgId}/records/invoices/${inv.data.id}`, 'PATCH', {
    status: 'issued',
  });
  assert.equal(issued.status, 200);

  // Create Pay v2 intent linked to invoice & settle it
  const intent = await api(`/api/v1/organizations/${orgId}/pay/intents`, 'POST', {
    amount_minor: 250_000,
    currency: 'KES',
    rail: 'mpesa_stk',
    description: 'Retainer Invoice Payment',
    invoice_id: inv.data.id,
    customer_id: cust.data.id,
    payer_name: 'Nairobi Logistics Co',
  });
  assert.equal(intent.status, 201);

  const settled = await api(`/api/v1/organizations/${orgId}/pay/intents/${intent.data.id}/simulate`, 'POST', {
    action: 'succeed',
    note: 'Settled via M-Pesa STK',
  });
  assert.equal(settled.status, 200);
  assert.equal(settled.data.status, 'succeeded');

  // Verify invoice is now marked paid automatically!
  const invAfter = await api(`/api/v1/organizations/${orgId}/invoices/${inv.data.id}/finance`);
  assert.equal(invAfter.status, 200);
  const outstanding = invAfter.data?.invoice?.outstanding_minor ?? invAfter.data?.outstanding_minor;
  assert.equal(outstanding, 0, JSON.stringify(invAfter.data));

  // Create another unpaid invoice + unallocated Pay intent to test Smart Auto-Reconcile
  const inv2 = await api(`/api/v1/organizations/${orgId}/records/invoices`, 'POST', {
    customer_id: cust.data.id,
    reference: 'INV-SVC-002',
    currency: 'KES',
    issue_date: '2026-12-15',
    due_date: '2027-01-20',
    items: [{ description: 'Advisory Services', quantity: 1, unit_price_minor: 180_000 }],
  });
  assert.equal(inv2.status, 201);
  await api(`/api/v1/organizations/${orgId}/records/invoices/${inv2.data.id}`, 'PATCH', { status: 'issued' });

  const intent2 = await api(`/api/v1/organizations/${orgId}/pay/intents`, 'POST', {
    amount_minor: 180_000,
    currency: 'KES',
    rail: 'mpesa_stk',
    description: 'Advisory settlement',
    payer_name: 'Nairobi Logistics Co',
  });
  await api(`/api/v1/organizations/${orgId}/pay/intents/${intent2.data.id}/simulate`, 'POST', {
    action: 'succeed',
  });

  const rec = await api(`/api/v1/organizations/${orgId}/reconciliation/auto-match`, 'POST', {
    currency: 'KES',
    apply: false,
  });
  assert.equal(rec.status, 200, JSON.stringify(rec.data));
  assert.ok(rec.data.inflows_analyzed >= 1);
  assert.ok(rec.data.open_invoices >= 1);

  // Deep Intelligence
  const intel = await api(`/api/v1/organizations/${orgId}/intelligence/deep?currency=KES&window_days=90`);
  assert.equal(intel.status, 200, JSON.stringify(intel.data));
  assert.ok(intel.data.health_score >= 15 && intel.data.health_score <= 100);
  assert.ok(intel.data.pay_intelligence.settled_volume_minor >= 430_000);

  // Multi-Scenario Forecast Compare
  const fc = await api(`/api/v1/organizations/${orgId}/forecasts/compare`, 'POST', {
    currency: 'KES',
    horizon_days: 90,
    starting_balance_minor: 500_000,
  });
  assert.equal(fc.status, 200, JSON.stringify(fc.data));
  assert.ok(fc.data.scenarios.conservative);
  assert.ok(fc.data.scenarios.expected);
  assert.ok(fc.data.scenarios.optimistic);
  assert.ok(fc.data.scenarios.expected.weekly.length >= 12);

  // Cash Flow Statement & Early Obligation Fulfill
  const ob = await api(`/api/v1/organizations/${orgId}/obligations`, 'POST', {
    description: 'Cloud Hosting Subscription',
    amount_minor: 45_000,
    currency: 'KES',
    next_due_date: '2027-02-01',
    recurrence: 'monthly',
    category: 'software',
  });
  assert.equal(ob.status, 201, JSON.stringify(ob.data));
  const earlyFulfill = await api(`/api/v1/organizations/${orgId}/obligations/${ob.data.id}/fulfill`, 'POST', {
    action: 'fulfill',
    record_expense: true,
    allow_early: true,
  });
  assert.equal(earlyFulfill.status, 200, JSON.stringify(earlyFulfill.data));
  assert.ok(earlyFulfill.data.expense_id);

  const cf = await api(`/api/v1/organizations/${orgId}/cash-flow/overview?currency=KES`);
  assert.equal(cf.status, 200, JSON.stringify(cf.data));
  assert.ok(typeof cf.data.operating.net_minor === 'number');
});

test('Data v2 statement parser + expense routing, Fulfillment public OTP tracking, Webhooks CRUD/Test, Verification History & Trust Sandbox Self-Verify', async () => {
  // 1. Parse Bank CSV statement & route outflows to expenses
  const csv = [
    'Date,Description,Debit,Credit,Balance',
    '2026-10-01,Client Payment Acme,0,15000,15000',
    '2026-10-20,Office Internet Safaricom,4500,0,10500',
    '2026-11-15,Cloud Server AWS,6000,0,4500',
  ].join('\n');
  const parsed = await api(`/api/v1/organizations/${orgId}/data/parse-statement`, 'POST', {
    source_type: 'bank',
    csv,
    currency: 'KES',
  });
  assert.equal(parsed.status, 200, JSON.stringify(parsed.data));
  assert.equal(parsed.data.detected_source_type, 'bank');
  assert.equal(parsed.data.row_count, 3);

  const imported = await api(`/api/v1/organizations/${orgId}/data/imports`, 'POST', {
    source_id: 'bank_statement_2026',
    purpose: 'Monthly bank statement import for expense tracking and reconciliation',
    authorized: true,
    rows: parsed.data.rows,
  });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  assert.equal(imported.data.imported, 3);

  const routed = await api(`/api/v1/organizations/${orgId}/data/route-expenses`, 'POST', { limit: 20 });
  assert.equal(routed.status, 200, JSON.stringify(routed.data));
  assert.equal(routed.data.routed, 2);

  // 2. Fulfillment: allowed_next_states + public tracking + OTP POD confirmation
  const cust = await api(`/api/v1/organizations/${orgId}/records/customers`, 'POST', {
    name: 'Mombasa Retail Hub',
    email: 'ops@mombasa.test',
  });
  const ord = await api(`/api/v1/organizations/${orgId}/records/orders`, 'POST', {
    customer_id: cust.data.id,
    reference: 'ORD-SVC-001',
    currency: 'KES',
    issue_date: '2026-12-15',
    due_date: '2026-12-30',
    items: [{ description: 'Coffee Beans 5kg', quantity: 2, unit_price_minor: 80_000 }],
  });
  assert.equal(ord.status, 201, JSON.stringify(ord.data));

  const ship = await api(`/api/v1/organizations/${orgId}/shipments`, 'POST', {
    order_id: ord.data.id,
    courier: 'manual',
    tracking_reference: 'KE-TRK-991',
    estimated_delivery: '2026-12-28',
    items: [{ item_index: 0, quantity: 2 }],
  });
  assert.equal(ship.status, 201, JSON.stringify(ship.data));
  assert.ok(ship.data.tracking_token);
  assert.equal(String(ship.data.delivery_otp).length, 6);

  // Advance shipment to out_for_delivery
  for (const st of ['processing', 'ready_for_dispatch', 'shipped', 'out_for_delivery']) {
    const tr = await api(`/api/v1/organizations/${orgId}/shipments/${ship.data.id}/transition`, 'POST', {
      status: st,
      note: `Moved to ${st}`,
    });
    assert.equal(tr.status, 200, JSON.stringify(tr.data));
  }

  const listShips = await api(`/api/v1/organizations/${orgId}/shipments`);
  assert.equal(listShips.status, 200);
  const foundShip = listShips.data.data.find((s: any) => s.id === ship.data.id);
  assert.ok(foundShip.allowed_next_states.includes('delivered'));

  // Public tracking page & OTP POD confirm
  const track = await api(`/api/v1/track/${ship.data.tracking_token}`);
  assert.equal(track.status, 200, JSON.stringify(track.data));
  assert.equal(track.data.status, 'out_for_delivery');

  const confirm = await api(`/api/v1/track/${ship.data.tracking_token}/confirm`, 'POST', {
    otp: ship.data.delivery_otp,
    note: 'Received in good condition',
  });
  assert.equal(confirm.status, 200, JSON.stringify(confirm.data));
  assert.equal(confirm.data.status, 'delivered');

  // 3. Webhooks v2: create with Pay v2 event, patch, test ping, delete
  const wh = await api(`/api/v1/organizations/${orgId}/webhooks`, 'POST', {
    url: 'https://hooks.africore.dev/events',
    subscriptions: ['pay.intent.succeeded', 'data.sync_completed'],
  });
  assert.equal(wh.status, 201, JSON.stringify(wh.data));

  const patched = await api(`/api/v1/organizations/${orgId}/webhooks/${wh.data.id}`, 'PATCH', {
    subscriptions: ['pay.intent.succeeded', 'pay.dispute.opened', 'webhook.test'],
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));

  const whList = await api(`/api/v1/organizations/${orgId}/webhooks`);
  assert.equal(whList.status, 200);
  assert.ok(whList.data.available_events.includes('pay.intent.succeeded'));

  const delWh = await api(`/api/v1/organizations/${orgId}/webhooks/${wh.data.id}`, 'DELETE', {});
  assert.equal(delWh.status, 200);
  assert.equal(delWh.data.deleted, true);

  // 4. Verification history & Trust sandbox self-verify
  const hist = await api(`/api/v1/organizations/${orgId}/verification/history`);
  assert.equal(hist.status, 200);
  assert.ok(Array.isArray(hist.data.data));

  const selfVerify = await api(`/api/v1/organizations/${orgId}/trust/sandbox/self-verify`, 'POST', {});
  assert.equal(selfVerify.status, 200, JSON.stringify(selfVerify.data));
  assert.equal(selfVerify.data.sandbox, true);
});
