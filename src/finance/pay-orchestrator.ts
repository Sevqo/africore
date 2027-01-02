import { execFile } from 'node:child_process';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { audit, fail, type Access } from '../platform/auth';
import { now, seal, secret, unseal } from '../platform/crypto';
import { currencySchema } from '../platform/domain';
import { requireServices } from '../marketplace/engine';
import { all, change, create, get } from '../operations/store';
import { emit } from '../operations/events';
import { dbAll, dbGet, dbRun } from '../db/adapter';
import { documentBalance, refreshDocument } from './ledger';

const execFileAsync = promisify(execFile);
const PAY_ENGINE_SCRIPT = path.resolve(__dirname, '../../engines/domain/pay_engine.py');
let cachedPayPyBin: string | null = null;
const payEngineCache = new Map<string, unknown>();

async function runPayEngine<T>(payload: Record<string, unknown>): Promise<T> {
  const key = JSON.stringify(payload);
  const hit = payEngineCache.get(key);
  if (hit !== undefined) return structuredClone(hit) as T;

  const bins = cachedPayPyBin
    ? [cachedPayPyBin]
    : process.platform === 'win32'
      ? ['python', 'python3', 'py']
      : ['python3', 'python'];
  let lastErr: unknown = null;
  for (const bin of bins) {
    try {
      const child = execFileAsync(bin, [PAY_ENGINE_SCRIPT], {
        timeout: 12_000,
        maxBuffer: 2 * 1024 * 1024,
        env: { ...process.env, PYTHONPATH: path.resolve(__dirname, '../../engines') },
      });
      child.child.stdin?.end(key);
      const { stdout } = await child;
      cachedPayPyBin = bin;
      const parsed = JSON.parse(stdout || '{}') as T;
      if (payEngineCache.size >= 300) {
        const first = payEngineCache.keys().next().value;
        if (first !== undefined) payEngineCache.delete(first);
      }
      payEngineCache.set(key, parsed);
      return structuredClone(parsed);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Python pay engine unavailable');
}

export const payRailEnum = z.enum([
  'mpesa_stk',
  'stripe',
  'apple_pay',
  'google_pay',
  'paystack',
  'flutterwave',
  'pesapal',
  'airtel_money',
  'mtn_momo',
  'paypal',
  'pesalink_bank',
  'card_3ds',
  'protected_escrow',
]);

export const payProviderEnum = z.enum([
  'mpesa_daraja',
  'stripe',
  'paystack',
  'flutterwave',
  'apple_pay',
  'google_pay',
  'pesapal',
  'airtel_money',
  'mtn_momo',
  'paypal',
  'pesalink_bank',
]);

export const PAY_PROVIDER_CATALOG = [
  {
    id: 'stripe',
    name: 'Stripe',
    category: 'Global Cards & Wallets',
    checkout_flow: 'confirm_on_page',
    currencies: ['USD', 'EUR', 'GBP', 'KES'],
    supports_apple_pay: true,
    supports_google_pay: true,
    webhook_header: 'stripe-signature',
    credential_fields: ['publishable_key', 'secret_key', 'account_id'],
    description: 'Connect your Stripe account for global cards, Apple Pay, and Google Pay through one unified API.',
  },
  {
    id: 'paystack',
    name: 'Paystack',
    category: 'African Payment Platform',
    checkout_flow: 'redirect',
    currencies: ['KES', 'USD', 'GBP'],
    supports_apple_pay: true,
    supports_google_pay: false,
    webhook_header: 'x-paystack-signature',
    credential_fields: ['public_key', 'secret_key'],
    description: 'Accept cards, M-Pesa, Apple Pay, and local transfers through your Paystack merchant account.',
  },
  {
    id: 'mpesa_daraja',
    name: 'M-Pesa (Safaricom Daraja)',
    category: 'Mobile Money',
    checkout_flow: 'phone_approval',
    currencies: ['KES', 'TZS'],
    supports_apple_pay: false,
    supports_google_pay: false,
    webhook_header: 'x-africore-signature',
    credential_fields: ['shortcode', 'consumer_key', 'consumer_secret', 'passkey'],
    description: 'Trigger STK Push phone prompts with automatic renewal recovery reminders and authenticated status lookup.',
  },
  {
    id: 'apple_pay',
    name: 'Apple Pay',
    category: 'Express Digital Wallet',
    checkout_flow: 'confirm_on_page',
    currencies: ['USD', 'EUR', 'GBP', 'KES'],
    supports_apple_pay: true,
    supports_google_pay: false,
    webhook_header: 'stripe-signature',
    credential_fields: ['merchant_identifier', 'gateway_provider'],
    description: 'One-tap Apple Pay sheet confirmed on checkout via a connected Stripe or Paystack gateway.',
  },
  {
    id: 'google_pay',
    name: 'Google Pay',
    category: 'Express Digital Wallet',
    checkout_flow: 'confirm_on_page',
    currencies: ['USD', 'EUR', 'GBP', 'KES'],
    supports_apple_pay: false,
    supports_google_pay: true,
    webhook_header: 'stripe-signature',
    credential_fields: ['merchant_identifier', 'gateway_provider'],
    description: 'Express Google Pay sheet confirmed on checkout via a connected Stripe or Paystack gateway.',
  },
  {
    id: 'flutterwave',
    name: 'Flutterwave',
    category: 'Pan-African PSP',
    checkout_flow: 'redirect',
    currencies: ['KES', 'UGX', 'TZS', 'RWF', 'USD', 'EUR', 'GBP'],
    supports_apple_pay: true,
    supports_google_pay: true,
    webhook_header: 'verif-hash',
    credential_fields: ['public_key', 'secret_key'],
    description: 'Pan-African card, bank transfer, and mobile money acceptance across East & West Africa.',
  },
  {
    id: 'pesapal',
    name: 'Pesapal',
    category: 'East Africa PSP',
    checkout_flow: 'redirect',
    currencies: ['KES', 'UGX', 'TZS', 'RWF', 'USD'],
    supports_apple_pay: false,
    supports_google_pay: false,
    webhook_header: 'x-africore-signature',
    credential_fields: ['consumer_key', 'consumer_secret'],
    description: 'Accept Visa, Mastercard, M-Pesa, and Airtel Money across Kenya, Uganda, Tanzania, and Rwanda.',
  },
  {
    id: 'airtel_money',
    name: 'Airtel Money',
    category: 'Mobile Money',
    checkout_flow: 'phone_approval',
    currencies: ['KES', 'UGX', 'TZS', 'RWF'],
    supports_apple_pay: false,
    supports_google_pay: false,
    webhook_header: 'x-africore-signature',
    credential_fields: ['client_id', 'client_secret'],
    description: 'Direct Airtel Money phone approval prompts across East Africa.',
  },
  {
    id: 'mtn_momo',
    name: 'MTN MoMo',
    category: 'Mobile Money',
    checkout_flow: 'phone_approval',
    currencies: ['UGX', 'RWF'],
    supports_apple_pay: false,
    supports_google_pay: false,
    webhook_header: 'x-africore-signature',
    credential_fields: ['api_user', 'api_key', 'subscription_key'],
    description: 'MTN Mobile Money collections and disbursements for Uganda and Rwanda.',
  },
  {
    id: 'paypal',
    name: 'PayPal',
    category: 'Global Wallet',
    checkout_flow: 'redirect',
    currencies: ['USD', 'EUR', 'GBP'],
    supports_apple_pay: false,
    supports_google_pay: false,
    webhook_header: 'x-africore-signature',
    credential_fields: ['client_id', 'client_secret'],
    description: 'Global PayPal checkout for international B2B and SaaS buyers.',
  },
  {
    id: 'pesalink_bank',
    name: 'PesaLink / Equity Jenga Bank',
    category: 'Bank Payments',
    checkout_flow: 'redirect',
    currencies: ['KES', 'UGX', 'TZS', 'RWF', 'USD', 'EUR', 'GBP'],
    supports_apple_pay: false,
    supports_google_pay: false,
    webhook_header: 'x-africore-signature',
    credential_fields: ['merchant_code', 'api_key'],
    description: 'Low-cost instant bank transfers ideal for high-value B2B invoice settlements.',
  },
] as const;

export const payIntentCreateInput = z
  .object({
    amount_minor: z.number().int().positive().max(100_000_000_000),
    currency: currencySchema.default('KES'),
    rail: payRailEnum.optional(),
    country: z.string().trim().max(2).default('KE'),
    description: z.string().trim().min(2).max(240),
    customer_id: z.string().uuid().nullable().optional(),
    invoice_id: z.string().uuid().nullable().optional(),
    payer_name: z.string().trim().max(160).default(''),
    payer_ref: z.string().trim().max(120).default(''),
    offering_id: z.string().uuid().nullable().optional(),
    apply_splits: z.boolean().default(true),
  })
  .strict();

export const payLinkCreateInput = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(500).default(''),
    currency: currencySchema.default('KES'),
    amount_minor: z.number().int().min(0).max(100_000_000_000).nullable().default(null),
    allowed_rails: z
      .array(payRailEnum)
      .min(1)
      .max(13)
      .default(['mpesa_stk', 'stripe', 'paystack', 'apple_pay', 'google_pay', 'pesalink_bank']),
    reusable: z.boolean().default(true),
    expires_on: z.string().date().nullable().default(null),
    offering_id: z.string().uuid().nullable().optional(),
  })
  .strict();

