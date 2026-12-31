import { useEffect, useState, type FormEvent } from 'react';
import { Logo } from '../components/Logo';
import { money } from '../operations/UI';
import { parseMoney } from '../../../src/finance/money';

const RAIL_LABELS: Record<string, { label: string; flow: string }> = {
  mpesa_stk: { label: 'M-Pesa STK Push', flow: 'Phone prompt' },
  stripe: { label: 'Stripe Card Checkout', flow: 'Card / Redirect' },
  apple_pay: { label: 'Apple Pay', flow: 'Express wallet' },
  google_pay: { label: 'Google Pay', flow: 'Express wallet' },
  paystack: { label: 'Paystack', flow: 'Cards · Bank · M-Pesa' },
  flutterwave: { label: 'Flutterwave', flow: 'Pan-African checkout' },
  pesapal: { label: 'Pesapal', flow: 'East Africa checkout' },
  airtel_money: { label: 'Airtel Money', flow: 'Phone prompt' },
  mtn_momo: { label: 'MTN MoMo', flow: 'Phone prompt' },
  paypal: { label: 'PayPal', flow: 'Wallet redirect' },
  pesalink_bank: { label: 'PesaLink / Instant Bank', flow: 'Bank transfer' },
  card_3ds: { label: 'Visa / Mastercard (3DS)', flow: '3DS Card' },
  protected_escrow: { label: 'AfriCore Protected Escrow', flow: 'Milestone escrow' },
};

export function PublicPayLink({ slug }: { slug: string }) {
  const [link, setLink] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rail, setRail] = useState('mpesa_stk');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    fetch(`/api/public/pay/${encodeURIComponent(slug)}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.message || 'Payment link unavailable');
        return body;
      })
      .then((data) => {
        if (!alive) return;
        setLink(data);
        if (Array.isArray(data.allowed_rails) && data.allowed_rails[0]) {
          setRail(data.allowed_rails[0]);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError((err as Error).message);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  async function submitCheckout(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!link) return;
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const amountMinor =
        link.amount_minor != null
          ? Number(link.amount_minor)
          : parseMoney(String(fd.get('amount') || '0'), link.currency);
      const res = await fetch(`/api/public/pay/${encodeURIComponent(slug)}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount_minor: amountMinor,
          rail,
          payer_name: String(fd.get('payer_name') || '').trim(),
          payer_ref: String(fd.get('payer_ref') || '').trim(),
          outcome: String(fd.get('outcome') || 'succeed'),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Checkout failed');
      setReceipt(body);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 520, margin: '36px auto', padding: '0 16px' }}>
      <div style={{ marginBottom: 20 }}>
        <Logo />
      </div>
      <section className="panel">
        {loading ? (
          <p>Loading AfriCore Pay checkout…</p>
        ) : error && !link ? (
          <>
            <h1>Payment link unavailable</h1>
            <p role="alert" className="alert error">{error}</p>
            <a className="secondary-button" href="/">Return to AfriCore</a>
          </>
        ) : receipt ? (
          <>
            <span className="badge">AfriCore Pay · {receipt.status}</span>
            <h1 style={{ marginTop: 10 }}>
              {receipt.status === 'succeeded' ? 'Payment confirmed' : `Payment ${receipt.status}`}
            </h1>
            <p>
              Reference <code>{receipt.reference}</code> ·{' '}
              <strong>{money(receipt.amount_minor, receipt.currency)}</strong> via{' '}
              {receipt.rail_name}
            </p>
            <p style={{ fontSize: 13, color: '#64748b' }}>
              Merchant: {link.merchant_name} · Flow: {receipt.checkout_flow}
            </p>
            <button type="button" className="secondary-button" onClick={() => setReceipt(null)}>
              Make another test payment
            </button>
          </>
        ) : (
          <>
            <span className="badge">
              {link.merchant_name} · {link.environment === 'sandbox' ? 'Sandbox Checkout' : 'Live Gated'}
            </span>
            <h1 style={{ marginTop: 8, marginBottom: 4 }}>{link.title}</h1>
            {link.description && <p style={{ color: '#475569', marginTop: 0 }}>{link.description}</p>}
            {link.amount_minor != null && (
              <p style={{ fontSize: 26, fontWeight: 700, margin: '12px 0' }}>
                {money(link.amount_minor, link.currency)}
              </p>
            )}
            <p style={{ fontSize: 12.5, color: '#64748b', marginTop: 0 }}>{link.sandbox_notice}</p>
            {error && <p role="alert" className="alert error">{error}</p>}
            <form onSubmit={submitCheckout}>
              {link.amount_minor == null && (
                <label style={{ display: 'block', marginBottom: 12 }}>
                  Amount ({link.currency})
                  <input name="amount" required placeholder="1500.00" />
                </label>
              )}
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Choose payment method</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                  {(link.allowed_rails || []).map((r: string) => {
                    const meta = RAIL_LABELS[r] || { label: r, flow: 'Unified checkout' };
                    const selected = rail === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRail(r)}
                        style={{
                          textAlign: 'left',
                          padding: '10px 12px',
                          borderRadius: 8,
                          border: selected ? '2px solid #166534' : '1px solid #d1d5db',
                          background: selected ? '#f0fdf4' : '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{meta.label}</div>
                        <div style={{ fontSize: 11.5, color: '#64748b' }}>{meta.flow}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
              <label style={{ display: 'block', marginBottom: 10 }}>
                Your name
                <input name="payer_name" required placeholder="Jane Wanjiku" />
              </label>
              <label style={{ display: 'block', marginBottom: 10 }}>
                Phone or email reference
                <input name="payer_ref" required placeholder="+254712345678 or jane@example.com" />
              </label>
              {link.environment === 'sandbox' && (
                <label style={{ display: 'block', marginBottom: 14 }}>
                  Sandbox simulation outcome
                  <select name="outcome" defaultValue="succeed">
                    <option value="succeed">Confirm payment (Succeeded)</option>
                    <option value="pending">Leave awaiting confirmation (Pending)</option>
                    <option value="fail">Simulate decline (Failed)</option>
                  </select>
                </label>
              )}
              <button type="submit" className="button" disabled={busy} style={{ width: '100%' }}>
                {busy ? 'Processing…' : `Pay with ${(RAIL_LABELS[rail]?.label || rail)}`}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
