import { useState } from 'react';
import { money as formatMinor } from '../operations/UI';

type Call = (suffix: string, method?: string, body?: unknown) => Promise<any>;

export function ReconciliationWorkbench({
  data,
  currency = 'KES',
  environment,
  call,
  onReload,
}: {
  data: any;
  currency?: string;
  environment: string;
  call: Call;
  onReload: () => void;
}) {
  const [scan, setScan] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolveAction, setResolveAction] = useState<'allocate' | 'write_off_fee' | 'create_expense' | 'dismiss'>('dismiss');
  const [resolveDocId, setResolveDocId] = useState('');
  const [resolveReason, setResolveReason] = useState('');

  async function runAutoMatch(apply: boolean) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await call('/reconciliation/auto-match', 'POST', {
        currency,
        apply,
        min_score: 75,
      });
      setScan(res);
      if (apply) {
        const allocated = (res.applied || []).filter((a: any) => a.status === 'allocated').length;
        setNotice(
          allocated > 0
            ? `Auto-matched and allocated ${allocated} high-confidence payment${allocated === 1 ? '' : 's'}.`
            : 'No high-confidence unallocated payment events needed automatic allocation.',
        );
        onReload();
      } else {
        setNotice(
          `Analyzed ${res.inflows_analyzed || 0} unallocated inflows against ${res.open_invoices || 0} open invoices.`,
        );
      }
    } catch (e: any) {
      setError(e?.message || 'Unable to run smart reconciliation.');
    } finally {
      setBusy(false);
    }
  }

  async function submitResolution(exceptionId: string) {
    if (resolveReason.trim().length < 3) {
      setError('Enter a clear resolution note (at least 3 characters).');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await call(`/reconciliation/${exceptionId}/resolve`, 'POST', {
        action: resolveAction,
        ...(resolveDocId ? { document_id: resolveDocId } : {}),
        reason: resolveReason.trim(),
      });
      setNotice('Reconciliation exception resolved and recorded in the audit log.');
      setResolvingId(null);
      setResolveDocId('');
      setResolveReason('');
      onReload();
    } catch (e: any) {
      setError(e?.message || 'Unable to resolve exception.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="service-marketplace">
      <section className="panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0 }}>Smart Reconciliation Workbench</h2>
            <p style={{ margin: '4px 0 0', color: '#475569', fontSize: 13 }}>
              Matches AfriCore Pay settlements, confirmed payment events, and imported M-Pesa/Bank statement inflows against open invoices with fee-tolerance &amp; installment detection.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="secondary-button" disabled={busy} onClick={() => runAutoMatch(false)}>
              {busy ? 'Scanning…' : 'Preview Smart Matches'}
            </button>
            <button className="button" disabled={busy} onClick={() => runAutoMatch(true)}>
              Auto-Match High Confidence
            </button>
          </div>
        </div>
        {error && <p className="alert error" role="alert" style={{ marginTop: 10 }}>{error}</p>}
        {notice && <p className="alert" role="status" style={{ marginTop: 10 }}>{notice}</p>}

        {scan && (
          <div style={{ marginTop: 14 }}>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, marginBottom: 10 }}>
              <span><strong>{scan.inflows_analyzed || 0}</strong> unallocated inflows</span>
              <span><strong>{scan.open_invoices || 0}</strong> open invoices</span>
              <span><strong>{scan.high_confidence_count || 0}</strong> high-confidence matches</span>
              {scan.installment_groups?.length > 0 && (
                <span><strong>{scan.installment_groups.length}</strong> multi-payment installment sets</span>
              )}
            </div>
            {(scan.matches || []).length > 0 ? (
              scan.matches.map((m: any) => (
                <div className="list-row" key={m.inflow_id}>
                  <div>
                    <strong>{m.reference || m.inflow_id.slice(0, 8)}</strong>
                    <span style={{ marginLeft: 8, fontSize: 12, color: '#64748b' }}>
                      {m.source_type === 'transaction' ? 'Imported statement' : 'Payment event'} · {formatMinor(m.amount_minor, currency)}
                    </span>
                    <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                      Best match: <strong>{m.best_match?.invoice_reference}</strong>
                      {m.best_match?.customer_name ? ` (${m.best_match.customer_name})` : ''} ·{' '}
                      {(m.best_match?.reasons || []).join(' · ')}
                      {m.best_match?.fee_variance_minor > 0 && (
                        <span> · Fee variance: {formatMinor(m.best_match.fee_variance_minor, currency)}</span>
                      )}
                    </div>
                  </div>
                  <span className="badge">
                    {m.best_match?.score}% ({m.best_match?.confidence})
                  </span>
                </div>
              ))
            ) : (
              <p className="muted">No unallocated candidate matches found for {currency}.</p>
            )}
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Matched allocations</h2>
        <p className="muted">
          {data?.allocations?.length || 0} verified allocations in {environment}.
        </p>
        {(data?.allocations || []).length ? (
          data.allocations.map((r: any) => (
            <div className="list-row" key={r.id}>
              <div>
                <strong>Invoice {String(r.document_id || '').slice(0, 8).toUpperCase()}</strong>
                <span style={{ marginLeft: 8, fontSize: 12, color: '#64748b' }}>
                  Event {String(r.event_id || '').slice(0, 8)}
                </span>
              </div>
              <strong>{formatMinor(Number(r.amount_minor || 0), currency)}</strong>
            </div>
          ))
        ) : (
          <p className="muted">No verified allocations recorded yet.</p>
        )}
      </section>

      <section className="panel">
        <h2>Exception queue</h2>
        {data?.exceptions?.length ? (
          data.exceptions.map((r: any) => (
            <div key={r.id} style={{ borderBottom: '1px solid #e2e8f0', padding: '10px 0' }}>
              <div className="list-row" style={{ borderBottom: 'none', padding: 0 }}>
                <div>
                  <strong>{String(r.reason || '').replaceAll('_', ' ')}</strong>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                    Event {String(r.event_id || '').slice(0, 8)} · Status: {r.status}
                  </p>
                </div>
                {r.status === 'pending_review' && (
                  <button
                    className="secondary-button"
                    onClick={() => {
                      setResolvingId(resolvingId === r.id ? null : r.id);
                      setResolveReason('');
                    }}
                  >
                    {resolvingId === r.id ? 'Close' : 'Resolve'}
                  </button>
                )}
              </div>
              {resolvingId === r.id && (
                <div style={{ marginTop: 10, padding: 12, background: '#f8fafc', borderRadius: 8, display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <select value={resolveAction} onChange={(e) => setResolveAction(e.target.value as any)}>
                      <option value="dismiss">Dismiss / Mark Reviewed</option>
                      <option value="allocate">Allocate to Invoice</option>
                      <option value="write_off_fee">Allocate + Write Off Fee Variance</option>
                      <option value="create_expense">Record as Expense</option>
                    </select>
                    {(resolveAction === 'allocate' || resolveAction === 'write_off_fee') && (
                      <input
                        value={resolveDocId}
                        onChange={(e) => setResolveDocId(e.target.value)}
                        placeholder="Target Invoice UUID"
                        style={{ minWidth: 240 }}
                      />
                    )}
                    <input
                      value={resolveReason}
                      onChange={(e) => setResolveReason(e.target.value)}
                      placeholder="Audit note / reason (min 3 chars)"
                      style={{ flex: 1, minWidth: 220 }}
                    />
                    <button className="button" disabled={busy} onClick={() => submitResolution(r.id)}>
                      Confirm Resolution
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        ) : (
          <p className="muted">No reconciliation exceptions pending review.</p>
        )}
      </section>
    </div>
  );
}