export const payConnectorCreateInput = z
  .object({
    provider: payProviderEnum,
    label: z.string().trim().min(2).max(120),
    mode: z.enum(['own_provider', 'africore_sandbox']).default('own_provider'),
    currencies: z.array(currencySchema).min(1).max(7).default(['KES', 'USD']),
    credentials: z.record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(400)).default({}),
    custom_fee_bps: z.number().int().min(0).max(2500).nullable().optional(),
    custom_fixed_minor: z.number().int().min(0).max(500_000).nullable().optional(),
    enabled: z.boolean().default(true),
  })
  .strict();

export const payRoutingRuleInput = z
  .object({
    name: z.string().trim().min(2).max(120),
    priority: z.number().int().min(1).max(999).default(10),
    currency: currencySchema.optional(),
    country: z.string().trim().max(2).optional(),
    min_amount_minor: z.number().int().min(0).max(100_000_000_000).default(0),
    max_amount_minor: z.number().int().min(0).max(100_000_000_000).default(0),
    primary_rail: payRailEnum,
    failover_rails: z.array(payRailEnum).max(4).default([]),
    enabled: z.boolean().default(true),
  })
  .strict();

export const payOfferingInput = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(48)
      .regex(/^[a-z0-9_-]+$/i, 'Offering code must be alphanumeric with hyphens/underscores'),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).default(''),
    entitlement_key: z.string().trim().min(2).max(64),
    currency: currencySchema.default('KES'),
    packages: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(40),
          label: z.string().trim().min(2).max(80),
          interval: z.enum(['monthly', 'yearly', 'one_time']),
          amount_minor: z.number().int().positive().max(100_000_000_000),
          trial_days: z.number().int().min(0).max(90).default(0),
        }),
      )
      .min(1)
      .max(6),
    enabled: z.boolean().default(true),
  })
  .strict();

export const payEntitlementGrantInput = z
  .object({
    customer_ref: z.string().trim().min(2).max(140),
    customer_alias: z.string().trim().max(140).default(''),
    entitlement_key: z.string().trim().min(2).max(64),
    offering_code: z.string().trim().max(48).default(''),
    source: z.enum(['payment', 'manual_grant', 'trial']).default('manual_grant'),
    expires_at: z.string().trim().max(40).nullable().optional(),
    note: z.string().trim().max(300).default(''),
  })
  .strict();

export const payRenewalRecoveryInput = z
  .object({
    customer_ref: z.string().trim().min(2).max(140),
    customer_name: z.string().trim().max(140).default(''),
    phone: z.string().trim().min(7).max(30),
    rail: z.enum(['mpesa_stk', 'airtel_money', 'mtn_momo']).default('mpesa_stk'),
    amount_minor: z.number().int().positive().max(100_000_000_000),
    currency: currencySchema.default('KES'),
    plan_label: z.string().trim().min(2).max(140),
    max_attempts: z.number().int().min(1).max(5).default(3),
  })
  .strict();

export const payCostEstimateInput = z
  .object({
    currency: currencySchema.default('KES'),
    monthly_volume_minor: z.number().int().positive().max(100_000_000_000_000),
    transaction_count: z.number().int().min(1).max(10_000_000).default(100),
  })
  .strict();

export const payRadarRuleInput = z
  .object({
    name: z.string().trim().min(2).max(120),
    rule_type: z.enum(['max_amount_minor', 'max_hourly_velocity', 'block_currency', 'block_rail']),
    action: z.enum(['review', 'block']).default('review'),
    threshold_minor: z.number().int().min(0).max(100_000_000_000).optional(),
    threshold_count: z.number().int().min(1).max(10_000).optional(),
    match_value: z.string().trim().max(40).optional(),
    enabled: z.boolean().default(true),
  })
  .strict();

export const paySplitRuleInput = z
  .object({
    recipient_name: z.string().trim().min(2).max(140),
    recipient_account: z.string().trim().min(2).max(120),
    share_type: z.enum(['bps', 'fixed_minor']).default('bps'),
    share_bps: z.number().int().min(0).max(9500).default(0),
    fixed_minor: z.number().int().min(0).max(100_000_000_000).default(0),
    enabled: z.boolean().default(true),
  })
  .strict();

export const payDisputeCreateInput = z
  .object({
    intent_id: z.string().uuid(),
    reason: z.enum([
      'fraudulent',
      'duplicate_charge',
      'product_not_received',
      'product_unacceptable',
      'subscription_canceled',
      'general',
    ]),
    amount_minor: z.number().int().positive().max(100_000_000_000).optional(),
    summary: z.string().trim().min(5).max(1000),
  })
  .strict();

