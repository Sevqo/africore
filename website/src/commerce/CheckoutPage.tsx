import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { api } from '../lib/api-client';

const money = (n: number, currency = 'KES') =>
  new Intl.NumberFormat('en-KE', { style: 'currency', currency }).format(
    n / (['UGX', 'RWF'].includes(currency) ? 1 : 100),
  );

export function Checkout() {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState(''),
    [result, setResult] = useState<any>(null),
    [busy, setBusy] = useState(false);
  const token = location.pathname.split('/').pop();
  const load = () =>
    api('/api/v1/checkout/' + token)
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  async function pay(scenario: string) {
    setBusy(true);
    setError('');
    try {
      setResult(await api('/api/v1/checkout/' + token + '/pay', 'POST', { scenario }));
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="checkout-page">
      <Logo />
      <main className="checkout-card">
        <span className="badge">Sandbox checkout · No real funds move</span>
        {error ? (
          <div className="alert error" role="alert">
            {error}
          </div>
        ) : null}
        {data ? (
          <>
            <p>Payment to</p>
            <h1>{data.merchant}</h1>
            <p>{data.reference}</p>
            <div className="checkout-total">{money(data.amount_minor, data.currency)}</div>
            <ul>
              {data.items.map((i: any, n: number) => (
                <li key={n}>
                  {i.description} <span>× {i.quantity}</span>
                </li>
              ))}
            </ul>
            <p>
              Status: <strong>{data.status.replaceAll('_', ' ')}</strong>
            </p>
            {(data.can_pay ??
              ![
                'expired',
                'cancelled',
                'paid',
                'partially_paid',
                'credited',
                'reversed',
                'refunded',
              ].includes(data.status)) && (
              <>
                <label className="field">
                  <span>Sandbox outcome</span>
                  <select id="scenario">
                    <option value="success">Successful payment</option>
                    <option value="failed">Failed payment</option>
                    <option value="delayed">Delayed confirmation</option>
                    <option value="partial">Partial payment</option>
                    <option value="duplicate">Duplicate provider event</option>
                  </select>
                </label>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    pay((document.getElementById('scenario') as HTMLSelectElement).value)
                  }
                >
                  {busy ? (
                    'Processing…'
                  ) : (
                    <>
                      Simulate payment <Icon name="right" />
                    </>
                  )}
                </button>
              </>
            )}
            {['paid', 'credited'].includes(data.status) && (
              <p role="status">
                This invoice is settled. No further payment is needed. Historical payment evidence
                remains available below.
              </p>
            )}
            {data.status === 'partially_paid' && (
              <p>
                A partial payment is recorded. Ask the merchant for a new request covering the
                remaining invoice balance; this receipt cannot be charged again.
              </p>
            )}
            {data.payment_unavailable_reason === 'request_exceeds_remaining_balance' && (
              <p>
                This request exceeds the remaining invoice balance. Ask the merchant for a new link;
                the original request amount has not been changed.
              </p>
            )}
            {data.payment_unavailable_reason === 'recorded_cash_return_requires_invoice_review' && (
              <p role="status">
                Payment is paused while the merchant reviews an invoice correction for recorded cash
                returned. Do not make another payment for that returned amount.
              </p>
            )}
            {data.receipts?.length > 0 && (
              <section aria-label="Payment evidence">
                <h2>Payment evidence</h2>
                {data.receipts.map((receipt: any) => (
                  <article key={receipt.id}>
                    <p>
                      {money(receipt.amount_minor, receipt.currency)} · {receipt.status} ·{' '}
                      {new Date(receipt.occurred_at).toLocaleString()}
                    </p>
                    <p>
                      {receipt.effect === 'requires_review'
                        ? 'Reversal evidence awaits merchant review. The original settlement has not been reversed.'
                        : receipt.effect === 'applied_return'
                          ? 'Confirmed return applied to the original payment.'
                          : 'Recorded payment confirmation.'}
                    </p>
                  </article>
                ))}
                <small>{data.receipt_coverage}</small>
              </section>
            )}
            {data.request_status === 'paid' && (
              <details>
                <summary>Sandbox evidence test</summary>
                <p>
                  This reports an unlinked reversal for merchant review. It does not refund money or
                  change invoice allocations. A linked simulator return is performed by authorized
                  staff in Payment activity.
                </p>
                <button
                  className="secondary-button"
                  disabled={busy || result?.reconciliation === 'reversal_requires_review'}
                  onClick={() => pay('reversed')}
                >
                  Report reversal evidence for review
                </button>
              </details>
            )}
            {result && (
              <div className="alert" role="status">
                {result.duplicate
                  ? 'Duplicate ignored safely.'
                  : result.status === 'pending'
                    ? 'Awaiting confirmation. Choose success to complete the delayed test.'
                    : result.reconciliation === 'reversal_requires_review'
                      ? 'Reversal evidence recorded for merchant review. The invoice settlement remains unchanged until an authorized linked return is confirmed.'
                      : `Provider: ${result.status}. Reconciliation: ${result.reconciliation}.`}
              </div>
            )}
            <small>
              Need help? Contact the merchant through your existing trusted channel. This checkout
              is an evaluation and does not initiate M-Pesa.
            </small>
          </>
        ) : (
          <p role="status">Loading checkout…</p>
        )}
      </main>
    </div>
  );
}
