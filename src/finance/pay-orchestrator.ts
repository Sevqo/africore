import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { audit, fail, type Access } from '../platform/auth';
import { now, secret } from '../platform/crypto';
import { currencySchema } from '../platform/domain';
import { requireServices } from '../marketplace/engine';
import { all, change, create, get } from '../operations/store';
import { emit } from '../operations/events';
import { dbGet, dbRun } from '../db/adapter';
import { documentBalance, refreshDocument } from './ledger';

const execFileAsync = promisify(execFile);
const PAY_ENGINE_SCRIPT = path.resolve(__dirname, '../../engines/domain/pay_engine.py');

async function runPayEngine<T>(payload: Record<string, unknown>): Promise<T> {
  const bins = process.platform === 'win32' ? ['python', 'python3', 'py'] : ['python3', 'python'];
  let lastErr: unknown = null;
  for (const bin of bins) {
    try {
      const child = execFileAsync(bin, [PAY_ENGINE_SCRIPT], {
        timeout: 12_000,
        maxBuffer: 2 * 1024 * 1024,
        env: { ...process.env, PYTHONPATH: path.resolve(__dirname, '../../engines') },
      });
      child.child.stdin?.end(JSON.stringify(payload));
      const { stdout } = await child;
      return JSON.parse(stdout || '{}') as T;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Python pay engine unavailable');
}

export const payRailEnum = z.enum([
  'mpesa_stk',
  'airtel_money',
  'mtn_momo',
  'pesalink_bank',
  'card_3ds',
  'protected_escrow',
]);

export const payIntentCreateInput = z
  .object({
    amount_minor: z.number().int().positive().max(100_000_000_000),
    currency: currencySchema.default('KES'),
    rail: payRailEnum.optional(),
    description: z.string().trim().min(2).max(240),
    customer_id: z.string().uuid().nullable().optional(),
    invoice_id: z.string().uuid().nullable().optional(),
    payer_name: z.string().trim().max(160).default(''),
    payer_ref: z.string().trim().max(120).default(''),
    apply_splits: z.boolean().default(true),
  })
  .strict();

export const payLinkCreateInput = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(500).default(''),
    currency: currencySchema.default('KES'),
    amount_minor: z.number().int().min(0).max(100_000_000_000).nullable().default(null),
    allowed_rails: z.array(payRailEnum).min(1).max(6).default(['mpesa_stk', 'airtel_money', 'card_3ds']),
    reusable: z.boolean().default(true),
    expires_on: z.string().date().nullable().default(null),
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

export async function getPayOverview(a: Access, currency = 'KES') {
  await requireServices(a, ['payments']);
  const cur = currencySchema.parse(currency || 'KES');
  const [intents, links, radarRules, splitRules, disputes] = await Promise.all([
    all(a, 'pay_intent'),
    all(a, 'pay_link'),
    all(a, 'pay_radar_rule'),
    all(a, 'pay_split_rule'),
    all(a, 'pay_dispute'),
  ]);

  const sortedIntents = [...intents].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
  const sortedLinks = [...links].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
  const sortedDisputes = [...disputes].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));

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
    }),
  ]);

  return {
    environment: a.environment,
    mode: a.environment === 'sandbox' ? 'sandbox_orchestration' : 'live_gated',
    notice:
      'AfriCore Pay orchestration, Radar risk scoring, multi-rail routing, and split settlements operate in verified sandbox simulation until live PSP partner settlement is enabled.',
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

  const [radarRules, splitRules] = await Promise.all([
    all(a, 'pay_radar_rule'),
    all(a, 'pay_split_rule'),
  ]);

  const oneHourAgo = Date.now() - 3_600_000;
  const recentIntents = existingAll.filter((r) => Date.parse(String(r.created_at || '')) >= oneHourAgo);

  const routing = await runPayEngine<any>({
    op: 'score_rail_routing',
    currency: d.currency,
    amount_minor: d.amount_minor,
    preferred_rail: d.rail || '',
  });
  const selectedRail = routing.recommended_rail || {
    id: d.rail || 'mpesa_stk',
    name: 'M-Pesa STK Push',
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
      currency: d.currency,
      rail: selectedRail.id,
      rail_name: selectedRail.name,
      failover_chain: routing.failover_chain || [],
      description: d.description,
      customer_id: d.customer_id || null,
      invoice_id: d.invoice_id || null,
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
  await emit(a, 'pay.intent.created', { id, reference, status: initialStatus, rail: selectedRail.id });
  return created;
}

export async function simulatePayIntentAction(a: Access, intentId: string, input: unknown) {
  await requireServices(a, ['payments']);
  if (a.environment !== 'sandbox') {
    fail(403, 'Simulated outcomes are restricted to sandbox workspaces');
  }
  const d = z
    .object({
      action: z.enum(['succeed', 'fail', 'refund', 'approve_review', 'reject_review']),
      note: z.string().trim().max(400).default(''),
    })
    .strict()
    .parse(input);

  const intent = await get(a, intentId, 'pay_intent');
  let nextStatus = intent.status;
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
    if (intent.status !== 'succeeded') fail(409, 'Only succeeded intents can be refunded');
    nextStatus = 'refunded';
  }

  const updated = await change(a, intent, {
    status: nextStatus,
    settled_at: nextStatus === 'succeeded' ? now() : intent.settled_at || null,
    last_note: d.note || `Sandbox action: ${d.action}`,
    updated_by: a.actor,
  });

  // Sync settled Pay v2 intents into canonical ac_events + invoice allocations so
  // Reconciliation, Intelligence, Forecasts, Cash Flow, and Trust Evidence stay unified.
  if (nextStatus === 'succeeded') {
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
  }

  await audit(a.org, a.actor, `pay.intent.${d.action}`, intentId);
  await emit(a, `pay.intent.${nextStatus}`, {
    id: intentId,
    reference: intent.reference,
    amount_minor: intent.amount_minor,
    currency: intent.currency,
    rail: intent.rail,
    invoice_id: intent.invoice_id || null,
    status: nextStatus,
  });
  return updated;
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
  if (intent.status !== 'succeeded') {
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