export const payDisputeEvidenceInput = z
  .object({
    evidence_type: z.enum(['invoice', 'pos_receipt', 'logistics_pod', 'customer_communication', 'other']),
    reference_id: z.string().trim().max(120).default(''),
    notes: z.string().trim().min(5).max(2000),
    resolution: z.enum(['submit_only', 'won', 'lost']).default('submit_only'),
  })
  .strict();

function buildRailStats(intents: any[]) {
  const stats: Record<string, { attempts: number; succeeded: number }> = {};
  for (const it of intents) {
    const rail = String(it.rail || '');
    if (!rail) continue;
    const bucket = stats[rail] || { attempts: 0, succeeded: 0 };
    bucket.attempts += 1;
    if (['succeeded', 'partially_refunded', 'refunded'].includes(String(it.status || ''))) {
      bucket.succeeded += 1;
    }
    stats[rail] = bucket;
  }
  return stats;
}

function sanitizeConnector(c: any) {
  return {
    id: c.id,
    provider: c.provider,
    label: c.label,
    mode: c.mode || 'own_provider',
    currencies: c.currencies || ['KES'],
    custom_fee_bps: c.custom_fee_bps ?? null,
    custom_fixed_minor: c.custom_fixed_minor ?? null,
    credential_keys: c.credential_keys || [],
    webhook_url: c.webhook_url || `/api/v1/callbacks/psp/${c.id}`,
    enabled: c.enabled !== false,
    status: c.status || 'sandbox_ready',
    created_at: c.created_at,
    updated_at: c.updated_at,
  };
}

async function syncSettledIntentToLedger(a: Access, intent: any) {
  const providerRef = `payv2:${intent.id}`;
  const existingEv = await dbGet(
    'SELECT id FROM ac_events WHERE environment=? AND provider_ref=?',
    [a.environment, providerRef],
  );
  let eventId = existingEv?.id as string | undefined;
  if (!eventId) {
    eventId = randomUUID();
    await dbRun(
      'INSERT INTO ac_events(id,org_id,environment,request_id,provider_ref,status,amount_minor,currency,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [
        eventId,
        a.org,
        a.environment,
        intent.id,
        providerRef,
        'succeeded',
        Number(intent.amount_minor || 0),
        String(intent.currency || 'KES'),
        now(),
      ],
    );
  }
  if (intent.invoice_id && eventId) {
    try {
      const bal = await documentBalance(a, String(intent.invoice_id));
      if (
        bal.kind === 'invoices' &&
        ['issued', 'partially_paid'].includes(bal.status) &&
        bal.currency === intent.currency &&
        bal.outstanding_minor > 0
      ) {
        const allocMinor = Math.min(Number(intent.amount_minor || 0), bal.outstanding_minor);
        if (allocMinor > 0) {
          await dbRun(
            'INSERT INTO ac_allocation_changes(id,org_id,environment,event_id,document_id,amount_minor,reason,occurred_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
            [
              randomUUID(),
              a.org,
              a.environment,
              eventId,
              bal.id,
              allocMinor,
              `Auto-allocated from AfriCore Pay ${intent.reference || intent.id}`,
              now(),
              now(),
            ],
          );
          await refreshDocument(a, bal.id);
        }
      }
    } catch {
      // Leave event unallocated for Reconciliation workbench if invoice is closed or missing
    }
  }
  return eventId;
}

async function syncRefundToLedger(a: Access, intent: any, refundMinor: number, note: string) {
  const originalRef = `payv2:${intent.id}`;
  const origEv = await dbGet(
    'SELECT id FROM ac_events WHERE environment=? AND provider_ref=?',
    [a.environment, originalRef],
  );
  const refundEventId = randomUUID();
  const refundRef = `payv2:refund:${intent.id}:${refundEventId.slice(0, 8)}`;
  await dbRun(
    'INSERT INTO ac_events(id,org_id,environment,request_id,provider_ref,status,amount_minor,currency,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    [
      refundEventId,
      a.org,
      a.environment,
      intent.id,
      refundRef,
      'refunded',
      refundMinor,
      String(intent.currency || 'KES'),
      now(),
    ],
  );
  if (origEv?.id) {
    await dbRun(
      'INSERT INTO ac_payment_event_details(event_id,provider,account_id,provider_reference,occurred_at,time_basis,related_event_id) VALUES (?,?,?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING',
      [
        refundEventId,
        String(intent.rail || 'sandbox'),
        a.org,
        refundRef,
        now(),
        'provider_occurrence',
        origEv.id,
      ],
    ).catch(() => undefined);
    if (intent.invoice_id) {
      await dbRun(
        'INSERT INTO ac_allocation_changes(id,org_id,environment,event_id,document_id,amount_minor,reason,occurred_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [
          randomUUID(),
          a.org,
          a.environment,
          origEv.id,
          String(intent.invoice_id),
          -refundMinor,
          note || `Refund reversal from AfriCore Pay ${intent.reference || intent.id}`,
          now(),
          now(),
        ],
      ).catch(() => undefined);
      await refreshDocument(a, String(intent.invoice_id)).catch(() => undefined);
    }
  }
}

export async function getPayOverview(a: Access, currency = 'KES') {
  await requireServices(a, ['payments']);
  const cur = currencySchema.parse(currency || 'KES');
  const [intents, links, radarRules, splitRules, disputes, connectors, routingRules, offerings, entitlements, renewals] =
    await Promise.all([
      all(a, 'pay_intent'),
      all(a, 'pay_link'),
      all(a, 'pay_radar_rule'),
      all(a, 'pay_split_rule'),
      all(a, 'pay_dispute'),
      all(a, 'pay_connector'),
      all(a, 'pay_routing_rule'),
      all(a, 'pay_offering'),
      all(a, 'pay_entitlement'),
      all(a, 'pay_renewal_recovery'),
    ]);

  const sortedIntents = [...intents].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
  const sortedLinks = [...links].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
  const sortedDisputes = [...disputes].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
  const safeConnectors = connectors.map(sanitizeConnector);
  const railStats = buildRailStats(sortedIntents);

  const [treasury, routing] = await Promise.all([
    runPayEngine<any>({
      op: 'summarize_pay_treasury',
      currency: cur,
      intents: sortedIntents,
      disputes: sortedDisputes,
    }),
    runPayEngine<any>({
      op: 'score_rail_routing',
      currency: cur,
      amount_minor: 500_000,
      rail_stats: railStats,
      connectors: safeConnectors,
      routing_rules: routingRules,
    }),
  ]);

  return {
    environment: a.environment,
    mode: a.environment === 'sandbox' ? 'sandbox_orchestration' : 'live_gated',
    notice:
      'AfriCore Pay unifies Stripe, Paystack, Apple Pay, Google Pay, M-Pesa Daraja, Flutterwave, Pesapal, Airtel, MTN MoMo, and Bank transfers under one orchestration API. Live settlement remains gated until provider credentials are externally verified.',
    provider_catalog: PAY_PROVIDER_CATALOG,
    connectors: safeConnectors,
    routing_rules: routingRules,
    offerings,
    entitlements: entitlements.slice(0, 100),
    renewals: renewals.slice(0, 50),
    treasury,
    routing,
    intents: sortedIntents.slice(0, 50),
    links: sortedLinks.slice(0, 50),
    radar_rules: radarRules,
    split_rules: splitRules,
    disputes: sortedDisputes.slice(0, 50),
  };
}

