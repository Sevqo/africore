import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Field, money, type API } from '../operations/UI';
import { parseMoney } from '../../../src/finance/money';

type PayTab =
  | 'intents'
  | 'providers'
  | 'routing'
  | 'links'
  | 'offerings'
  | 'renewals'
  | 'calculator'
  | 'radar'
  | 'splits'
  | 'disputes';

const CURRENCIES = ['KES', 'USD', 'EUR', 'GBP', 'UGX', 'TZS', 'RWF'];
const RAILS = [
  { id: 'mpesa_stk', label: 'M-Pesa STK Push (Daraja)' },
  { id: 'stripe', label: 'Stripe (Cards & Global Checkout)' },
  { id: 'apple_pay', label: 'Apple Pay (via Stripe / Paystack)' },
  { id: 'google_pay', label: 'Google Pay (via Stripe / Paystack)' },
  { id: 'paystack', label: 'Paystack (Cards, M-Pesa & Bank)' },
  { id: 'flutterwave', label: 'Flutterwave (Pan-African PSP)' },
  { id: 'pesapal', label: 'Pesapal (East Africa)' },
  { id: 'airtel_money', label: 'Airtel Money' },
  { id: 'mtn_momo', label: 'MTN MoMo' },
  { id: 'paypal', label: 'PayPal Checkout' },
  { id: 'pesalink_bank', label: 'PesaLink / Instant Bank / Jenga' },
  { id: 'card_3ds', label: 'Visa / Mastercard (3DS Direct)' },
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
  const [lookupRef, setLookupRef] = useState('');
  const [lookupResult, setLookupResult] = useState<any>(null);
  const [costEstimate, setCostEstimate] = useState<any>(null);
  const [selectedProviderId, setSelectedProviderId] = useState('stripe');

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
        `Payment Intent ${created.reference} created · Routed via ${created.rail_name} (${created.checkout_flow || 'unified'}) · Radar ${created.radar?.risk_score ?? 0}/100 (${created.radar?.verdict || 'allow'}).`,
      );
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function simulateIntent(id: string, action: string, amountMinor?: number) {
    setBusy(true);
    setError('');
    try {
      const res = await api(`/pay/intents/${id}/simulate`, 'POST', {
        action,
        ...(amountMinor ? { amount_minor: amountMinor } : {}),
      });
      setNotice(
        action === 'failover_retry'
          ? `Failover cascaded to backup provider: ${res.rail_name}.`
          : `Sandbox intent action '${action}' recorded (${res.status}).`,
      );
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function connectProvider(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const provider = String(fd.get('provider') || selectedProviderId);
    const catalogItem = (overview?.provider_catalog || []).find((p: any) => p.id === provider);
    const creds: Record<string, string> = {};
    for (const key of catalogItem?.credential_fields || ['api_key']) {
      const val = String(fd.get(`cred_${key}`) || '').trim();
      if (val) creds[key] = val;
    }
    const curList = String(fd.get('currencies') || currency)
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((c) => CURRENCIES.includes(c));
    setBusy(true);
    setError('');
    try {
      const created = await api('/pay/connectors', 'POST', {
        provider,
        label: String(fd.get('label') || `${catalogItem?.name || provider} Account`).trim(),
        mode: String(fd.get('mode') || 'own_provider'),
        currencies: curList.length ? curList : [currency],
        credentials: creds,
        enabled: true,
      });
      form.reset();
      setNotice(
        `${created.label} connected! Save your one-time webhook signing secret: ${created.webhook_secret_once} · Endpoint: ${created.webhook_url}`,
      );
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createRoutingRule(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const cur = String(fd.get('currency') || '');
    const failover = String(fd.get('failover_rails') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setBusy(true);
    setError('');
    try {
      await api('/pay/routing-rules', 'POST', {
        name: String(fd.get('name') || '').trim(),
        priority: Math.max(1, Number(fd.get('priority') || 10)),
        ...(cur ? { currency: cur } : {}),
        primary_rail: String(fd.get('primary_rail') || 'mpesa_stk'),
        failover_rails: failover,
        enabled: true,
      });
      form.reset();
      setNotice('Smart routing & failover rule saved.');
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
      const link = await api('/pay/links', 'POST', {
        title: String(fd.get('title') || '').trim(),
        description: String(fd.get('description') || '').trim(),
        currency: cur,
        amount_minor: rawAmt ? parseMoney(rawAmt, cur) : null,
        allowed_rails: ['mpesa_stk', 'stripe', 'paystack', 'apple_pay', 'google_pay', 'pesalink_bank'],
        reusable: true,
      });
      form.reset();
      setNotice(`Hosted Payment Link created: ${link.checkout_path}`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createOffering(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const cur = String(fd.get('currency') || currency);
    const monthly = parseMoney(String(fd.get('monthly_amount') || '500'), cur);
    const yearlyRaw = String(fd.get('yearly_amount') || '').trim();
    const packages: any[] = [
      {
        id: 'monthly',
        label: 'Monthly Plan',
        interval: 'monthly',
        amount_minor: monthly,
        trial_days: Math.max(0, Number(fd.get('trial_days') || 0)),
      },
    ];
    if (yearlyRaw) {
      packages.push({
        id: 'yearly',
        label: 'Yearly Plan',
        interval: 'yearly',
        amount_minor: parseMoney(yearlyRaw, cur),
        trial_days: 0,
      });
    }
    setBusy(true);
    setError('');
    try {
      await api('/pay/offerings', 'POST', {
        code: String(fd.get('code') || '').trim(),
        name: String(fd.get('name') || '').trim(),
        description: String(fd.get('description') || '').trim(),
        entitlement_key: String(fd.get('entitlement_key') || '').trim(),
        currency: cur,
        packages,
        enabled: true,
      });
      form.reset();
      setNotice('Offering & packages saved.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function grantEntitlement(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await api('/pay/entitlements', 'POST', {
        customer_ref: String(fd.get('customer_ref') || '').trim(),
        customer_alias: String(fd.get('customer_alias') || '').trim(),
        entitlement_key: String(fd.get('entitlement_key') || '').trim(),
        source: 'manual_grant',
        note: String(fd.get('note') || '').trim(),
      });
      form.reset();
      setNotice('Customer entitlement granted.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runCustomerLookup(e: FormEvent) {
    e.preventDefault();
    if (!lookupRef.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await api(
        `/pay/customers/${encodeURIComponent(lookupRef.trim()).replace(/%40/gi, '@').replace(/%3A/gi, ':')}/entitlements`,
      );
      setLookupResult(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createRenewal(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const cur = String(fd.get('currency') || currency);
    setBusy(true);
    setError('');
    try {
      await api('/pay/renewals', 'POST', {
        customer_ref: String(fd.get('customer_ref') || '').trim(),
        customer_name: String(fd.get('customer_name') || '').trim(),
        phone: String(fd.get('phone') || '').trim(),
        rail: String(fd.get('rail') || 'mpesa_stk'),
        amount_minor: parseMoney(String(fd.get('amount') || '0'), cur),
        currency: cur,
        plan_label: String(fd.get('plan_label') || '').trim(),
        max_attempts: 3,
      });
      form.reset();
      setNotice('Mobile-money renewal recovery sequence scheduled.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runCostCalculator(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const cur = String(fd.get('currency') || currency);
    setBusy(true);
    setError('');
    try {
      const res = await api('/pay/cost-estimate', 'POST', {
        currency: cur,
        monthly_volume_minor: parseMoney(String(fd.get('volume') || '500000'), cur),
        transaction_count: Math.max(1, Number(fd.get('tx_count') || 100)),
      });
      setCostEstimate(res);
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
  const succeededIntents = (overview?.intents || []).filter((i: any) =>
    ['succeeded', 'partially_refunded'].includes(i.status),
  );
  const selectedProviderMeta = (overview?.provider_catalog || []).find(
    (p: any) => p.id === selectedProviderId,
  );

  return (
    <section className="panel" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ margin: 0 }}>AfriCore Pay — Unified Multi-PSP Orchestration</h2>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
            One API &amp; checkout across Stripe, Paystack, Apple Pay, Google Pay, M-Pesa Daraja, Flutterwave, Pesapal, Airtel, MTN MoMo &amp; Bank — with BYOP connectors, failover routing, offerings, entitlements &amp; renewal recovery.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select aria-label="Pay treasury currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>{c}</option>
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
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginTop: 12 }}>
          <div className="metric-card"><span>Gross settled</span><strong>{money(t.gross_volume_minor, t.currency)}</strong></div>
          <div className="metric-card"><span>Net settlement</span><strong>{money(t.net_settlement_minor, t.currency)}</strong></div>
          <div className="metric-card"><span>Provider fees</span><strong>{money(t.provider_fees_minor, t.currency)}</strong></div>
          <div className="metric-card"><span>Connected PSPs</span><strong>{(overview?.connectors || []).filter((c: any) => c.enabled).length} active</strong></div>
          <div className="metric-card"><span>Approval rate</span><strong>{((t.approval_rate_bps ?? 10000) / 100).toFixed(1)}%</strong></div>
          <div className="metric-card"><span>Refunded / Disputed</span><strong>{money((t.refunded_minor || 0) + (t.disputed_open_minor || 0), t.currency)}</strong></div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 14, borderBottom: '1px solid #e5e7eb', paddingBottom: 10 }}>
        {(
          [
            ['intents', `Intents (${overview?.intents?.length ?? 0})`],
            ['providers', `Providers (${overview?.connectors?.length ?? 0})`],
            ['routing', `Routing (${overview?.routing_rules?.length ?? 0})`],
            ['links', `Pay Links (${overview?.links?.length ?? 0})`],
            ['offerings', `Offerings & Access (${overview?.offerings?.length ?? 0})`],
            ['renewals', `Renewal Recovery (${overview?.renewals?.length ?? 0})`],
            ['calculator', 'Cost Calculator'],
            ['radar', `Radar (${overview?.radar_rules?.length ?? 0})`],
            ['splits', `Splits (${overview?.split_rules?.length ?? 0})`],
            ['disputes', `Disputes (${overview?.disputes?.length ?? 0})`],
          ] as [PayTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={tab === id ? 'button small' : 'secondary-button small'}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && !overview ? (
        <p style={{ marginTop: 12 }}>Loading AfriCore Pay orchestration…</p>
      ) : null}

      {tab === 'intents' && overview && (
        <div style={{ marginTop: 14 }}>
          {writable && (
            <form onSubmit={createIntent} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
              <Field label="Amount"><input name="amount" required placeholder="2500.00" /></Field>
              <Field label="Currency">
                <select name="currency" defaultValue={currency}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Provider / Rail">
                <select name="rail" defaultValue="">
                  <option value="">Auto Smart Route (Best PSP)</option>
                  {RAILS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
              </Field>
              <Field label="Description"><input name="description" required placeholder="Order or invoice payment" /></Field>
              <Field label="Payer ref (phone/email)"><input name="payer_ref" placeholder="+254712345678" /></Field>
              <button type="submit" className="button" disabled={busy}>Create Payment Intent</button>
            </form>
          )}
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Provider / Flow</th>
                  <th>Amount / Net</th>
                  <th>Radar</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(overview.intents || []).map((it: any) => (
                  <tr key={it.id}>
                    <td>
                      <strong>{it.reference}</strong>
                      <div style={{ fontSize: 12, color: '#64748b' }}>{it.description}</div>
                      {it.failover_chain?.length ? (
                        <div style={{ fontSize: 11, color: '#64748b' }}>
                          Failover: {it.failover_chain.join(' → ')}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <strong>{it.rail_name || it.rail}</strong>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>{it.checkout_flow || 'unified'}</div>
                    </td>
                    <td>
                      {money(it.amount_minor, it.currency)}
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>
                        Net {money(it.merchant_net_minor ?? it.net_minor, it.currency)}
                        {it.refunded_minor > 0 ? ` · Refunded ${money(it.refunded_minor, it.currency)}` : ''}
                      </div>
                    </td>
                    <td>{it.radar?.risk_score ?? 0}/100 ({it.radar?.verdict || 'allow'})</td>
                    <td><span className="badge">{it.status}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {overview.environment === 'sandbox' && it.status === 'requires_action' && (
                          <>
                            <button type="button" className="button small" disabled={busy} onClick={() => void simulateIntent(it.id, 'succeed')}>Confirm</button>
                            <button type="button" className="secondary-button small" disabled={busy} onClick={() => void simulateIntent(it.id, 'fail')}>Fail</button>
                          </>
                        )}
                        {overview.environment === 'sandbox' && ['failed', 'requires_action'].includes(it.status) && it.failover_chain?.length > 0 && (
                          <button type="button" className="secondary-button small" disabled={busy} onClick={() => void simulateIntent(it.id, 'failover_retry')}>
                            Failover → {it.failover_chain[0]}
                          </button>
                        )}
                        {overview.environment === 'sandbox' && it.status === 'requires_review' && (
                          <>
                            <button type="button" className="button small" disabled={busy} onClick={() => void simulateIntent(it.id, 'approve_review')}>Approve</button>
                            <button type="button" className="secondary-button small" disabled={busy} onClick={() => void simulateIntent(it.id, 'reject_review')}>Block</button>
                          </>
                        )}
                        {overview.environment === 'sandbox' && ['succeeded', 'partially_refunded'].includes(it.status) && (
                          <button type="button" className="secondary-button small" disabled={busy} onClick={() => void simulateIntent(it.id, 'refund')}>
                            Refund
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'providers' && overview && (
        <div style={{ marginTop: 14 }}>
          <p style={{ fontSize: 13, color: '#475569', marginTop: 0 }}>
            Bring Your Own Providers (BYOP): connect your existing Stripe, Paystack, M-Pesa Daraja, Apple Pay, Google Pay, Flutterwave, Pesapal, or Bank accounts. Credentials are encrypted with tenant-bound keys and never displayed back.
          </p>
          {writable && (
            <form onSubmit={connectProvider} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
              <Field label="Payment Provider">
                <select name="provider" value={selectedProviderId} onChange={(e) => setSelectedProviderId(e.target.value)}>
                  {(overview.provider_catalog || []).map((p: any) => (
                    <option key={p.id} value={p.id}>{p.name} — {p.category}</option>
                  ))}
                </select>
              </Field>
              <Field label="Account label"><input name="label" required placeholder="Production Stripe / KE Paystack" /></Field>
              <Field label="Mode">
                <select name="mode" defaultValue="own_provider">
                  <option value="own_provider">Bring Your Own Provider (BYOP)</option>
                  <option value="africore_sandbox">AfriCore Sandbox Managed</option>
                </select>
              </Field>
              <Field label="Currencies (comma-separated)">
                <input name="currencies" defaultValue={(selectedProviderMeta?.currencies || [currency]).join(', ')} />
              </Field>
              {(selectedProviderMeta?.credential_fields || ['api_key']).map((field: string) => (
                <Field key={field} label={field.replaceAll('_', ' ')}>
                  <input name={`cred_${field}`} type="password" placeholder={`Enter ${field}`} />
                </Field>
              ))}
              <button type="submit" className="button" disabled={busy}>Connect Provider</button>
            </form>
          )}
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Provider</th><th>Mode</th><th>Currencies</th><th>Webhook Endpoint</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {(overview.connectors || []).map((c: any) => (
                  <tr key={c.id}>
                    <td><strong>{c.label}</strong><div style={{ fontSize: 12, color: '#64748b' }}>{c.provider}</div></td>
                    <td>{c.mode}</td>
                    <td>{(c.currencies || []).join(', ')}</td>
                    <td><code style={{ fontSize: 11.5 }}>{c.webhook_url}</code></td>
                    <td><span className="badge">{c.enabled ? c.status : 'disabled'}</span></td>
                    <td>
                      {writable && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className="secondary-button small" disabled={busy} onClick={async () => {
                            await api(`/pay/connectors/${c.id}`, 'PATCH', { enabled: !c.enabled });
                            await load();
                          }}>{c.enabled ? 'Pause' : 'Enable'}</button>
                          <button type="button" className="secondary-button small" disabled={busy} onClick={async () => {
                            await api(`/pay/connectors/${c.id}`, 'DELETE', {});
                            await load();
                          }}>Remove</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {(!overview.connectors || overview.connectors.length === 0) && (
                  <tr><td colSpan={6}>No custom providers connected yet. Connect Stripe, Paystack, M-Pesa, or Apple Pay above.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'routing' && overview && (
        <div style={{ marginTop: 14 }}>
          {writable && (
            <form onSubmit={createRoutingRule} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
              <Field label="Rule name"><input name="name" required placeholder="USD → Stripe fallback Paystack" /></Field>
              <Field label="Priority (1=highest)"><input name="priority" type="number" defaultValue="10" min={1} max={999} /></Field>
              <Field label="Currency (optional)">
                <select name="currency" defaultValue="">
                  <option value="">Any currency</option>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Primary provider">
                <select name="primary_rail" defaultValue="stripe">
                  {RAILS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
              </Field>
              <Field label="Failover cascade (comma IDs)"><input name="failover_rails" placeholder="paystack, flutterwave" /></Field>
              <button type="submit" className="button" disabled={busy}>Add Routing Rule</button>
            </form>
          )}
          <div className="table-scroll">
            <table>
              <thead><tr><th>Priority</th><th>Rule</th><th>Match</th><th>Primary → Failover</th><th>Actions</th></tr></thead>
              <tbody>
                {(overview.routing_rules || []).map((r: any) => (
                  <tr key={r.id}>
                    <td>#{r.priority}</td>
                    <td><strong>{r.name}</strong></td>
                    <td>{r.currency || 'All currencies'} {r.country ? `· ${r.country}` : ''}</td>
                    <td><code>{r.primary_rail}</code>{r.failover_rails?.length ? ` → ${r.failover_rails.join(' → ')}` : ''}</td>
                    <td>
                      {writable && (
                        <button type="button" className="secondary-button small" onClick={async () => {
                          await api(`/pay/routing-rules/${r.id}`, 'DELETE', {});
                          await load();
                        }}>Delete</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {overview.routing?.rails?.length ? (
            <div style={{ marginTop: 14 }}>
              <h3 style={{ marginBottom: 8 }}>Live Provider Scoring ({overview.routing.currency})</h3>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Provider / Rail</th><th>Checkout Flow</th><th>Fee</th><th>Approval</th><th>Score</th></tr></thead>
                  <tbody>
                    {overview.routing.rails.map((r: any) => (
                      <tr key={r.id}>
                        <td><strong>{r.name}</strong> {r.connected ? <span className="badge">BYOP</span> : null}</td>
                        <td>{r.checkout_flow}</td>
                        <td>{(r.fee_bps / 100).toFixed(2)}%</td>
                        <td>{(r.approval_rate_bps / 100).toFixed(1)}% ({r.live_attempts || 0} runs)</td>
                        <td><strong>{r.routing_score}/100</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {tab === 'links' && overview && (
        <div style={{ marginTop: 14 }}>
          {writable && (
            <form onSubmit={createLink} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
              <Field label="Title"><input name="title" required placeholder="Pro Plan Checkout" /></Field>
              <Field label="Description"><input name="description" placeholder="Pay via M-Pesa, Stripe, Paystack, or Apple Pay" /></Field>
              <Field label="Amount (blank = open)"><input name="amount" placeholder="1500.00" /></Field>
              <Field label="Currency">
                <select name="currency" defaultValue={currency}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <button type="submit" className="button" disabled={busy}>Create Hosted Link</button>
            </form>
          )}
          <div className="table-scroll">
            <table>
              <thead><tr><th>Link</th><th>Amount</th><th>Checkout URL</th><th>Uses</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {(overview.links || []).map((l: any) => (
                  <tr key={l.id}>
                    <td><strong>{l.title}</strong><div style={{ fontSize: 12, color: '#64748b' }}>{l.description}</div></td>
                    <td>{l.amount_minor != null ? money(l.amount_minor, l.currency) : `Open (${l.currency})`}</td>
                    <td><a href={l.checkout_path} target="_blank" rel="noreferrer"><code>{l.checkout_path}</code></a></td>
                    <td>{l.uses_count ?? 0}</td>
                    <td><span className="badge">{l.active ? 'active' : 'paused'}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="secondary-button small" onClick={() => {
                          void navigator.clipboard?.writeText(location.origin + l.checkout_path);
                          setNotice(`Copied ${location.origin + l.checkout_path}`);
                        }}>Copy</button>
                        {writable && (
                          <button type="button" className="secondary-button small" onClick={async () => {
                            await api(`/pay/links/${l.id}`, 'PATCH', { active: !l.active });
                            await load();
                          }}>{l.active ? 'Pause' : 'Resume'}</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'offerings' && overview && (
        <div style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
            {writable && (
              <form onSubmit={createOffering} className="panel" style={{ margin: 0 }}>
                <h3 style={{ marginTop: 0 }}>Create Offering &amp; Packages</h3>
                <Field label="Offering code"><input name="code" required placeholder="pro_plan" /></Field>
                <Field label="Name"><input name="name" required placeholder="Pro Membership" /></Field>
                <Field label="Entitlement key unlocked"><input name="entitlement_key" required placeholder="pro" /></Field>
                <Field label="Monthly price"><input name="monthly_amount" required placeholder="500.00" /></Field>
                <Field label="Yearly price (optional)"><input name="yearly_amount" placeholder="5000.00" /></Field>
                <Field label="Free trial days"><input name="trial_days" type="number" defaultValue="7" min={0} max={90} /></Field>
                <button type="submit" className="button" disabled={busy}>Save Offering</button>
              </form>
            )}
            <div className="panel" style={{ margin: 0 }}>
              <h3 style={{ marginTop: 0 }}>Customer Access &amp; Entitlement Lookup</h3>
              <form onSubmit={runCustomerLookup} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                <input value={lookupRef} onChange={(e) => setLookupRef(e.target.value)} placeholder="Customer ref, email, or phone…" style={{ flex: 1 }} />
                <button type="submit" className="button small" disabled={busy}>Check</button>
              </form>
              {lookupResult && (
                <div style={{ padding: 10, borderRadius: 8, background: '#f8fafc', marginBottom: 12 }}>
                  <strong>{lookupResult.customer_ref}</strong>
                  <div style={{ fontSize: 13, marginTop: 4 }}>
                    Active entitlements:{' '}
                    {lookupResult.active_entitlements?.length
                      ? lookupResult.active_entitlements.join(', ')
                      : 'None'}
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                    Matched payments: {lookupResult.payments?.length ?? 0}
                  </div>
                </div>
              )}
              {writable && (
                <form onSubmit={grantEntitlement}>
                  <Field label="Grant access to customer ref"><input name="customer_ref" required placeholder="user_42" /></Field>
                  <Field label="Entitlement key"><input name="entitlement_key" required placeholder="pro" /></Field>
                  <Field label="Note"><input name="note" placeholder="Complimentary access" /></Field>
                  <button type="submit" className="secondary-button" disabled={busy}>Grant Entitlement</button>
                </form>
              )}
            </div>
          </div>
          {(overview.offerings?.length > 0 || overview.entitlements?.length > 0) && (
            <div style={{ marginTop: 14 }} className="table-scroll">
              <table>
                <thead><tr><th>Customer</th><th>Entitlement</th><th>Source</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {(overview.entitlements || []).map((e: any) => (
                    <tr key={e.id}>
                      <td><strong>{e.customer_ref}</strong></td>
                      <td><code>{e.entitlement_key}</code></td>
                      <td>{e.source}</td>
                      <td><span className="badge">{e.status}</span></td>
                      <td>
                        {writable && e.status === 'active' && (
                          <button type="button" className="secondary-button small" onClick={async () => {
                            await api(`/pay/entitlements/${e.id}`, 'DELETE', {});
                            await load();
                          }}>Revoke</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'renewals' && overview && (
        <div style={{ marginTop: 14 }}>
          <p style={{ fontSize: 13, color: '#475569', marginTop: 0 }}>
            Recover missed M-Pesa, Airtel Money, and MTN MoMo renewals with sequenced phone prompt reminders that automatically stop once paid.
          </p>
          {writable && (
            <form onSubmit={createRenewal} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
              <Field label="Customer ref"><input name="customer_ref" required placeholder="cust_104" /></Field>
              <Field label="Phone"><input name="phone" required placeholder="+254712345678" /></Field>
              <Field label="Plan label"><input name="plan_label" required placeholder="Monthly Gym Membership" /></Field>
              <Field label="Amount"><input name="amount" required placeholder="500.00" /></Field>
              <Field label="Rail">
                <select name="rail" defaultValue="mpesa_stk">
                  <option value="mpesa_stk">M-Pesa STK</option>
                  <option value="airtel_money">Airtel Money</option>
                  <option value="mtn_momo">MTN MoMo</option>
                </select>
              </Field>
              <button type="submit" className="button" disabled={busy}>Schedule Recovery</button>
            </form>
          )}
          <div className="table-scroll">
            <table>
              <thead><tr><th>Customer / Phone</th><th>Plan</th><th>Amount</th><th>Reminders</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {(overview.renewals || []).map((r: any) => (
                  <tr key={r.id}>
                    <td><strong>{r.customer_ref}</strong><div style={{ fontSize: 12, color: '#64748b' }}>{r.phone} · {r.rail}</div></td>
                    <td>{r.plan_label}</td>
                    <td>{money(r.amount_minor, r.currency)}</td>
                    <td>{r.attempts_sent}/{r.max_attempts}</td>
                    <td><span className="badge">{r.status}</span></td>
                    <td>
                      {writable && !['paid', 'cancelled'].includes(r.status) && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className="button small" onClick={async () => {
                            await api(`/pay/renewals/${r.id}/action`, 'POST', { action: 'send_prompt' });
                            await load();
                          }}>Send Prompt</button>
                          <button type="button" className="secondary-button small" onClick={async () => {
                            await api(`/pay/renewals/${r.id}/action`, 'POST', { action: 'mark_paid' });
                            await load();
                          }}>Mark Paid</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'calculator' && (
        <div style={{ marginTop: 14 }}>
          <form onSubmit={runCostCalculator} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
            <Field label="Currency">
              <select name="currency" defaultValue={currency}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Monthly sales volume"><input name="volume" required defaultValue="500000" /></Field>
            <Field label="Transactions / month"><input name="tx_count" type="number" required defaultValue="250" min={1} /></Field>
            <button type="submit" className="button" disabled={busy}>Estimate Provider Fees</button>
          </form>
          {costEstimate && (
            <div className="table-scroll">
              <table>
                <thead><tr><th>Provider / Rail</th><th>Rate</th><th>Est. Provider Fees</th><th>Net Retained</th><th>Settlement</th></tr></thead>
                <tbody>
                  {(costEstimate.comparisons || []).map((c: any) => (
                    <tr key={c.rail_id}>
                      <td><strong>{c.name}</strong></td>
                      <td>{(c.fee_bps / 100).toFixed(2)}%</td>
                      <td>{money(c.provider_fee_minor, costEstimate.currency)}</td>
                      <td><strong>{money(c.net_retained_minor, costEstimate.currency)}</strong></td>
                      <td>{c.settlement_label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'radar' && overview && (
        <div style={{ marginTop: 14 }}>
          {writable && (
            <form onSubmit={createRadar} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
              <Field label="Rule name"><input name="name" required placeholder="Review large tickets" /></Field>
              <Field label="Type">
                <select name="rule_type" defaultValue="max_amount_minor">
                  <option value="max_amount_minor">Max amount</option>
                  <option value="max_hourly_velocity">Max hourly velocity</option>
                  <option value="block_currency">Block currency</option>
                  <option value="block_rail">Block provider/rail</option>
                </select>
              </Field>
              <Field label="Action">
                <select name="action" defaultValue="review">
                  <option value="review">Hold for review</option>
                  <option value="block">Block</option>
                </select>
              </Field>
              <Field label="Threshold / Match"><input name="threshold" placeholder="100000" /></Field>
              <Field label="Match value (currency/rail)"><input name="match_value" placeholder="USD or stripe" /></Field>
              <button type="submit" className="button" disabled={busy}>Save Radar Rule</button>
            </form>
          )}
          <div className="table-scroll">
            <table>
              <thead><tr><th>Name</th><th>Rule</th><th>Action</th><th>Manage</th></tr></thead>
              <tbody>
                {(overview.radar_rules || []).map((r: any) => (
                  <tr key={r.id}>
                    <td><strong>{r.name}</strong></td>
                    <td>{r.rule_type}</td>
                    <td><span className="badge">{r.action}</span></td>
                    <td>
                      {writable && (
                        <button type="button" className="secondary-button small" onClick={async () => {
                          await api(`/pay/radar/rules/${r.id}`, 'DELETE', {});
                          await load();
                        }}>Delete</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'splits' && overview && (
        <div style={{ marginTop: 14 }}>
          {writable && (
            <form onSubmit={createSplit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
              <Field label="Recipient"><input name="recipient_name" required placeholder="Supplier / Partner" /></Field>
              <Field label="Account / Paybill"><input name="recipient_account" required placeholder="PAYBILL-400200" /></Field>
              <Field label="Share type">
                <select name="share_type" defaultValue="bps">
                  <option value="bps">Percentage (%)</option>
                  <option value="fixed_minor">Fixed amount</option>
                </select>
              </Field>
              <Field label="Value"><input name="value" required placeholder="15" /></Field>
              <button type="submit" className="button" disabled={busy}>Add Split Rule</button>
            </form>
          )}
          <div className="table-scroll">
            <table>
              <thead><tr><th>Recipient</th><th>Account</th><th>Share</th><th>Manage</th></tr></thead>
              <tbody>
                {(overview.split_rules || []).map((s: any) => (
                  <tr key={s.id}>
                    <td><strong>{s.recipient_name}</strong></td>
                    <td><code>{s.recipient_account}</code></td>
                    <td>{s.share_type === 'bps' ? `${(s.share_bps / 100).toFixed(2)}%` : money(s.fixed_minor, currency)}</td>
                    <td>
                      {writable && (
                        <button type="button" className="secondary-button small" onClick={async () => {
                          await api(`/pay/splits/${s.id}`, 'DELETE', {});
                          await load();
                        }}>Delete</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'disputes' && overview && (
        <div style={{ marginTop: 14 }}>
          {writable && succeededIntents.length > 0 && (
            <form onSubmit={openDispute} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
              <Field label="Succeeded intent">
                <select name="intent_id" required>
                  {succeededIntents.map((i: any) => (
                    <option key={i.id} value={i.id}>{i.reference} · {money(i.amount_minor, i.currency)}</option>
                  ))}
                </select>
              </Field>
              <Field label="Reason">
                <select name="reason" defaultValue="general">
                  <option value="general">General</option>
                  <option value="fraudulent">Fraudulent</option>
                  <option value="duplicate_charge">Duplicate charge</option>
                  <option value="product_not_received">Product not received</option>
                </select>
              </Field>
              <Field label="Summary"><input name="summary" required placeholder="Customer claim details" /></Field>
              <button type="submit" className="button" disabled={busy}>Open Dispute</button>
            </form>
          )}
          <div className="table-scroll">
            <table>
              <thead><tr><th>Intent</th><th>Amount</th><th>Reason</th><th>Status</th><th>Evidence</th></tr></thead>
              <tbody>
                {(overview.disputes || []).map((d: any) => (
                  <tr key={d.id}>
                    <td><strong>{d.intent_reference}</strong></td>
                    <td>{money(d.amount_minor, d.currency)}</td>
                    <td>{d.reason}</td>
                    <td><span className="badge">{d.status}</span></td>
                    <td>
                      {writable && !['won', 'lost'].includes(d.status) && (
                        <button type="button" className="secondary-button small" onClick={async () => {
                          await api(`/pay/disputes/${d.id}/evidence`, 'POST', {
                            evidence_type: 'invoice',
                            reference_id: d.intent_reference,
                            notes: 'Verified invoice & delivery evidence submitted.',
                            resolution: 'won',
                          });
                          await load();
                        }}>Submit Evidence &amp; Win</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
