import { dbAll, dbGet, dbRun } from '../db/adapter';
import type { Access } from '../platform/auth';
import { sumMinor } from './money';
const reject = (message: string): never => {
  throw Object.assign(new Error(message), { status: 409 });
};
export async function documentBalance(a: Access, id: string, asOf?: string) {
  const row = await dbGet(
    'SELECT data,kind FROM ac_records WHERE id=? AND org_id=? AND environment=?',
    [id, a.org, a.environment],
  );
  if (!row) reject('Document not found in this workspace');
  const document = JSON.parse(row.data);
  // SELECT * intentionally supports both the original migration-008 view and
  // the additive evidence classification installed by migration 019.
  const allocations = await dbAll(
    'SELECT * FROM ac_effective_allocations WHERE org_id=? AND environment=? AND document_id=?' +
      (asOf ? ' AND created_at<=?' : ''),
    [a.org, a.environment, id, ...(asOf ? [asOf + 'T23:59:59.999Z'] : [])],
  );
  const credits = await dbAll(
    'SELECT amount_minor FROM ac_credit_notes WHERE org_id=? AND environment=? AND invoice_id=?' +
      (asOf ? ' AND issued_on<=?' : ''),
    [a.org, a.environment, id, ...(asOf ? [asOf] : [])],
  );
  const paid_minor = sumMinor(allocations.map((r) => r.amount_minor)),
    credited_minor = sumMinor(credits.map((r) => r.amount_minor));
  const outstanding_minor = document.total_minor - paid_minor - credited_minor;
  if (paid_minor < 0 || credited_minor < 0 || outstanding_minor < 0)
    reject('Document balance requires financial review');
  const recorded_cash_paid_minor = sumMinor(
    allocations.filter((r) => r.evidence_kind === 'cash_observation').map((r) => r.amount_minor),
  );
  const provider_paid_minor = sumMinor(
    allocations
      .filter((r) => r.evidence_kind === undefined || r.evidence_kind === 'provider_event')
      .map((r) => r.amount_minor),
  );
  if (
    recorded_cash_paid_minor < 0 ||
    provider_paid_minor < 0 ||
    sumMinor([recorded_cash_paid_minor, provider_paid_minor]) !== paid_minor
  )
    reject('Document payment evidence requires financial review');
  const cash_returned_minor = sumMinor(
    allocations
      .filter((r) => r.evidence_kind === 'cash_observation' && Number(r.amount_minor) < 0)
      .map((r) => -Number(r.amount_minor)),
  );
  // Derive from immutable returns, never a client-writable release flag. A
  // reviewed credit can close the balance without erasing the return history.
  const collection_hold =
    cash_returned_minor > 0 && outstanding_minor > 0
      ? { reason: 'recorded_cash_return_requires_invoice_review', cash_returned_minor }
      : null;
  return {
    ...document,
    id,
    kind: row.kind,
    paid_minor,
    provider_paid_minor,
    recorded_cash_paid_minor,
    cash_returned_minor,
    collection_hold,
    credited_minor,
    outstanding_minor,
  };
}