export async function createPayIntent(a: Access, input: unknown, idempotencyKey: string) {
  await requireServices(a, ['payments']);
  const d = payIntentCreateInput.parse(input);
  const existingAll = await all(a, 'pay_intent');
  const existing = existingAll.find((r) => r.idempotency_key === idempotencyKey);
  if (existing) return existing;

  const [radarRules, splitRules, connectors, routingRules] = await Promise.all([
    all(a, 'pay_radar_rule'),
    all(a, 'pay_split_rule'),
    all(a, 'pay_connector'),
    all(a, 'pay_routing_rule'),
  ]);

  const oneHourAgo = Date.now() - 3_600_000;
  const recentIntents = existingAll.filter((r) => Date.parse(String(r.created_at || '')) >= oneHourAgo);
  const railStats = buildRailStats(existingAll);

  const routing = await runPayEngine<any>({
    op: 'score_rail_routing',
    currency: d.currency,
    country: d.country,
    amount_minor: d.amount_minor,
    preferred_rail: d.rail || '',
    rail_stats: railStats,
    connectors: connectors.map(sanitizeConnector),
    routing_rules: routingRules,
  });
  const selectedRail = routing.recommended_rail || {
    id: d.rail || 'mpesa_stk',
    name: 'M-Pesa STK Push (Daraja)',
    provider: 'mpesa_daraja',
    checkout_flow: 'phone_approval',
    estimated_fee_minor: 0,
    estimated_net_minor: d.amount_minor,
  };

  const radar = await runPayEngine<any>({
    op: 'evaluate_radar_risk',
    amount_minor: d.amount_minor,
    currency: d.currency,
    rail: selectedRail.id,
    payer_ref: d.payer_ref,
    rules: radarRules,
    recent_intents: recentIntents,
  });

  const splits = d.apply_splits
    ? await runPayEngine<any>({
        op: 'compute_payment_splits',
        amount_minor: d.amount_minor,
        fee_minor: selectedRail.estimated_fee_minor,
        split_rules: splitRules,
      })
    : {
        gross_minor: d.amount_minor,
        fee_minor: selectedRail.estimated_fee_minor,
        net_minor: d.amount_minor - selectedRail.estimated_fee_minor,
        merchant_net_minor: d.amount_minor - selectedRail.estimated_fee_minor,
        splits_total_minor: 0,
        allocations: [],
        balanced: true,
      };

  const initialStatus =
    radar.verdict === 'block'
      ? 'blocked'
      : radar.verdict === 'review'
        ? 'requires_review'
        : 'requires_action';

  const id = randomUUID();
  const reference = `PAY-${id.slice(0, 8).toUpperCase()}`;
  const created = await create(
    a,
    'pay_intent',
    {
      reference,
      idempotency_key: idempotencyKey,
      amount_minor: d.amount_minor,
      fee_minor: selectedRail.estimated_fee_minor,
      net_minor: splits.net_minor,
      merchant_net_minor: splits.merchant_net_minor,
      refunded_minor: 0,
      currency: d.currency,
      country: d.country,
      rail: selectedRail.id,
      rail_name: selectedRail.name,
      provider: selectedRail.provider || selectedRail.id,
      checkout_flow: selectedRail.checkout_flow || 'redirect',
      matched_routing_rule: routing.matched_rule || null,
      failover_chain: routing.failover_chain || [],
      attempts_log: [
        {
          attempt: 1,
          rail: selectedRail.id,
          rail_name: selectedRail.name,
          status: initialStatus,
          at: now(),
        },
      ],
      description: d.description,
      customer_id: d.customer_id || null,
      invoice_id: d.invoice_id || null,
      offering_id: d.offering_id || null,
      payer_name: d.payer_name,
      payer_ref: d.payer_ref,
      status: initialStatus,
      radar,
      splits,
      provenance: a.environment === 'sandbox' ? 'sandbox_simulation' : 'live_gated',
      created_by: a.actor,
    },
    id,
  );

  await audit(a.org, a.actor, 'pay.intent.created', id);
  await emit(a, 'pay.intent.created', {
    id,
    reference,
    status: initialStatus,
    rail: selectedRail.id,
    provider: selectedRail.provider || selectedRail.id,
  });
  return created;
}

