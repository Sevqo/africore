import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Field, money, type API } from '../operations/UI';
import { parseMoney } from '../../../src/finance/money';

type PayTab = 'intents' | 'links' | 'radar' | 'splits' | 'disputes';

const CURRENCIES = ['KES', 'USD', 'EUR', 'GBP', 'UGX', 'TZS', 'RWF'];
const RAILS = [
  { id: 'mpesa_stk', label: 'M-Pesa STK Push' },
  { id: 'airtel_money', label: 'Airtel Money' },
  { id: 'mtn_momo', label: 'MTN MoMo' },
  { id: 'pesalink_bank', label: 'PesaLink / Instant Bank' },
  { id: 'card_3ds', label: 'Visa / Mastercard (3DS)' },
  { id: 'protected_escrow', label: 'AfriCore Protected Escrow' },
];

export function AfriCorePayHub({
  api,
  scope,
  writable,
}: {
  api: API;
  scope: string;
  writable: boolean;
}) {
  const [tab, setTab] = useState<PayTab>('intents');
  const [currency, setCurrency] = useState('KES');
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api(`/pay/overview?currency=${encodeURIComponent(currency)}`);
      setOverview(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api, currency]);

  useEffect(() => {
    void load();
  }, [scope, load]);

  async function createIntent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const cur = String(fd.get('currency') || currency);
    setBusy(true);
    setError('');
    try {
      const created = await api(
        '/pay/intents',
        'POST',
        {
          amount_minor: parseMoney(String(fd.get('amount') || '0'), cur),
          currency: cur,
          rail: String(fd.get('rail') || '') || undefined,
          description: String(fd.get('description') || '').trim(),
          payer_name: String(fd.get('payer_name') || '').trim(),
          payer_ref: String(fd.get('payer_ref') || '').trim(),
          apply_splits: true,
        },
        { 'Idempotency-Key': crypto.randomUUID() },
      );
      form.reset();
      setNotice(
        `Payment Intent ${created.reference} created · Routed via ${created.rail_name} · Radar score ${created.radar?.risk_score ?? 0}/100 (${created.radar?.verdict || 'allow'}).`,
      );
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function simulateIntent(id: string, action: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/pay/intents/${id}/simulate`, 'POST', { action });
      setNotice(`Sandbox intent action '${action}' recorded.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createLink(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const cur = String(fd.get('currency') || currency);
    const rawAmt = String(fd.get('amount') || '').trim();
    setBusy(true);
    setError('');
    try {
      await api('/pay/links', 'POST', {
        title: String(fd.get('title') || '').trim(),
        description: String(fd.get('description') || '').trim(),
        currency: cur,
        amount_minor: rawAmt ? parseMoney(rawAmt, cur) : null,
        allowed_rails: ['mpesa_stk', 'airtel_money', 'pesalink_bank', 'card_3ds'],
        reusable: true,
      });
      form.reset();
      setNotice('Reusable Payment Link created.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createRadar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const ruleType = String(fd.get('rule_type') || 'max_amount_minor');
    setBusy(true);
    setError('');
    try {
      await api('/pay/radar/rules', 'POST', {
        name: String(fd.get('name') || '').trim(),
        rule_type: ruleType,
        action: String(fd.get('action') || 'review'),
        threshold_minor:
          ruleType === 'max_amount_minor'
            ? parseMoney(String(fd.get('threshold') || '0'), currency)
            : undefined,
        threshold_count:
          ruleType === 'max_hourly_velocity'
            ? Math.max(1, Number(fd.get('threshold') || 5))
            : undefined,
        match_value:
          ruleType === 'block_currency' || ruleType === 'block_rail'
            ? String(fd.get('match_value') || '').trim()
            : undefined,
        enabled: true,
      });
      form.reset();
      setNotice('AfriCore Radar rule saved.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createSplit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const shareType = String(fd.get('share_type') || 'bps');
    setBusy(true);
    setError('');
    try {
      await api('/pay/splits', 'POST', {
        recipient_name: String(fd.get('recipient_name') || '').trim(),
        recipient_account: String(fd.get('recipient_account') || '').trim(),
        share_type: shareType,
        share_bps: shareType === 'bps' ? Math.round(Number(fd.get('value') || 0) * 100) : 0,
        fixed_minor:
          shareType === 'fixed_minor' ? parseMoney(String(fd.get('value') || '0'), currency) : 0,
        enabled: true,
      });
      form.reset();
      setNotice('Split payout rule saved.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function openDispute(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await api('/pay/disputes', 'POST', {
        intent_id: String(fd.get('intent_id') || ''),
        reason: String(fd.get('reason') || 'general'),
        summary: String(fd.get('summary') || '').trim(),
      });
      form.reset();
      setNotice('Dispute opened and queued for evidence submission.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const t = overview?.treasury;
  const succeededIntents = (overview?.intents || []).filter((i: any) => i.status === 'succeeded');

  return (
    <section className="panel" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ margin: 0 }}>AfriCore Pay Orchestration</h2>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
            Multi-rail smart routing (M-Pesa, Airtel, MTN MoMo, PesaLink, 3DS Cards, Escrow), Radar fraud rules, split payouts &amp; dispute vault.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select
            aria-label="Pay treasury currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => void load()}>
            Refresh
          </button>
        </div>
      </div>

      {error && <p role="alert" className="alert error" style={{ marginTop: 10 }}>{error}</p>}
      {notice && <p role="status" className="alert" style={{ marginTop: 10 }}>{notice}</p>}

      {t && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: 10,
            marginTop: 12,
          }}
        >
          <div style={{ padding: 10, border: '1px solid #e2e8f0', borderRadius: 8 }}>
            <div style={{ fontSize: 11.5, color: '#64748b' }}>Gross settled ({currency})</div>
            <strong style={{ fontSize: 17 }}>{money(t.gross_volume_minor, currency)}</strong>
          </div>
          <div style={{ padding: 10, border: '1px solid #e2e8f0', borderRadius: 8 }}>
            <div style={{ fontSize: 11.5, color: '#64748b' }}>Net after rail fees</div>
            <strong style={{ fontSize: 17 }}>{money(t.net_settlement_minor, currency)}</strong>
          </div>
          <div style={{ padding: 10, border: '1px solid #e2e8f0', borderRadius: 8 }}>
            <div style={{ fontSize: 11.5, color: '#64748b' }}>Approval rate</div>
            <strong style={{ fontSize: 17 }}>{((t.approval_rate_bps || 0) / 100).toFixed(1)}%</strong>
          </div>
          <div style={{ padding: 10, border: '1px solid #e2e8f0', borderRadius: 8 }}>
            <div style={{ fontSize: 11.5, color: '#64748b' }}>Pending Radar / Disputes</div>
            <strong style={{ fontSize: 17 }}>
              {money((t.pending_review_minor || 0) + (t.disputed_open_minor || 0), currency)}
            </strong>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 14, marginBottom: 12 }}>
        {(
          [
            ['intents', `Payment Intents (${overview?.intents?.length || 0})`],
            ['links', `Payment Links (${overview?.links?.length || 0})`],
            ['radar', `Radar Risk (${overview?.radar_rules?.length || 0})`],
            ['splits', `Split Payouts (${overview?.split_rules?.length || 0})`],
            ['disputes', `Disputes (${overview?.disputes?.length || 0})`],
          ] as [PayTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={tab === id ? 'button' : 'secondary-button'}
            style={{ padding: '6px 12px', fontSize: 12.5 }}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && !overview ? (
        <p role="status">Loading AfriCore Pay…</p>
      ) : tab === 'intents' ? (
        <div style={{ display: 'grid', gap: 14 }}>
          {writable && (
            <form onSubmit={createIntent} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <Field label="Description">
                <input name="description" placeholder="e.g. Order #1042" required />
              </Field>
              <Field label={`Amount (${currency})`}>
                <input name="amount" type="number" step="0.01" min="0.01" required />
              </Field>
              <Field label="Currency">
                <select name="currency" defaultValue={currency}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Preferred rail">
                <select name="rail" defaultValue="">
                  <option value="">Auto Smart Route</option>
                  {RAILS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
              </Field>
              <Field label="Payer phone / email">
                <input name="payer_ref" placeholder="+2547... or email" />
              </Field>
              <button type="submit" className="button" disabled={busy}>Create Intent</button>
            </form>
          )}

          {(overview?.intents || []).length === 0 ? (
            <p style={{ color: '#64748b' }}>No payment intents yet. Create one above to test multi-rail routing, Radar risk scoring, and automatic splits.</p>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {(overview?.intents || []).slice(0, 20).map((it: any) => (
                <div
                  key={it.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                    padding: '10px 12px',
                    border: '1px solid #e2e8f0',
                    borderRadius: 8,
                  }}
                >
                  <div>
                    <strong>{it.reference}</strong> · {it.description}
                    <div style={{ fontSize: 12, color: '#64748b' }}>
                      {it.rail_name} · Fee {money(it.fee_minor, it.currency)} · Net {money(it.merchant_net_minor ?? it.net_minor, it.currency)} · Radar {it.radar?.risk_score ?? 0}/100 ({it.radar?.risk_level || 'normal'})
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong>{money(it.amount_minor, it.currency)}</strong>
                    <span className="badge">{it.status}</span>
                    {writable && it.status === 'requires_review' && (
                      <>
                        <button type="button" className="button" disabled={busy} onClick={() => void simulateIntent(it.id, 'approve_review')}>Approve Radar</button>
                        <button type="button" className="secondary-button" disabled={busy} onClick={() => void simulateIntent(it.id, 'reject_review')}>Block</button>
                      </>
                    )}
                    {writable && it.status === 'requires_action' && (
                      <>
                        <button type="button" className="button" disabled={busy} onClick={() => void simulateIntent(it.id, 'succeed')}>Simulate Paid</button>
                        <button type="button" className="secondary-button" disabled={busy} onClick={() => void simulateIntent(it.id, 'fail')}>Fail</button>
                      </>
                    )}
                    {writable && it.status === 'succeeded' && (
                      <button type="button" className="secondary-button" disabled={busy} onClick={() => void simulateIntent(it.id, 'refund')}>Refund</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'links' ? (
        <div style={{ display: 'grid', gap: 12 }}>
          {writable && (
            <form onSubmit={createLink} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <Field label="Link title">
                <input name="title" placeholder="e.g. Monthly Retainer" required />
              </Field>
              <Field label="Fixed amount (blank = customer chooses)">
                <input name="amount" type="number" step="0.01" min="0" />
              </Field>
              <Field label="Currency">
                <select name="currency" defaultValue={currency}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <button type="submit" className="button" disabled={busy}>Create Payment Link</button>
            </form>
          )}
          {(overview?.links || []).map((l: any) => (
            <div
              key={l.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                padding: '10px 12px',
                border: '1px solid #e2e8f0',
                borderRadius: 8,
              }}
            >
              <div>
                <strong>{l.title}</strong> · {l.amount_minor ? money(l.amount_minor, l.currency) : `Flexible (${l.currency})`}
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  <code>{window.location.origin}{l.checkout_path}</code> · {(l.allowed_rails || []).join(', ')}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`${window.location.origin}${l.checkout_path}`);
                    setNotice('Payment link copied.');
                  }}
                >
                  Copy URL
                </button>
                {writable && (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={async () => {
                      await api(`/pay/links/${l.id}`, 'PATCH', { active: !l.active });
                      await load();
                    }}
                  >
                    {l.active ? 'Pause' : 'Activate'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : tab === 'radar' ? (
        <div style={{ display: 'grid', gap: 12 }}>
          {writable && (
            <form onSubmit={createRadar} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <Field label="Rule name">
                <input name="name" placeholder="e.g. Review high value" required />
              </Field>
              <Field label="Condition">
                <select name="rule_type" defaultValue="max_amount_minor">
                  <option value="max_amount_minor">Amount exceeds threshold</option>
                  <option value="max_hourly_velocity">Hourly velocity cap</option>
                  <option value="block_currency">Match currency</option>
                  <option value="block_rail">Match rail</option>
                </select>
              </Field>
              <Field label="Threshold (amount or count)">
                <input name="threshold" type="number" step="0.01" defaultValue="50000" />
              </Field>
              <Field label="Match value (currency/rail)">
                <input name="match_value" placeholder="USD or card_3ds" />
              </Field>
              <Field label="Action">
                <select name="action" defaultValue="review">
                  <option value="review">Flag for review</option>
                  <option value="block">Block automatically</option>
                </select>
              </Field>
              <button type="submit" className="button" disabled={busy}>Add Radar Rule</button>
            </form>
          )}
          {(overview?.radar_rules || []).map((r: any) => (
            <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8 }}>
              <div>
                <strong>{r.name}</strong> · <code>{r.rule_type}</code> → <strong>{r.action}</strong>
              </div>
              {writable && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={async () => {
                    await api(`/pay/radar/rules/${r.id}`, 'DELETE', {});
                    await load();
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      ) : tab === 'splits' ? (
        <div style={{ display: 'grid', gap: 12 }}>
          {writable && (
            <form onSubmit={createSplit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <Field label="Recipient name">
                <input name="recipient_name" placeholder="e.g. Nairobi Roasters Ltd" required />
              </Field>
              <Field label="Account / Paybill">
                <input name="recipient_account" placeholder="Paybill 400200 / ACC" required />
              </Field>
              <Field label="Share type">
                <select name="share_type" defaultValue="bps">
                  <option value="bps">Percentage (%)</option>
                  <option value="fixed_minor">Fixed ({currency})</option>
                </select>
              </Field>
              <Field label="Value (% or amount)">
                <input name="value" type="number" step="0.01" min="0" required />
              </Field>
              <button type="submit" className="button" disabled={busy}>Add Split Rule</button>
            </form>
          )}
          {(overview?.split_rules || []).map((s: any) => (
            <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8 }}>
              <div>
                <strong>{s.recipient_name}</strong> ({s.recipient_account}) ·{' '}
                {s.share_type === 'fixed_minor'
                  ? money(s.fixed_minor, currency)
                  : `${(Number(s.share_bps || 0) / 100).toFixed(2)}%`}
              </div>
              {writable && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={async () => {
                    await api(`/pay/splits/${s.id}`, 'DELETE', {});
                    await load();
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {writable && succeededIntents.length > 0 && (
            <form onSubmit={openDispute} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <Field label="Payment Intent">
                <select name="intent_id" required defaultValue={succeededIntents[0]?.id || ''}>
                  {succeededIntents.map((i: any) => (
                    <option key={i.id} value={i.id}>
                      {i.reference} · {money(i.amount_minor, i.currency)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Reason">
                <select name="reason" defaultValue="product_not_received">
                  <option value="product_not_received">Product not received</option>
                  <option value="duplicate_charge">Duplicate charge</option>
                  <option value="fraudulent">Fraudulent</option>
                  <option value="general">General</option>
                </select>
              </Field>
              <Field label="Summary">
                <input name="summary" placeholder="Customer dispute details" required />
              </Field>
              <button type="submit" className="button" disabled={busy}>Open Dispute</button>
            </form>
          )}
          {(overview?.disputes || []).map((d: any) => (
            <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8 }}>
              <div>
                <strong>{d.intent_reference}</strong> · {d.reason.replaceAll('_', ' ')} · {money(d.amount_minor, d.currency)}
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  {d.summary} · Evidence items: {(d.evidence || []).length}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span className="badge">{d.status}</span>
                {writable && !['won', 'lost'].includes(d.status) && (
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={async () => {
                      await api(`/pay/disputes/${d.id}/evidence`, 'POST', {
                        evidence_type: 'logistics_pod',
                        notes: 'Attached signed Proof of Delivery & issued invoice record.',
                        resolution: 'won',
                      });
                      await load();
                    }}
                  >
                    Submit POD &amp; Win
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