/** Batched equivalent of documentBalance() that executes 3 chunked queries instead of 3*N. */
export async function batchDocumentBalances(
  a: Access,
  ids: string[],
  asOf?: string,
): Promise<Map<string, Awaited<ReturnType<typeof documentBalance>>>> {
  const result = new Map<string, Awaited<ReturnType<typeof documentBalance>>>();
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  if (uniqueIds.length === 0) return result;

  const CHUNK = 200;
  for (let start = 0; start < uniqueIds.length; start += CHUNK) {
    const chunk = uniqueIds.slice(start, start + CHUNK);
    const ph = chunk.map(() => '?').join(',');
    const [docRows, allocRows, creditRows] = await Promise.all([
      dbAll(
        `SELECT id, data, kind FROM ac_records WHERE org_id=? AND environment=? AND id IN (${ph})`,
        [a.org, a.environment, ...chunk],
      ),
      dbAll(
        `SELECT * FROM ac_effective_allocations WHERE org_id=? AND environment=? AND document_id IN (${ph})` +
          (asOf ? ' AND created_at<=?' : ''),
        [a.org, a.environment, ...chunk, ...(asOf ? [asOf + 'T23:59:59.999Z'] : [])],
      ),
      dbAll(
        `SELECT invoice_id, amount_minor FROM ac_credit_notes WHERE org_id=? AND environment=? AND invoice_id IN (${ph})` +
          (asOf ? ' AND issued_on<=?' : ''),
        [a.org, a.environment, ...chunk, ...(asOf ? [asOf] : [])],
      ),
    ]);

    const allocsByDoc = new Map<string, any[]>();
    for (const r of allocRows) {
      const key = String(r.document_id);
      const list = allocsByDoc.get(key);
      if (list) list.push(r);
      else allocsByDoc.set(key, [r]);
    }
    const creditsByDoc = new Map<string, any[]>();
    for (const r of creditRows) {
      const key = String(r.invoice_id);
      const list = creditsByDoc.get(key);
      if (list) list.push(r);
      else creditsByDoc.set(key, [r]);
    }

    for (const row of docRows) {
      const id = String(row.id);
      const document = JSON.parse(row.data);
      const allocations = allocsByDoc.get(id) || [];
      const credits = creditsByDoc.get(id) || [];
      const paid_minor = sumMinor(allocations.map((r) => r.amount_minor));
      const credited_minor = sumMinor(credits.map((r) => r.amount_minor));
      const outstanding_minor = document.total_minor - paid_minor - credited_minor;
      if (paid_minor < 0 || credited_minor < 0 || outstanding_minor < 0)
        reject('Document balance requires financial review');
      const recorded_cash_paid_minor = sumMinor(
        allocations.filter((r) => r.evidence_kind === 'cash_observation').map((r) => r.amount_minor),
      );
      const provider_paid_minor = sumMinor(
        allocations
          .filter((r) => r.evidence_kind === undefined || r.evidence_kind === 'provider_event')
          .map((r) => r.amount_minor),
      );
      if (
        recorded_cash_paid_minor < 0 ||
        provider_paid_minor < 0 ||
        sumMinor([recorded_cash_paid_minor, provider_paid_minor]) !== paid_minor
      )
        reject('Document payment evidence requires financial review');
      const cash_returned_minor = sumMinor(
        allocations
          .filter((r) => r.evidence_kind === 'cash_observation' && Number(r.amount_minor) < 0)
          .map((r) => -Number(r.amount_minor)),
      );
      const collection_hold =
        cash_returned_minor > 0 && outstanding_minor > 0
          ? { reason: 'recorded_cash_return_requires_invoice_review', cash_returned_minor }
          : null;
      result.set(id, {
        ...document,
        id,
        kind: row.kind,
        paid_minor,
        provider_paid_minor,
        recorded_cash_paid_minor,
        cash_returned_minor,
        collection_hold,
        credited_minor,
        outstanding_minor,
      });
    }
  }
  return result;
}
export async function refreshDocument(a: Access, id: string) {
  const d = await documentBalance(a, id);
  const status = ['draft', 'voided', 'cancelled'].includes(d.status)
    ? d.status
    : d.credited_minor === d.total_minor
      ? 'credited'
      : d.outstanding_minor === 0
        ? 'paid'
        : d.paid_minor > 0
          ? 'partially_paid'
          : d.kind === 'orders'
            ? 'awaiting_payment'
            : 'issued';
  const next = { ...d, status, ...(d.kind === 'orders' ? { payment_status: status } : {}) };
  await dbRun(
    'UPDATE ac_records SET data=?,updated_at=? WHERE id=? AND org_id=? AND environment=?',
    [JSON.stringify(next), new Date().toISOString(), id, a.org, a.environment],
  );
  if (d.kind === 'invoices' && status === 'paid' && d.status !== 'paid') {
    const { emit } = await import('../operations/events');
    await emit(a, 'invoice.paid', {
      id,
      customer_id: d.customer_id,
      credited_minor: d.credited_minor,
      schema_version: 1,
    });
  }
  if (d.order_id) {
    const order = await dbGet(
      "SELECT data FROM ac_records WHERE id=? AND org_id=? AND environment=? AND kind='orders'",
      [d.order_id, a.org, a.environment],
    );
    if (order)
      await dbRun(
        'UPDATE ac_records SET data=?,updated_at=? WHERE id=? AND org_id=? AND environment=?',
        [
          JSON.stringify({
            ...JSON.parse(order.data),
            payment_status: status,
            paid_minor: d.paid_minor,
            credited_minor: d.credited_minor,
          }),
          new Date().toISOString(),
          d.order_id,
          a.org,
          a.environment,
        ],
      );
  }
  return next;
}