export async function simulatePayIntentAction(a: Access, intentId: string, input: unknown) {
  await requireServices(a, ['payments']);
  if (a.environment !== 'sandbox') {
    fail(403, 'Simulated outcomes are restricted to sandbox workspaces');
  }
  const d = z
    .object({
      action: z.enum([
        'succeed',
        'fail',
        'failover_retry',
        'refund',
        'approve_review',
        'reject_review',
      ]),
      amount_minor: z.number().int().positive().max(100_000_000_000).optional(),
      note: z.string().trim().max(400).default(''),
    })
    .strict()
    .parse(input);

  const intent = await get(a, intentId, 'pay_intent');
  const attemptsLog = Array.isArray(intent.attempts_log) ? [...intent.attempts_log] : [];

  if (d.action === 'failover_retry') {
    if (!['failed', 'requires_action'].includes(intent.status)) {
      fail(409, `Cannot cascade failover from status '${intent.status}'`);
    }
    const chain: string[] = Array.isArray(intent.failover_chain) ? intent.failover_chain : [];
    const nextRailId = chain[0];
    if (!nextRailId) {
      fail(409, 'No backup provider remains in this intent failover chain');
    }
    const [connectors, routingRules, splitRules] = await Promise.all([
      all(a, 'pay_connector'),
      all(a, 'pay_routing_rule'),
      all(a, 'pay_split_rule'),
    ]);
    const routing = await runPayEngine<any>({
      op: 'score_rail_routing',
      currency: intent.currency,
      amount_minor: intent.amount_minor,
      preferred_rail: nextRailId,
      connectors: connectors.map(sanitizeConnector),
      routing_rules: routingRules,
    });
    const nextRail =
      (routing.rails || []).find((r: any) => r.id === nextRailId) || routing.recommended_rail;
    const splits = await runPayEngine<any>({
      op: 'compute_payment_splits',
      amount_minor: intent.amount_minor,
      fee_minor: nextRail?.estimated_fee_minor || 0,
      split_rules: splitRules,
    });
    attemptsLog.push({
      attempt: attemptsLog.length + 1,
      rail: nextRailId,
      rail_name: nextRail?.name || nextRailId,
      status: 'requires_action',
      note: d.note || `Cascaded from ${intent.rail} to backup rail ${nextRailId}`,
      at: now(),
    });
    const updated = await change(a, intent, {
      rail: nextRailId,
      rail_name: nextRail?.name || nextRailId,
      provider: nextRail?.provider || nextRailId,
      checkout_flow: nextRail?.checkout_flow || 'redirect',
      fee_minor: nextRail?.estimated_fee_minor || 0,
      net_minor: splits.net_minor,
      merchant_net_minor: splits.merchant_net_minor,
      splits,
      failover_chain: chain.slice(1),
      attempts_log: attemptsLog,
      status: 'requires_action',
      last_note: d.note || `Failover cascade switched to ${nextRail?.name || nextRailId}`,
      updated_by: a.actor,
    });
    await audit(a.org, a.actor, 'pay.intent.failover_retry', intentId);
    await emit(a, 'pay.intent.failover_retry', { id: intentId, rail: nextRailId });
    return updated;
  }

  let nextStatus = intent.status;
  let refundedMinor = Number(intent.refunded_minor || 0);
  let deltaRefund = 0;

  if (d.action === 'approve_review') {
    if (intent.status !== 'requires_review') fail(409, 'Intent is not awaiting Radar review');
    nextStatus = 'requires_action';
  } else if (d.action === 'reject_review') {
    if (intent.status !== 'requires_review') fail(409, 'Intent is not awaiting Radar review');
    nextStatus = 'blocked';
  } else if (d.action === 'succeed') {
    if (!['requires_action', 'pending'].includes(intent.status)) {
      fail(409, `Cannot succeed intent in status '${intent.status}'`);
    }
    nextStatus = 'succeeded';
  } else if (d.action === 'fail') {
    if (!['requires_action', 'pending'].includes(intent.status)) {
      fail(409, `Cannot fail intent in status '${intent.status}'`);
    }
    nextStatus = 'failed';
  } else if (d.action === 'refund') {
    if (!['succeeded', 'partially_refunded'].includes(intent.status)) {
      fail(409, 'Only succeeded or partially refunded intents can be refunded');
    }
    const maxRefundable = Number(intent.amount_minor || 0) - refundedMinor;
    deltaRefund = d.amount_minor ?? maxRefundable;
    if (deltaRefund <= 0 || deltaRefund > maxRefundable) {
      fail(400, `Refund amount must be between 1 and ${maxRefundable} minor units`);
    }
    refundedMinor += deltaRefund;
    nextStatus = refundedMinor >= Number(intent.amount_minor || 0) ? 'refunded' : 'partially_refunded';
  }

  attemptsLog.push({
    attempt: attemptsLog.length + 1,
    rail: intent.rail,
    rail_name: intent.rail_name,
    status: nextStatus,
    note: d.note || `Sandbox action: ${d.action}`,
    at: now(),
  });

  const updated = await change(a, intent, {
    status: nextStatus,
    refunded_minor: refundedMinor,
    settled_at: nextStatus === 'succeeded' ? now() : intent.settled_at || null,
    attempts_log: attemptsLog,
    last_note: d.note || `Sandbox action: ${d.action}`,
    updated_by: a.actor,
  });

  if (nextStatus === 'succeeded') {
    await syncSettledIntentToLedger(a, intent);
    // Automatically grant entitlement if linked to an offering and payer_ref is set
    if (intent.offering_id && intent.payer_ref) {
      const offering = await get(a, String(intent.offering_id), 'pay_offering').catch(() => null);
      if (offering?.entitlement_key) {
        await create(a, 'pay_entitlement', {
          customer_ref: String(intent.payer_ref),
          customer_alias: String(intent.payer_name || ''),
          entitlement_key: offering.entitlement_key,
          offering_code: offering.code,
          source: 'payment',
          intent_id: intent.id,
          status: 'active',
          expires_at: null,
          granted_by: a.actor,
        });
      }
    }
  } else if (d.action === 'refund' && deltaRefund > 0) {
    await syncRefundToLedger(a, intent, deltaRefund, d.note);
  }

  await audit(a.org, a.actor, `pay.intent.${d.action}`, intentId);
  await emit(a, `pay.intent.${nextStatus}`, {
    id: intentId,
    reference: intent.reference,
    amount_minor: intent.amount_minor,
    refunded_minor: refundedMinor,
    currency: intent.currency,
    rail: intent.rail,
    invoice_id: intent.invoice_id || null,
    status: nextStatus,
  });
  return updated;
}

export async function configurePayConnector(a: Access, input: unknown) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to connect payment providers');
  }
  const d = payConnectorCreateInput.parse(input);
  const id = randomUUID();
  const providedWebhookSecret =
    typeof d.credentials.webhook_secret === 'string' && d.credentials.webhook_secret.trim().length >= 8
      ? d.credentials.webhook_secret.trim()
      : '';
  const webhookSecret = providedWebhookSecret || `whsec_${secret().slice(0, 32)}`;
  const sealedCredentials = seal(
    JSON.stringify({ ...d.credentials, webhook_secret: webhookSecret }),
    JSON.stringify(['pay_connector', a.org, a.environment, id]),
  );
  const created = await create(
    a,
    'pay_connector',
    {
      provider: d.provider,
      label: d.label,
      mode: d.mode,
      currencies: d.currencies,
      custom_fee_bps: d.custom_fee_bps ?? null,
      custom_fixed_minor: d.custom_fixed_minor ?? null,
      credential_keys: Object.keys(d.credentials),
      credentials_sealed: sealedCredentials,
      webhook_url: `/api/v1/callbacks/psp/${id}`,
      enabled: d.enabled,
      status: a.environment === 'sandbox' ? 'sandbox_ready' : 'requires_verification',
      created_by: a.actor,
    },
    id,
  );
  await audit(a.org, a.actor, 'pay.connector.configured', id);
  return {
    ...sanitizeConnector(created),
    webhook_secret_once: webhookSecret,
  };
}

export async function togglePayConnector(a: Access, connectorId: string, input: unknown) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to update provider connectors');
  }
  const d = z.object({ enabled: z.boolean() }).strict().parse(input);
  const existing = await get(a, connectorId, 'pay_connector');
  const updated = await change(a, existing, { enabled: d.enabled });
  await audit(a.org, a.actor, 'pay.connector.updated', connectorId);
  return sanitizeConnector(updated);
}

export async function deletePayConnector(a: Access, connectorId: string) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to remove provider connectors');
  }
  await get(a, connectorId, 'pay_connector');
  await dbRun(
    "DELETE FROM ac2_objects WHERE id=? AND org_id=? AND environment=? AND kind='pay_connector'",
    [connectorId, a.org, a.environment],
  );
  await audit(a.org, a.actor, 'pay.connector.deleted', connectorId);
  return { deleted: true, id: connectorId };
}

export async function createPayRoutingRule(a: Access, input: unknown) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to manage routing rules');
  }
  const d = payRoutingRuleInput.parse(input);
  const rule = await create(a, 'pay_routing_rule', { ...d, created_by: a.actor });
  await audit(a.org, a.actor, 'pay.routing_rule.created', rule.id);
  return rule;
}

