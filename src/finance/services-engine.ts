import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { dbAll, dbGet, dbRun } from '../db/adapter';
import { audit, fail, type Access } from '../platform/auth';
import { now } from '../platform/crypto';
import { currencySchema } from '../platform/domain';
import { requireServices } from '../marketplace/engine';
import { all } from '../operations/store';
import { batchDocumentBalances, documentBalance } from './ledger';
import { allocatePayment } from './service';

const execFileAsync = promisify(execFile);
const SERVICES_ENGINE_SCRIPT = path.resolve(__dirname, '../../engines/domain/services_engine.py');
let cachedSvcPyBin: string | null = null;
const servicesEngineCache = new Map<string, unknown>();

export async function runServicesEngine<T>(payload: Record<string, unknown>): Promise<T> {
  const key = JSON.stringify(payload);
  const hit = servicesEngineCache.get(key);
  if (hit !== undefined) return structuredClone(hit) as T;

  const bins = cachedSvcPyBin
    ? [cachedSvcPyBin]
    : process.platform === 'win32'
      ? ['python', 'python3', 'py']
      : ['python3', 'python'];
  let lastErr: unknown = null;
  for (const bin of bins) {
    try {
      const child = execFileAsync(bin, [SERVICES_ENGINE_SCRIPT], {
        timeout: 12_000,
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, PYTHONPATH: path.resolve(__dirname, '../../engines') },
      });
      child.child.stdin?.end(key);
      const { stdout } = await child;
      cachedSvcPyBin = bin;
      const parsed = JSON.parse(stdout || '{}') as T;
      if (servicesEngineCache.size >= 300) {
        const first = servicesEngineCache.keys().next().value;
        if (first !== undefined) servicesEngineCache.delete(first);
      }
      servicesEngineCache.set(key, parsed);
      return structuredClone(parsed);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Python services engine unavailable');
}

export const autoReconcileInput = z
  .object({
    currency: currencySchema.default('KES'),
    apply: z.boolean().default(false),
    min_score: z.number().int().min(50).max(100).default(75),
    fee_tolerance_bps: z.number().int().min(0).max(500).default(200),
    fee_tolerance_cap_minor: z.number().int().min(0).max(100_000).default(10_000),
  })
  .strict();

export const resolveExceptionInput = z
  .object({
    action: z.enum(['allocate', 'write_off_fee', 'create_expense', 'dismiss']),
    document_id: z.string().uuid().optional(),
    amount_minor: z.number().int().positive().max(100_000_000_000).optional(),
    category: z.string().trim().min(2).max(60).default('bank_fees'),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const forecastCompareInput = z
  .object({
    currency: currencySchema.default('KES'),
    horizon_days: z.number().int().min(7).max(180).default(90),
    starting_balance_minor: z.number().int().min(-100_000_000_000).max(100_000_000_000).nullable().optional(),
  })
  .strict();

async function customerMap(a: Access): Promise<Map<string, { name: string; phone: string }>> {
  const rows = await dbAll(
    "SELECT id, data FROM ac_records WHERE org_id=? AND environment=? AND kind='customers' LIMIT 500",
    [a.org, a.environment],
  );
  const map = new Map<string, { name: string; phone: string }>();
  for (const r of rows) {
    try {
      const d = JSON.parse(r.data || '{}');
      map.set(r.id, {
        name: String(d.name || d.company_name || d.email || ''),
        phone: String(d.phone || ''),
      });
    } catch {
      // ignore malformed
    }
  }
  return map;
}

export async function runSmartReconcile(a: Access, input: unknown, idempotencyKey?: string) {
  await requireServices(a, ['reconciliation']);
  const d = autoReconcileInput.parse(input || {});
  const customers = await customerMap(a);

  // 1. Gather open invoices
  const invoiceRows = await dbAll(
    "SELECT id, data, created_at FROM ac_records WHERE org_id=? AND environment=? AND kind='invoices' ORDER BY created_at DESC LIMIT 150",
    [a.org, a.environment],
  );
  const balMap = await batchDocumentBalances(
    a,
    invoiceRows.map((r) => String(r.id)),
  );
  const openInvoices: Array<Record<string, unknown>> = [];
  for (const row of invoiceRows) {
    const bal = balMap.get(String(row.id)) || (await documentBalance(a, row.id));
    if (bal.currency !== d.currency || bal.outstanding_minor <= 0) continue;
    if (!['issued', 'partially_paid'].includes(bal.status)) continue;
    const raw = JSON.parse(row.data || '{}');
    const cust = customers.get(String(raw.customer_id || ''));
    openInvoices.push({
      id: bal.id,
      reference: String(raw.reference || raw.invoice_number || `INV-${bal.id.slice(0, 8).toUpperCase()}`),
      customer_id: raw.customer_id || null,
      customer_name: cust?.name || String(raw.customer_name || ''),
      customer_phone: cust?.phone || '',
      outstanding_minor: bal.outstanding_minor,
      total_minor: bal.total_minor,
      currency: bal.currency,
      due_date: raw.due_date || null,
      issued_at: raw.issued_on || row.created_at,
    });
  }

  // 2. Gather unallocated succeeded payment events
  const events = await dbAll(
    "SELECT e.id, e.amount_minor, e.currency, e.provider_ref, e.created_at, COALESCE((SELECT SUM(al.amount_minor) FROM ac_effective_allocations al WHERE al.event_id=e.id AND al.org_id=e.org_id AND al.environment=e.environment), 0) AS allocated_minor FROM ac_financial_events e WHERE e.org_id=? AND e.environment=? AND e.status='succeeded' AND e.currency=? ORDER BY e.created_at DESC LIMIT 100",
    [a.org, a.environment, d.currency],
  );
  const inflows: Array<Record<string, unknown>> = [];
  for (const ev of events) {
    const remaining = Number(ev.amount_minor || 0) - Number(ev.allocated_minor || 0);
    if (remaining <= 0) continue;
    inflows.push({
      id: ev.id,
      source_type: 'payment_event',
      reference: String(ev.provider_ref || ev.id.slice(0, 8)),
      counterparty: '',
      description: String(ev.provider_ref || ''),
      amount_minor: remaining,
      currency: ev.currency,
      occurred_at: ev.created_at,
    });
  }

  // 3. Gather imported inflow transactions (M-Pesa / Bank CSVs)
  const txns = await dbAll(
    "SELECT id, data, created_at FROM ac_records WHERE org_id=? AND environment=? AND kind='transactions' ORDER BY created_at DESC LIMIT 150",
    [a.org, a.environment],
  );
  for (const tx of txns) {
    try {
      const td = JSON.parse(tx.data || '{}');
      const cur = String(td.currency || d.currency).toUpperCase();
      if (cur !== d.currency) continue;
      const isInflow = ['inflow', 'credit', 'income', 'deposit', 'receipt'].includes(
        String(td.type || td.direction || '').toLowerCase(),
      );
      const amt = Number(td.amount_minor || 0);
      if (!isInflow || amt <= 0 || td.reconciled) continue;
      inflows.push({
        id: tx.id,
        source_type: 'transaction',
        reference: String(td.external_id || td.reference || tx.id.slice(0, 8)),
        counterparty: String(td.counterparty || ''),
        description: String(td.description || ''),
        amount_minor: amt,
        currency: cur,
        occurred_at: td.occurred_at || tx.created_at,
      });
    } catch {
      // ignore malformed
    }
  }

  const analysis = await runServicesEngine<any>({
    op: 'smart_reconcile_match',
    currency: d.currency,
    fee_tolerance_bps: d.fee_tolerance_bps,
    fee_tolerance_cap_minor: d.fee_tolerance_cap_minor,
    inflows,
    invoices: openInvoices,
  });

  const applied: Array<{ inflow_id: string; invoice_id: string; amount_minor: number; status: string }> = [];
  if (d.apply && Array.isArray(analysis.matches)) {
    const usedInvoices = new Set<string>();
    for (const m of analysis.matches) {
      const best = m.best_match;
      if (!best || best.score < d.min_score) continue;
      if (m.source_type !== 'payment_event') continue;
      if (usedInvoices.has(best.invoice_id)) continue;
      try {
        await allocatePayment(
          a,
          m.inflow_id,
          {
            allocations: [
              {
                document_id: best.invoice_id,
                amount_minor: best.suggested_allocate_minor,
              },
            ],
            reason: `Smart Auto-Reconcile (score ${best.score}%): ${(best.reasons || []).join('; ')}`,
          },
          `${idempotencyKey || randomUUID()}:${m.inflow_id}`,
        );
        usedInvoices.add(best.invoice_id);
        applied.push({
          inflow_id: m.inflow_id,
          invoice_id: best.invoice_id,
          amount_minor: best.suggested_allocate_minor,
          status: 'allocated',
        });
      } catch (err: any) {
        applied.push({
          inflow_id: m.inflow_id,
          invoice_id: best.invoice_id,
          amount_minor: best.suggested_allocate_minor,
          status: `skipped: ${err?.message || 'conflict'}`,
        });
      }
    }
    if (applied.length > 0) {
      await audit(a.org, a.actor, 'reconciliation.auto_matched', String(applied.length));
    }
  }

  return {
    ...analysis,
    applied,
    apply_requested: d.apply,
  };
}

export async function resolveReconciliationException(
  a: Access,
  exceptionId: string,
  input: unknown,
  idempotencyKey: string,
) {
  await requireServices(a, ['reconciliation']);
  const d = resolveExceptionInput.parse(input);
  const exc = await dbGet(
    'SELECT * FROM ac_exceptions WHERE id=? AND org_id=? AND environment=?',
    [exceptionId, a.org, a.environment],
  );
  if (!exc) fail(404, 'Reconciliation exception not found');

  let outcome: Record<string, unknown> = { action: d.action, reason: d.reason };
  if (d.action === 'allocate' || d.action === 'write_off_fee') {
    const docId = d.document_id;
    if (!docId) return fail(400, 'document_id is required to allocate an exception');
    const ev = exc.event_id
      ? await dbGet('SELECT * FROM ac_events WHERE id=? AND org_id=? AND environment=?', [
          exc.event_id,
          a.org,
          a.environment,
        ])
      : null;
    if (!ev) return fail(404, 'Linked payment event not found');
    const bal = await documentBalance(a, docId);
    const allocAmount = Math.min(d.amount_minor || Number(ev.amount_minor || 0), bal.outstanding_minor);
    if (allocAmount > 0) {
      await allocatePayment(
        a,
        ev.id,
        {
          allocations: [{ document_id: docId, amount_minor: allocAmount }],
          reason: d.reason,
        },
        idempotencyKey,
      );
    }
    if (d.action === 'write_off_fee' && bal.outstanding_minor > allocAmount) {
      const feeDiff = bal.outstanding_minor - allocAmount;
      const { addExpense } = await import('../operations/intelligence');
      const exp = await addExpense(a, {
        description: `Payment fee variance write-off (${d.reason})`,
        amount_minor: feeDiff,
        currency: bal.currency,
        occurred_on: now().slice(0, 10),
        category: 'fees',
      });
      outcome = { ...outcome, allocated_minor: allocAmount, fee_expense_id: exp.id, fee_variance_minor: feeDiff };
    } else {
      outcome = { ...outcome, allocated_minor: allocAmount };
    }
  } else if (d.action === 'create_expense') {
    const ev = exc.event_id
      ? await dbGet('SELECT * FROM ac_events WHERE id=? AND org_id=? AND environment=?', [
          exc.event_id,
          a.org,
          a.environment,
        ])
      : null;
    const { addExpense } = await import('../operations/intelligence');
    const exp = await addExpense(a, {
      description: `Reconciled expense: ${d.reason}`,
      amount_minor: d.amount_minor || Number(ev?.amount_minor || 100),
      currency: String(ev?.currency || 'KES'),
      occurred_on: now().slice(0, 10),
      category: 'other',
    });
    outcome = { ...outcome, expense_id: exp.id };
  }

  await dbRun(
    'UPDATE ac_exceptions SET status=? WHERE id=? AND org_id=? AND environment=?',
    ['resolved', exceptionId, a.org, a.environment],
  );
  await audit(a.org, a.actor, 'reconciliation.resolved', `${exceptionId}:${d.action}`);
  return { id: exceptionId, status: 'resolved', ...outcome };
}

export async function getDeepIntelligence(a: Access, currency = 'KES', windowDays = 90) {
  await requireServices(a, ['intelligence']);
  const cur = currencySchema.parse(currency || 'KES');
  const days = Math.max(7, Math.min(365, Number(windowDays) || 90));
  const today = now().slice(0, 10);

  const [invRows, expenses, payIntents, payDisputes, erpBills, erpSubs] = await Promise.all([
    dbAll(
      "SELECT id, data, created_at FROM ac_records WHERE org_id=? AND environment=? AND kind='invoices' ORDER BY created_at DESC LIMIT 300",
      [a.org, a.environment],
    ),
    all(a, 'expenses'),
    all(a, 'pay_intent'),
    all(a, 'pay_dispute'),
    dbAll(
      "SELECT data FROM ac_erp_objects WHERE org_id=? AND environment=? AND kind IN ('procurement_bill','supplier_bill') LIMIT 200",
      [a.org, a.environment],
    ).catch(() => []),
    dbAll(
      "SELECT data FROM ac_erp_objects WHERE org_id=? AND environment=? AND kind='subscription_contract' LIMIT 200",
      [a.org, a.environment],
    ).catch(() => []),
  ]);

  const deepBalMap = await batchDocumentBalances(
    a,
    invRows.map((r) => String(r.id)),
  );
  const invoices = [];
  for (const row of invRows) {
    const bal = deepBalMap.get(String(row.id)) || (await documentBalance(a, row.id));
    if (bal.currency !== cur || ['draft', 'voided'].includes(bal.status)) continue;
    const raw = JSON.parse(row.data || '{}');
    const due = String(raw.due_date || '');
    invoices.push({
      id: bal.id,
      total_minor: bal.total_minor,
      outstanding_minor: bal.outstanding_minor,
      overdue: bal.outstanding_minor > 0 && Boolean(due && due < today),
      issued_at: raw.issued_on || row.created_at,
    });
  }

  const curExpenses = expenses
    .filter((e) => String(e.currency || cur).toUpperCase() === cur && e.status !== 'archived')
    .map((e) => ({
      category: e.category || 'general',
      amount_minor: Number(e.amount_minor || 0),
      occurred_at: e.occurred_on || e.created_at,
    }));

  const curBills = erpBills
    .map((r) => {
      try {
        const d = JSON.parse(r.data || '{}');
        if (String(d.currency || cur).toUpperCase() !== cur) return null;
        const total = Number(d.total_minor || d.amount_minor || 0);
        const paid = Number(d.paid_minor || 0);
        return { total_minor: total, outstanding_minor: Math.max(0, total - paid) };
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  const curSubs = erpSubs
    .map((r) => {
      try {
        const d = JSON.parse(r.data || '{}');
        if (String(d.currency || cur).toUpperCase() !== cur) return null;
        return {
          status: d.status || 'active',
          amount_minor: Number(d.amount_minor || d.price_minor || 0),
          billing_interval: d.billing_interval || 'monthly',
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  const curIntents = payIntents.filter((p) => String(p.currency || cur).toUpperCase() === cur);
  const curDisputes = payDisputes.filter((p) => String(p.currency || cur).toUpperCase() === cur);

  return runServicesEngine<any>({
    op: 'compute_deep_intelligence',
    currency: cur,
    window_days: days,
    as_of: today,
    invoices,
    expenses: curExpenses,
    procurement_bills: curBills,
    pay_intents: curIntents,
    pay_disputes: curDisputes,
    subscriptions: curSubs,
  });
}

export async function runForecastCompare(a: Access, input: unknown) {
  await requireServices(a, ['forecasting']);
  const d = forecastCompareInput.parse(input || {});
  const cur = d.currency;
  const today = now().slice(0, 10);
  const customers = await customerMap(a);

  const [invRows, obligations, expenses, payIntents, crmRows, erpBills, erpSubs] = await Promise.all([
    dbAll(
      "SELECT id, data, created_at FROM ac_records WHERE org_id=? AND environment=? AND kind='invoices' ORDER BY created_at DESC LIMIT 200",
      [a.org, a.environment],
    ),
    all(a, 'obligations'),
    all(a, 'expenses'),
    all(a, 'pay_intent'),
    dbAll(
      "SELECT id, data, status FROM ac_crm_entries WHERE org_id=? AND environment=? AND status='open' LIMIT 100",
      [a.org, a.environment],
    ).catch(() => []),
    dbAll(
      "SELECT data FROM ac_erp_objects WHERE org_id=? AND environment=? AND kind IN ('procurement_bill','supplier_bill') LIMIT 100",
      [a.org, a.environment],
    ).catch(() => []),
    dbAll(
      "SELECT data FROM ac_erp_objects WHERE org_id=? AND environment=? AND kind='subscription_contract' LIMIT 100",
      [a.org, a.environment],
    ).catch(() => []),
  ]);

  const fcBalMap = await batchDocumentBalances(
    a,
    invRows.map((r) => String(r.id)),
  );
  const openInvoices = [];
  for (const row of invRows) {
    const bal = fcBalMap.get(String(row.id)) || (await documentBalance(a, row.id));
    if (bal.currency !== cur || bal.outstanding_minor <= 0) continue;
    if (!['issued', 'partially_paid'].includes(bal.status)) continue;
    const raw = JSON.parse(row.data || '{}');
    const cust = customers.get(String(raw.customer_id || ''));
    openInvoices.push({
      id: bal.id,
      reference: String(raw.reference || raw.invoice_number || `INV-${bal.id.slice(0, 8).toUpperCase()}`),
      customer_name: cust?.name || String(raw.customer_name || 'Customer'),
      outstanding_minor: bal.outstanding_minor,
      due_date: raw.due_date || null,
    });
  }

  const activeObs = obligations
    .filter((o) => o.status === 'active' && String(o.currency || cur).toUpperCase() === cur)
    .map((o) => ({
      id: o.id,
      description: o.description,
      amount_minor: Number(o.amount_minor || 0),
      next_due_date: o.next_due_date,
      cadence: o.recurrence || 'monthly',
    }));

  const apBills = erpBills
    .map((r) => {
      try {
        const b = JSON.parse(r.data || '{}');
        if (String(b.currency || cur).toUpperCase() !== cur) return null;
        const out = Math.max(0, Number(b.total_minor || b.amount_minor || 0) - Number(b.paid_minor || 0));
        return out > 0 ? { outstanding_minor: out, due_date: b.due_date || null } : null;
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  const pipeline = crmRows
    .map((r) => {
      try {
        const c = JSON.parse(r.data || '{}');
        if (String(c.currency || cur).toUpperCase() !== cur) return null;
        const val = Number(c.value_minor || c.amount_minor || 0);
        if (val <= 0) return null;
        return {
          value_minor: val,
          probability: Number(c.probability || 30),
          expected_close_date: c.expected_close_date || c.due_at || null,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  let mrrMinor = 0;
  for (const r of erpSubs) {
    try {
      const s = JSON.parse(r.data || '{}');
      if (String(s.currency || cur).toUpperCase() !== cur) continue;
      if (!['active', 'trialing'].includes(String(s.status || '').toLowerCase())) continue;
      const amt = Number(s.amount_minor || s.price_minor || 0);
      const interval = String(s.billing_interval || 'monthly').toLowerCase();
      mrrMinor += interval === 'yearly' ? Math.floor(amt / 12) : interval === 'quarterly' ? Math.floor(amt / 3) : amt;
    } catch {
      // ignore
    }
  }

  // Baseline daily outflow/inflow over last 90 days
  const curExpenses = expenses.filter((e) => String(e.currency || cur).toUpperCase() === cur && e.status !== 'archived');
  const curSettledPay = payIntents.filter((p) => p.status === 'succeeded' && String(p.currency || cur).toUpperCase() === cur);
  const dailyOut = Math.round(curExpenses.reduce((s, e) => s + Number(e.amount_minor || 0), 0) / 90);
  const dailyIn = Math.round(curSettledPay.reduce((s, p) => s + Number(p.amount_minor || 0), 0) / 90);
  const inferredCash =
    d.starting_balance_minor !== undefined && d.starting_balance_minor !== null
      ? d.starting_balance_minor
      : Math.max(0, curSettledPay.reduce((s, p) => s + Number(p.net_minor || p.amount_minor || 0), 0) - curExpenses.reduce((s, e) => s + Number(e.amount_minor || 0), 0));

  const res = await runServicesEngine<any>({
    op: 'compute_forecast_compare',
    currency: cur,
    horizon_days: d.horizon_days,
    starting_balance_minor: inferredCash,
    as_of: today,
    open_invoices: openInvoices,
    obligations: activeObs,
    procurement_bills: apBills,
    crm_pipeline: pipeline,
    subscriptions_mrr_minor: mrrMinor,
    daily_baseline_inflow_minor: dailyIn,
    daily_baseline_outflow_minor: dailyOut,
  });

  return {
    ...res,
    inputs_summary: {
      open_invoices_count: openInvoices.length,
      active_obligations_count: activeObs.length,
      ap_bills_count: apBills.length,
      crm_pipeline_count: pipeline.length,
      subscriptions_mrr_minor: mrrMinor,
    },
    open_invoices: openInvoices.slice(0, 25),
    upcoming_obligations: activeObs.slice(0, 25),
  };
}

export async function getCashFlowOverview(a: Access, currency = 'KES') {
  await requireServices(a, ['cash_flow']);
  const cur = currencySchema.parse(currency || 'KES');
  const [events, expenses, obligations, payIntents] = await Promise.all([
    dbAll(
      "SELECT id, amount_minor, currency, provider_ref, created_at FROM ac_financial_events WHERE org_id=? AND environment=? AND status='succeeded' AND currency=? ORDER BY created_at DESC LIMIT 200",
      [a.org, a.environment, cur],
    ),
    all(a, 'expenses'),
    all(a, 'obligations'),
    all(a, 'pay_intent'),
  ]);

  const syncedPayRefs = new Set(events.map((e) => String(e.provider_ref || '')));
  const inflows = [
    ...events.map((e) => ({
      category: 'sales',
      description: String(e.provider_ref || 'Payment settlement'),
      amount_minor: Number(e.amount_minor || 0),
    })),
    ...payIntents
      .filter(
        (p) =>
          p.status === 'succeeded' &&
          String(p.currency || cur).toUpperCase() === cur &&
          !syncedPayRefs.has(`payv2:${p.id}`),
      )
      .map((p) => ({
        category: 'sales',
        description: String(p.description || p.reference || 'AfriCore Pay'),
        amount_minor: Number(p.net_minor || p.amount_minor || 0),
      })),
  ];

  const curExpenses = expenses.filter((e) => String(e.currency || cur).toUpperCase() === cur && e.status !== 'archived');
  const curObs = obligations.filter((o) => String(o.currency || cur).toUpperCase() === cur);

  const statement = await runServicesEngine<any>({
    op: 'classify_cash_flow_statement',
    currency: cur,
    inflows,
    outflows: curExpenses.map((e) => ({
      category: e.category || 'general',
      description: e.description || '',
      amount_minor: Number(e.amount_minor || 0),
    })),
    obligations: curObs.map((o) => ({
      status: o.status || 'active',
      amount_minor: Number(o.amount_minor || 0),
      cadence: o.recurrence || 'monthly',
    })),
  });

  const today = now().slice(0, 10);
  const in30 = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const upcoming = curObs
    .filter((o) => o.status === 'active' && String(o.next_due_date || '') <= in30)
    .sort((x, y) => String(x.next_due_date || '').localeCompare(String(y.next_due_date || '')))
    .map((o) => ({
      id: o.id,
      description: o.description,
      category: o.category || 'other',
      amount_minor: Number(o.amount_minor || 0),
      currency: o.currency,
      next_due_date: o.next_due_date,
      recurrence: o.recurrence,
      overdue: Boolean(o.next_due_date && o.next_due_date < today),
    }));

  return {
    ...statement,
    upcoming_30d: upcoming,
    obligations: curObs,
  };
}