export async function deletePayRoutingRule(a: Access, ruleId: string) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to delete routing rules');
  }
  await get(a, ruleId, 'pay_routing_rule');
  await dbRun(
    "DELETE FROM ac2_objects WHERE id=? AND org_id=? AND environment=? AND kind='pay_routing_rule'",
    [ruleId, a.org, a.environment],
  );
  await audit(a.org, a.actor, 'pay.routing_rule.deleted', ruleId);
  return { deleted: true, id: ruleId };
}

export async function createPayOffering(a: Access, input: unknown) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to create payment offerings');
  }
  const d = payOfferingInput.parse(input);
  const offering = await create(a, 'pay_offering', { ...d, created_by: a.actor });
  await audit(a.org, a.actor, 'pay.offering.created', offering.id);
  return offering;
}

export async function deletePayOffering(a: Access, offeringId: string) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to remove offerings');
  }
  await get(a, offeringId, 'pay_offering');
  await dbRun(
    "DELETE FROM ac2_objects WHERE id=? AND org_id=? AND environment=? AND kind='pay_offering'",
    [offeringId, a.org, a.environment],
  );
  await audit(a.org, a.actor, 'pay.offering.deleted', offeringId);
  return { deleted: true, id: offeringId };
}

export async function grantPayEntitlement(a: Access, input: unknown) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to grant entitlements');
  }
  const d = payEntitlementGrantInput.parse(input);
  const ent = await create(a, 'pay_entitlement', {
    ...d,
    status: 'active',
    granted_by: a.actor,
  });
  await audit(a.org, a.actor, 'pay.entitlement.granted', ent.id);
  return ent;
}

export async function revokePayEntitlement(a: Access, entId: string) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to revoke entitlements');
  }
  const existing = await get(a, entId, 'pay_entitlement');
  const updated = await change(a, existing, { status: 'revoked', revoked_at: now(), revoked_by: a.actor });
  await audit(a.org, a.actor, 'pay.entitlement.revoked', entId);
  return updated;
}

export async function checkCustomerEntitlements(a: Access, customerRef: string) {
  await requireServices(a, ['payments']);
  const needle = customerRef.trim().toLowerCase();
  const [entitlements, intents] = await Promise.all([
    all(a, 'pay_entitlement'),
    all(a, 'pay_intent'),
  ]);
  const matched = entitlements.filter(
    (e) =>
      String(e.customer_ref || '').toLowerCase() === needle ||
      String(e.customer_alias || '').toLowerCase() === needle,
  );
  const activeKeys = [
    ...new Set(
      matched
        .filter((e) => e.status === 'active' && (!e.expires_at || e.expires_at > now()))
        .map((e) => String(e.entitlement_key)),
    ),
  ];
  const payments = intents
    .filter(
      (i) =>
        String(i.payer_ref || '').toLowerCase() === needle ||
        String(i.payer_name || '').toLowerCase() === needle,
    )
    .slice(0, 25);
  return {
    customer_ref: customerRef,
    active_entitlements: activeKeys,
    entitlements: matched,
    payments,
  };
}

export async function scheduleRenewalRecovery(a: Access, input: unknown) {
  await requireServices(a, ['payments']);
  const d = payRenewalRecoveryInput.parse(input);
  const recovery = await create(a, 'pay_renewal_recovery', {
    ...d,
    status: 'scheduled',
    attempts_sent: 0,
    history: [],
    created_by: a.actor,
  });
  await audit(a.org, a.actor, 'pay.renewal_recovery.scheduled', recovery.id);
  return recovery;
}

export async function advanceRenewalRecovery(a: Access, recoveryId: string, input: unknown) {
  await requireServices(a, ['payments']);
  const d = z.object({ action: z.enum(['send_prompt', 'mark_paid', 'cancel']) }).strict().parse(input);
  const existing = await get(a, recoveryId, 'pay_renewal_recovery');
  if (['paid', 'cancelled'].includes(existing.status)) {
    fail(409, 'Renewal recovery is already closed');
  }
  const history = Array.isArray(existing.history) ? [...existing.history] : [];
  if (d.action === 'send_prompt') {
    const nextAttempt = Number(existing.attempts_sent || 0) + 1;
    if (nextAttempt > Number(existing.max_attempts || 3)) {
      fail(409, 'Maximum renewal prompt attempts already reached');
    }
    history.push({
      attempt: nextAttempt,
      channel: existing.rail,
      phone: existing.phone,
      note: `Sandbox renewal reminder #${nextAttempt} queued for ${existing.plan_label}`,
      at: now(),
    });
    const updated = await change(a, existing, {
      status: 'reminding',
      attempts_sent: nextAttempt,
      last_prompt_at: now(),
      history,
    });
    await audit(a.org, a.actor, 'pay.renewal_recovery.prompted', recoveryId);
    return updated;
  }
  if (d.action === 'mark_paid') {
    history.push({ note: 'Customer settled renewal; reminders stopped automatically', at: now() });
    const updated = await change(a, existing, { status: 'paid', paid_at: now(), history });
    await audit(a.org, a.actor, 'pay.renewal_recovery.paid', recoveryId);
    return updated;
  }
  history.push({ note: 'Renewal recovery cancelled', at: now() });
  const updated = await change(a, existing, { status: 'cancelled', history });
  await audit(a.org, a.actor, 'pay.renewal_recovery.cancelled', recoveryId);
  return updated;
}

export async function estimatePayCosts(a: Access, input: unknown) {
  await requireServices(a, ['payments']);
  const d = payCostEstimateInput.parse(input);
  return runPayEngine<any>({
    op: 'estimate_payment_costs',
    currency: d.currency,
    monthly_volume_minor: d.monthly_volume_minor,
    transaction_count: d.transaction_count,
  });
}

export async function createPayLink(a: Access, input: unknown) {
  await requireServices(a, ['payments']);
  const d = payLinkCreateInput.parse(input);
  const slug = secret().slice(0, 14).toLowerCase();
  const link = await create(a, 'pay_link', {
    slug,
    title: d.title,
    description: d.description,
    currency: d.currency,
    amount_minor: d.amount_minor,
    allowed_rails: d.allowed_rails,
    reusable: d.reusable,
    expires_on: d.expires_on,
    offering_id: d.offering_id || null,
    active: true,
    uses_count: 0,
    checkout_path: `/pay/${slug}`,
    created_by: a.actor,
  });
  await audit(a.org, a.actor, 'pay.link.created', link.id);
  return link;
}

export async function togglePayLink(a: Access, linkId: string, input: unknown) {
  await requireServices(a, ['payments']);
  const d = z.object({ active: z.boolean() }).strict().parse(input);
  const existing = await get(a, linkId, 'pay_link');
  const updated = await change(a, existing, { active: d.active });
  await audit(a.org, a.actor, 'pay.link.updated', linkId);
  return updated;
}

async function findPayLinkRowBySlug(slug: string) {
  const clean = z
    .string()
    .trim()
    .min(6)
    .max(40)
    .regex(/^[a-z0-9_-]+$/i)
    .parse(slug);
  const rows = await dbAll("SELECT * FROM ac2_objects WHERE kind='pay_link'", []);
  for (const row of rows) {
    try {
      const parsed = JSON.parse(String(row.data || '{}'));
      if (parsed.slug === clean) {
        return { row, data: parsed };
      }
    } catch {
      // ignore malformed
    }
  }
  return null;
}

export async function getPublicPayLink(slug: string) {
  const found = await findPayLinkRowBySlug(slug);
  if (!found || !found.data.active) {
    fail(404, 'Payment link not found or inactive');
    throw new Error('Payment link not found');
  }
  if (found.data.expires_on && found.data.expires_on < now().slice(0, 10)) {
    fail(410, 'This payment link has expired');
  }
  const orgRow = await dbGet('SELECT name FROM ac_organizations WHERE id=?', [found.row.org_id]);
  const allowedRails: string[] = Array.isArray(found.data.allowed_rails)
    ? found.data.allowed_rails
    : ['mpesa_stk', 'stripe', 'paystack', 'apple_pay'];

  return {
    slug: found.data.slug,
    merchant_name: orgRow?.name || 'AfriCore Merchant',
    environment: found.row.environment,
    title: found.data.title,
    description: found.data.description || '',
    currency: found.data.currency || 'KES',
    amount_minor: found.data.amount_minor ?? null,
    reusable: found.data.reusable !== false,
    uses_count: Number(found.data.uses_count || 0),
    allowed_rails: allowedRails,
    sandbox_notice:
      found.row.environment === 'sandbox'
        ? 'Sandbox checkout — no real funds are moved. Simulate phone approval, express wallet, or redirect confirmation.'
        : 'Live settlement is currently gated pending external provider verification.',
  };
}

export async function submitPublicPayLinkCheckout(slug: string, input: unknown) {
  const found = await findPayLinkRowBySlug(slug);
  if (!found || !found.data.active) {
    fail(404, 'Payment link not found or inactive');
    throw new Error('Payment link not found');
  }
  if (found.data.expires_on && found.data.expires_on < now().slice(0, 10)) {
    fail(410, 'This payment link has expired');
  }
  if (found.row.environment !== 'sandbox') {
    fail(503, 'Live hosted checkout is disabled until provider qualification is complete');
  }
  const d = z
    .object({
      amount_minor: z.number().int().positive().max(100_000_000_000).optional(),
      rail: payRailEnum,
      payer_name: z.string().trim().min(1).max(160),
      payer_ref: z.string().trim().min(2).max(120),
      outcome: z.enum(['succeed', 'pending', 'fail']).default('succeed'),
    })
    .strict()
    .parse(input);

  const amountMinor = found.data.amount_minor ?? d.amount_minor;
  if (!amountMinor || amountMinor <= 0) {
    fail(400, 'Please enter a valid positive amount');
  }
  const allowedRails: string[] = Array.isArray(found.data.allowed_rails)
    ? found.data.allowed_rails
    : ['mpesa_stk', 'stripe', 'paystack', 'apple_pay'];
  if (!allowedRails.includes(d.rail)) {
    fail(400, 'Selected payment method is not enabled for this link');
  }

  const systemAccess: Access = {
    org: String(found.row.org_id),
    actor: `public_checkout:${slug}`,
    environment: String(found.row.environment),
    role: 'finance',
    api: false,
  };
  const intent = await createPayIntent(
    systemAccess,
    {
      amount_minor: amountMinor,
      currency: found.data.currency || 'KES',
      rail: d.rail,
      description: `Pay Link: ${found.data.title}`,
      payer_name: d.payer_name,
      payer_ref: d.payer_ref,
      offering_id: found.data.offering_id || null,
      apply_splits: true,
    },
    `link:${slug}:${randomUUID()}`,
  );

  let finalIntent = intent;
  if (d.outcome === 'succeed' && intent.status === 'requires_action') {
    finalIntent = await simulatePayIntentAction(systemAccess, intent.id, {
      action: 'succeed',
      note: `Completed via hosted /pay/${slug} (${d.rail})`,
    });
  } else if (d.outcome === 'fail' && intent.status === 'requires_action') {
    finalIntent = await simulatePayIntentAction(systemAccess, intent.id, {
      action: 'fail',
      note: `Declined via hosted /pay/${slug} (${d.rail})`,
    });
  }

  const nextUses = Number(found.data.uses_count || 0) + 1;
  const linkObj = await get(systemAccess, String(found.row.id), 'pay_link');
  await change(systemAccess, linkObj, {
    uses_count: nextUses,
    active: found.data.reusable === false ? false : true,
  });

  return {
    reference: finalIntent.reference,
    intent_id: finalIntent.id,
    status: finalIntent.status,
    rail: finalIntent.rail,
    rail_name: finalIntent.rail_name,
    checkout_flow: finalIntent.checkout_flow,
    amount_minor: finalIntent.amount_minor,
    currency: finalIntent.currency,
  };
}

export async function receivePspWebhook(
  connectorId: string,
  headers: Record<string, string | string[] | undefined>,
  rawBody: string,
) {
  const row = await dbGet(
    "SELECT * FROM ac2_objects WHERE id=? AND kind='pay_connector'",
    [connectorId],
  );
  if (!row) fail(404, 'Provider connector not found');
  const parsedConn = JSON.parse(String(row.data || '{}'));
  let creds: Record<string, string> = {};
  try {
    creds = JSON.parse(
      unseal(
        String(parsedConn.credentials_sealed || ''),
        JSON.stringify(['pay_connector', row.org_id, row.environment, connectorId]),
      ),
    );
  } catch {
    fail(500, 'Connector credentials could not be decrypted');
  }

  const secretKey = String(creds.webhook_secret || '');
  if (!secretKey) fail(403, 'Connector has no configured webhook signing secret');

  const sigHeader = String(
    headers['x-africore-signature'] ||
      headers['x-paystack-signature'] ||
      headers['stripe-signature'] ||
      headers['verif-hash'] ||
      '',
  ).trim();
  const expectedHmac = createHmac('sha256', secretKey).update(rawBody).digest('hex');
  const providedSig = sigHeader.includes('v1=')
    ? sigHeader
        .split(',')
        .map((s) => s.trim())
        .find((s) => s.startsWith('v1='))
        ?.slice(3) || ''
    : sigHeader;

  const validDirect =
    providedSig.length === expectedHmac.length &&
    timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedHmac));
  const validVerifHash =
    sigHeader.length === secretKey.length &&
    timingSafeEqual(Buffer.from(sigHeader), Buffer.from(secretKey));

  if (!validDirect && !validVerifHash) {
    fail(401, 'Invalid provider webhook signature');
  }

  let payload: any = {};
  try {
    payload = JSON.parse(rawBody || '{}');
  } catch {
    fail(400, 'Invalid JSON webhook body');
  }
  const eventType = String(payload.event || payload.type || payload.event_type || '').toLowerCase();
  const intentRef = String(
    payload.reference || payload.intent_reference || payload.data?.reference || '',
  ).trim();
  const intentId = String(payload.intent_id || payload.data?.metadata?.intent_id || '').trim();

  const sysAccess: Access = {
    org: String(row.org_id),
    actor: `psp_webhook:${parsedConn.provider}`,
    environment: String(row.environment),
    role: 'finance',
    api: false,
  };
  const intents = await all(sysAccess, 'pay_intent');
  const target = intents.find(
    (i) => (intentId && i.id === intentId) || (intentRef && i.reference === intentRef),
  );
  if (!target) {
    return {
      accepted: true,
      verified: true,
      matched: false,
      provider: parsedConn.provider,
      event: eventType,
    };
  }

  if (
    ['charge.success', 'payment_intent.succeeded', 'payment.completed', 'succeeded'].includes(
      eventType,
    ) &&
    ['requires_action', 'pending'].includes(target.status)
  ) {
    const updated = await change(sysAccess, target, {
      status: 'succeeded',
      settled_at: now(),
      last_note: `Confirmed via signed ${parsedConn.provider} webhook (${eventType})`,
    });
    await syncSettledIntentToLedger(sysAccess, updated);
    await audit(sysAccess.org, sysAccess.actor, 'pay.webhook.settled', target.id);
    return {
      accepted: true,
      verified: true,
      matched: true,
      status: updated.status,
      intent_status: updated.status,
      intent_id: target.id,
    };
  }

  if (
    ['charge.failed', 'payment_intent.payment_failed', 'payment.failed', 'failed'].includes(
      eventType,
    ) &&
    ['requires_action', 'pending'].includes(target.status)
  ) {
    const updated = await change(sysAccess, target, {
      status: 'failed',
      last_note: `Marked failed via signed ${parsedConn.provider} webhook (${eventType})`,
    });
    await audit(sysAccess.org, sysAccess.actor, 'pay.webhook.failed', target.id);
    return {
      accepted: true,
      verified: true,
      matched: true,
      status: updated.status,
      intent_status: updated.status,
      intent_id: target.id,
    };
  }

  return {
    accepted: true,
    verified: true,
    matched: true,
    status: target.status,
    intent_status: target.status,
    intent_id: target.id,
  };
}

export async function createRadarRule(a: Access, input: unknown) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to manage Radar rules');
  }
  const d = payRadarRuleInput.parse(input);
  const rule = await create(a, 'pay_radar_rule', { ...d, created_by: a.actor });
  await audit(a.org, a.actor, 'pay.radar_rule.created', rule.id);
  return rule;
}

export async function deleteRadarRule(a: Access, ruleId: string) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to delete Radar rules');
  }
  await get(a, ruleId, 'pay_radar_rule');
  await dbRun(
    "DELETE FROM ac2_objects WHERE id=? AND org_id=? AND environment=? AND kind='pay_radar_rule'",
    [ruleId, a.org, a.environment],
  );
  await audit(a.org, a.actor, 'pay.radar_rule.deleted', ruleId);
  return { deleted: true, id: ruleId };
}

export async function createSplitRule(a: Access, input: unknown) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to configure Split Payout rules');
  }
  const d = paySplitRuleInput.parse(input);
  const existing = await all(a, 'pay_split_rule');
  const totalBps =
    existing
      .filter((r) => r.enabled !== false && r.share_type === 'bps')
      .reduce((s, r) => s + Number(r.share_bps || 0), 0) + (d.share_type === 'bps' ? d.share_bps : 0);
  if (totalBps > 9500) {
    fail(400, 'Combined percentage split rules cannot exceed 95% (9500 bps)');
  }
  const rule = await create(a, 'pay_split_rule', { ...d, created_by: a.actor });
  await audit(a.org, a.actor, 'pay.split_rule.created', rule.id);
  return rule;
}

export async function deleteSplitRule(a: Access, ruleId: string) {
  await requireServices(a, ['payments']);
  if (!['owner', 'admin', 'finance'].includes(a.role)) {
    fail(403, 'Owner, admin, or finance role required to delete Split Payout rules');
  }
  await get(a, ruleId, 'pay_split_rule');
  await dbRun(
    "DELETE FROM ac2_objects WHERE id=? AND org_id=? AND environment=? AND kind='pay_split_rule'",
    [ruleId, a.org, a.environment],
  );
  await audit(a.org, a.actor, 'pay.split_rule.deleted', ruleId);
  return { deleted: true, id: ruleId };
}

export async function openPayDispute(a: Access, input: unknown) {
  await requireServices(a, ['payments']);
  const d = payDisputeCreateInput.parse(input);
  const intent = await get(a, d.intent_id, 'pay_intent');
  if (!['succeeded', 'partially_refunded'].includes(intent.status)) {
    fail(409, 'Disputes can only be opened against succeeded payment intents');
  }
  const amount = d.amount_minor ?? Number(intent.amount_minor || 0);
  if (amount > Number(intent.amount_minor || 0)) {
    fail(400, 'Dispute amount cannot exceed the original payment intent amount');
  }
  const dispute = await create(a, 'pay_dispute', {
    intent_id: intent.id,
    intent_reference: intent.reference,
    currency: intent.currency,
    amount_minor: amount,
    reason: d.reason,
    summary: d.summary,
    status: 'opened',
    evidence: [],
    created_by: a.actor,
  });
  await audit(a.org, a.actor, 'pay.dispute.opened', dispute.id);
  await emit(a, 'pay.dispute.opened', {
    id: dispute.id,
    intent_id: intent.id,
    amount_minor: amount,
    currency: intent.currency,
    reason: d.reason,
  });
  return dispute;
}

export async function submitPayDisputeEvidence(a: Access, disputeId: string, input: unknown) {
  await requireServices(a, ['payments']);
  const d = payDisputeEvidenceInput.parse(input);
  const dispute = await get(a, disputeId, 'pay_dispute');
  if (['won', 'lost'].includes(dispute.status)) {
    fail(409, 'Dispute is already resolved');
  }
  const evidence = [
    ...(Array.isArray(dispute.evidence) ? dispute.evidence : []),
    {
      id: randomUUID(),
      evidence_type: d.evidence_type,
      reference_id: d.reference_id,
      notes: d.notes,
      submitted_by: a.actor,
      submitted_at: now(),
    },
  ];
  const nextStatus =
    d.resolution === 'won'
      ? 'won'
      : d.resolution === 'lost'
        ? 'lost'
        : 'evidence_submitted';
  const updated = await change(a, dispute, {
    evidence,
    status: nextStatus,
    resolved_at: ['won', 'lost'].includes(nextStatus) ? now() : null,
  });
  await audit(a.org, a.actor, 'pay.dispute.evidence_submitted', disputeId);
  await emit(a, 'pay.dispute.evidence_submitted', {
    id: disputeId,
    status: nextStatus,
    resolution: d.resolution,
  });
  return updated;
}
