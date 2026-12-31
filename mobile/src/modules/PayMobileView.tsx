import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Calculator,
  Copy,
  CreditCard,
  ExternalLink,
  KeyRound,
  Link2,
  Package,
  Plus,
  RefreshCw,
  Shield,
  Split,
  Trash2,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import { formatMoney, parseMoneyInput, SUPPORTED_CURRENCIES } from '../lib/format';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';

type PaySection =
  | 'intents'
  | 'providers'
  | 'links'
  | 'offerings'
  | 'calculator'
  | 'radar'
  | 'splits'
  | 'disputes';

const RAILS = [
  { id: '', label: 'Auto Smart Route (Best Rail + Failover)' },
  { id: 'mpesa_stk', label: 'M-Pesa STK Push' },
  { id: 'stripe', label: 'Stripe (Cards & Wallets)' },
  { id: 'apple_pay', label: 'Apple Pay' },
  { id: 'google_pay', label: 'Google Pay' },
  { id: 'paystack', label: 'Paystack' },
  { id: 'flutterwave', label: 'Flutterwave' },
  { id: 'pesapal', label: 'Pesapal' },
  { id: 'airtel_money', label: 'Airtel Money' },
  { id: 'mtn_momo', label: 'MTN MoMo' },
  { id: 'paypal', label: 'PayPal' },
  { id: 'pesalink_bank', label: 'PesaLink / Instant Bank' },
  { id: 'card_3ds', label: 'Visa / Mastercard (3DS)' },
  { id: 'protected_escrow', label: 'Protected Escrow' },
];

export function PayMobileView({
  api,
  scope,
  currency,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
}) {
  const [section, setSection] = useState<PaySection>('intents');
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedIntent, setSelectedIntent] = useState<any>(null);
  const [createSheet, setCreateSheet] = useState<
    'intent' | 'connector' | 'link' | 'offering' | 'radar' | 'split' | null
  >(null);
  const [calcVolume, setCalcVolume] = useState('500000');
  const [calcTicket, setCalcTicket] = useState('2500');
  const [calcResult, setCalcResult] = useState<any>(null);
  const [entitlementLookup, setEntitlementLookup] = useState('');
  const [entitlementResult, setEntitlementResult] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api(`/pay/overview?currency=${encodeURIComponent(currency)}`);
      setOverview(res);
    } catch (err) {
      setError((err as Error).message || 'Activate AfriCore Pay in Services to use multi-rail payments.');
    } finally {
      setLoading(false);
    }
  }, [api, currency]);

  useEffect(() => {
    void load();
  }, [scope, load]);

  async function submitIntent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const cur = String(fd.currency || currency);
    setBusy(true);
    setError('');
    try {
      const created = await api('/pay/intents', 'POST', {
        amount_minor: parseMoneyInput(String(fd.amount || '0'), cur),
        currency: cur,
        rail: String(fd.rail || '') || undefined,
        description: String(fd.description || '').trim(),
        payer_ref: String(fd.payer_ref || '').trim(),
        apply_splits: true,
      });
      setCreateSheet(null);
      setNotice(`${created.reference} routed via ${created.rail_name}.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitConnector(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try {
      const credentials: Record<string, string> = {};
      if (String(fd.public_key || '').trim()) credentials.publishable_key = String(fd.public_key).trim();
      if (String(fd.secret_key || '').trim()) credentials.secret_key = String(fd.secret_key).trim();
      if (String(fd.webhook_secret || '').trim()) credentials.webhook_secret = String(fd.webhook_secret).trim();
      await api('/pay/connectors', 'POST', {
        provider: String(fd.provider || 'stripe'),
        label: String(fd.label || '').trim(),
        mode: String(fd.mode || 'own_provider'),
        currencies: [currency, currency === 'USD' ? 'KES' : 'USD'],
        credentials,
        enabled: true,
      });
      setCreateSheet(null);
      setNotice('Payment provider credentials encrypted & connected.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitLink(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const cur = String(fd.currency || currency);
    const rawAmt = String(fd.amount || '').trim();
    setBusy(true);
    setError('');
    try {
      await api('/pay/links', 'POST', {
        title: String(fd.title || '').trim(),
        description: String(fd.description || '').trim(),
        currency: cur,
        amount_minor: rawAmt ? parseMoneyInput(rawAmt, cur) : null,
        allowed_rails: ['mpesa_stk', 'stripe', 'paystack', 'apple_pay', 'google_pay', 'airtel_money', 'pesalink_bank', 'card_3ds'],
        reusable: true,
      });
      setCreateSheet(null);
      setNotice('Hosted multi-provider Payment Link created.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitOffering(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const cur = String(fd.currency || currency);
    setBusy(true);
    setError('');
    try {
      const code = String(fd.key || 'pro_plan')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_');
      await api('/pay/offerings', 'POST', {
        code,
        name: String(fd.name || '').trim(),
        description: String(fd.description || '').trim(),
        entitlement_key: String(fd.entitlements || 'pro_access').split(',')[0].trim() || 'pro_access',
        currency: cur,
        packages: [
          {
            id: 'monthly',
            label: 'Monthly',
            interval: 'monthly',
            amount_minor: parseMoneyInput(String(fd.amount || '1500'), cur),
            trial_days: 0,
          },
        ],
        enabled: true,
      });
      setCreateSheet(null);
      setNotice('Offering & entitlement package created.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitRadar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const ruleType = String(fd.rule_type || 'max_amount_minor');
    setBusy(true);
    setError('');
    try {
      await api('/pay/radar/rules', 'POST', {
        name: String(fd.name || '').trim(),
        rule_type: ruleType,
        action: String(fd.action || 'review'),
        threshold_minor:
          ruleType === 'max_amount_minor'
            ? parseMoneyInput(String(fd.threshold || '0'), currency)
            : undefined,
        threshold_count:
          ruleType === 'max_hourly_velocity'
            ? Math.max(1, Number(fd.threshold || 5))
            : undefined,
        enabled: true,
      });
      setCreateSheet(null);
      setNotice('Radar risk rule saved.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitSplit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try {
      await api('/pay/splits', 'POST', {
        recipient_name: String(fd.recipient_name || '').trim(),
        recipient_account: String(fd.recipient_account || '').trim(),
        share_type: 'bps',
        share_bps: Math.round(Number(fd.percent || 0) * 100),
        fixed_minor: 0,
        enabled: true,
      });
      setCreateSheet(null);
      setNotice('Split payout rule saved.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runSimulate(intentId: string, action: string) {
    setBusy(true);
    setError('');
    try {
      const updated = await api(`/pay/intents/${intentId}/simulate`, 'POST', { action });
      setSelectedIntent(updated);
      setNotice(`Intent updated (${updated.status}).`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runCostEstimate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const volMinor = parseMoneyInput(calcVolume || '500000', currency);
      const ticketMinor = Math.max(100, parseMoneyInput(calcTicket || '2500', currency));
      const txCount = Math.max(1, Math.round(volMinor / ticketMinor));
      const res = await api('/pay/cost-estimate', 'POST', {
        monthly_volume_minor: volMinor,
        transaction_count: txCount,
        currency,
      });
      setCalcResult(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function lookupEntitlements(e: FormEvent) {
    e.preventDefault();
    if (!entitlementLookup.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await api(
        `/pay/customers/${encodeURIComponent(entitlementLookup.trim()).replace(/%40/gi, '@').replace(/%3A/gi, ':')}/entitlements`,
      );
      setEntitlementResult(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const treasury = overview?.treasury;
  const intents: any[] = overview?.intents || [];
  const connectors: any[] = overview?.connectors || [];
  const providerCatalog: any[] = overview?.provider_catalog || [];
  const links: any[] = overview?.links || [];
  const offerings: any[] = overview?.offerings || [];
  const radarRules: any[] = overview?.radar_rules || [];
  const splitRules: any[] = overview?.split_rules || [];
  const disputes: any[] = overview?.disputes || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

      {treasury && (
        <section className="m-hero-card">
          <div className="m-hero-top">
            <span className="m-hero-label">AfriCore Pay · Net settled</span>
            <span className="m-row-sub tabular">
              {((treasury.approval_rate_bps || 0) / 100).toFixed(0)}% approval · {connectors.filter((c) => c.enabled).length} PSPs
            </span>
          </div>
          <div className="m-hero-amount">
            {formatMoney(treasury.net_settlement_minor, currency)}
          </div>
          <div className="m-hero-stats">
            <div className="m-hero-stat">
              <span className="m-hero-stat-label">Gross</span>
              <span className="m-hero-stat-val">{formatMoney(treasury.gross_volume_minor, currency)}</span>
            </div>
            <div className="m-hero-stat">
              <span className="m-hero-stat-label">Rail fees</span>
              <span className="m-hero-stat-val">{formatMoney(treasury.provider_fees_minor, currency)}</span>
            </div>
            <div className="m-hero-stat">
              <span className="m-hero-stat-label">Refunded</span>
              <span className="m-hero-stat-val">
                {formatMoney(treasury.refunded_minor || 0, currency)}
              </span>
            </div>
          </div>
        </section>
      )}

      <div className="m-pill-row" role="tablist" aria-label="AfriCore Pay sections">
        {(
          [
            ['intents', 'Intents'],
            ['providers', `Providers (${connectors.length})`],
            ['links', 'Pay Links'],
            ['offerings', 'Offerings'],
            ['calculator', 'Cost Calc'],
            ['radar', 'Radar'],
            ['splits', 'Splits'],
            ['disputes', 'Disputes'],
          ] as [PaySection, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={section === id}
            className={`m-action-pill${section === id ? ' is-active' : ''}`}
            onClick={() => setSection(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="m-pill-row">
        <button type="button" className="m-action-pill is-primary" onClick={() => setCreateSheet('intent')}>
          <Plus size={14} /> Payment Intent
        </button>
        <button type="button" className="m-action-pill" onClick={() => setCreateSheet('connector')}>
          <KeyRound size={14} /> Connect PSP
        </button>
        <button type="button" className="m-action-pill" onClick={() => setCreateSheet('link')}>
          <Link2 size={14} /> Pay Link
        </button>
        <button type="button" className="m-action-pill" onClick={() => setCreateSheet('offering')}>
          <Package size={14} /> Offering
        </button>
        <button type="button" className="m-action-pill" onClick={() => setCreateSheet('radar')}>
          <Shield size={14} /> Radar Rule
        </button>
        <button type="button" className="m-action-pill" onClick={() => setCreateSheet('split')}>
          <Split size={14} /> Split Rule
        </button>
      </div>

      {loading && !overview ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : section === 'intents' ? (
        intents.length === 0 ? (
          <div className="m-empty">
            <CreditCard size={22} />
            <p className="m-empty-title">No payment intents yet</p>
            <span>Route payments across Stripe, Paystack, Apple Pay, M-Pesa, Airtel & Bank rails.</span>
          </div>
        ) : (
          <div className="m-flat-list">
            {intents.map((it) => (
              <button
                key={it.id}
                type="button"
                className="m-flat-row"
                onClick={() => setSelectedIntent(it)}
              >
                <div className="m-row-main">
                  <div className="m-row-title">{it.description || it.reference}</div>
                  <div className="m-row-sub">
                    {it.rail_name} · {it.checkout_flow || 'redirect'} · Radar {it.radar?.risk_score ?? 0}/100
                  </div>
                </div>
                <div className="m-row-end">
                  <span className="m-row-amount">{formatMoney(it.amount_minor, it.currency)}</span>
                  <StatusPill status={it.status} />
                </div>
              </button>
            ))}
          </div>
        )
      ) : section === 'providers' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {connectors.length === 0 ? (
            <div className="m-empty">
              <KeyRound size={22} />
              <p className="m-empty-title">Bring Your Own PSP Credentials</p>
              <span>Connect Stripe, Paystack, M-Pesa, Flutterwave, Apple Pay, or Pesapal keys in the encrypted vault.</span>
            </div>
          ) : (
            <div className="m-flat-list">
              {connectors.map((c) => (
                <div key={c.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{c.label || c.provider_name || c.provider}</div>
                    <div className="m-row-sub">
                      {c.provider} · {c.mode?.toUpperCase()} · Priority {c.priority}
                      {c.masked_key ? ` · ${c.masked_key}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="m-btn m-btn-secondary m-btn-sm"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await api(`/pay/connectors/${c.id}`, 'PATCH', { enabled: !c.enabled });
                          await load();
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {c.enabled ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      className="m-icon-btn"
                      style={{ width: 34, height: 34 }}
                      aria-label="Remove provider"
                      onClick={async () => {
                        await api(`/pay/connectors/${c.id}`, 'DELETE');
                        await load();
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : section === 'links' ? (
        links.length === 0 ? (
          <div className="m-empty">
            <Link2 size={22} />
            <p className="m-empty-title">No hosted payment links yet</p>
            <span>Create shareable multi-provider checkout links (/pay/slug) for customers.</span>
          </div>
        ) : (
          <div className="m-flat-list">
            {links.map((l) => (
              <div key={l.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{l.title}</div>
                  <div className="m-row-sub">
                    {l.amount_minor ? formatMoney(l.amount_minor, l.currency) : `Flexible (${l.currency})`} · {l.active ? 'Active' : 'Paused'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <a
                    href={l.checkout_path}
                    target="_blank"
                    rel="noreferrer"
                    className="m-btn m-btn-secondary m-btn-sm"
                  >
                    <ExternalLink size={12} /> Open
                  </a>
                  <button
                    type="button"
                    className="m-btn m-btn-secondary m-btn-sm"
                    onClick={() => {
                      void navigator.clipboard?.writeText(`${window.location.origin}${l.checkout_path}`);
                      setNotice('Payment link copied.');
                    }}
                  >
                    <Copy size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : section === 'offerings' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <form onSubmit={lookupEntitlements} style={{ display: 'flex', gap: 8 }}>
            <input
              className="m-input"
              value={entitlementLookup}
              onChange={(e) => setEntitlementLookup(e.target.value)}
              placeholder="Check customer access (email / phone)…"
              style={{ flex: 1 }}
            />
            <button type="submit" className="m-btn m-btn-primary m-btn-sm" disabled={busy}>
              Check
            </button>
          </form>
          {entitlementResult && (
            <div className="m-alert is-success">
              Active entitlements: {(entitlementResult.active_entitlements || []).join(', ') || 'None'}
            </div>
          )}
          <div className="m-flat-list">
            {offerings.length === 0 ? (
              <div className="m-empty">
                <Package size={20} />
                <p className="m-empty-title">No offerings configured</p>
                <span>Define plans & packages to grant provider-agnostic customer entitlements.</span>
              </div>
            ) : (
              offerings.map((o) => (
                <div key={o.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{o.name}</div>
                    <div className="m-row-sub">
                      {o.key} · {(o.entitlements || []).join(', ') || 'No entitlements'}
                    </div>
                  </div>
                  <StatusPill status={o.active === false ? 'paused' : 'active'} />
                </div>
              ))
            )}
          </div>
        </div>
      ) : section === 'calculator' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <form onSubmit={runCostEstimate} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="m-form-row">
              <label className="m-field">
                <span className="m-field-label">Monthly volume ({currency})</span>
                <input
                  className="m-input mono"
                  type="number"
                  value={calcVolume}
                  onChange={(e) => setCalcVolume(e.target.value)}
                  required
                />
              </label>
              <label className="m-field">
                <span className="m-field-label">Avg ticket ({currency})</span>
                <input
                  className="m-input mono"
                  type="number"
                  value={calcTicket}
                  onChange={(e) => setCalcTicket(e.target.value)}
                  required
                />
              </label>
            </div>
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              <Calculator size={15} /> Compare All 13 Payment Rails
            </button>
          </form>
          {Array.isArray(calcResult?.comparisons) && calcResult.comparisons.length > 0 && (
            <div className="m-flat-list">
              {calcResult.comparisons.map((r: any) => (
                <div key={r.rail_id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{r.name}</div>
                    <div className="m-row-sub">
                      Effective {(Number(r.effective_bps || r.fee_bps || 0) / 100).toFixed(2)}% · {r.settlement_label}
                    </div>
                  </div>
                  <div className="m-row-end">
                    <span className="m-row-amount">{formatMoney(r.provider_fee_minor, calcResult.currency || currency)}</span>
                    <span className="m-row-sub">est. fees/mo</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : section === 'radar' ? (
        <div className="m-flat-list">
          {radarRules.length === 0 ? (
            <div className="m-empty">
              <Shield size={22} />
              <p className="m-empty-title">Built-in Radar active</p>
              <span>Add custom amount or velocity rules above to block or flag risky payments.</span>
            </div>
          ) : (
            radarRules.map((r) => (
              <div key={r.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{r.name}</div>
                  <div className="m-row-sub">
                    {r.rule_type.replaceAll('_', ' ')} → {r.action}
                  </div>
                </div>
                <button
                  type="button"
                  className="m-icon-btn"
                  style={{ width: 34, height: 34 }}
                  aria-label="Delete rule"
                  onClick={async () => {
                    await api(`/pay/radar/rules/${r.id}`, 'DELETE');
                    await load();
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))
          )}
        </div>
      ) : section === 'splits' ? (
        <div className="m-flat-list">
          {splitRules.length === 0 ? (
            <div className="m-empty">
              <Split size={22} />
              <p className="m-empty-title">No split payout rules</p>
              <span>Automatically split incoming settlements across suppliers or partners.</span>
            </div>
          ) : (
            splitRules.map((s) => (
              <div key={s.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{s.recipient_name}</div>
                  <div className="m-row-sub">
                    {s.recipient_account} ·{' '}
                    {s.share_type === 'fixed_minor'
                      ? formatMoney(s.fixed_minor, currency)
                      : `${(Number(s.share_bps || 0) / 100).toFixed(2)}%`}
                  </div>
                </div>
                <button
                  type="button"
                  className="m-icon-btn"
                  style={{ width: 34, height: 34 }}
                  aria-label="Delete split rule"
                  onClick={async () => {
                    await api(`/pay/splits/${s.id}`, 'DELETE');
                    await load();
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="m-flat-list">
          {disputes.length === 0 ? (
            <div className="m-empty">
              <p className="m-empty-title">No open disputes</p>
              <span>Chargebacks and POD evidence submissions appear here.</span>
            </div>
          ) : (
            disputes.map((d) => (
              <div key={d.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{d.intent_reference} · {d.reason.replaceAll('_', ' ')}</div>
                  <div className="m-row-sub">{d.summary}</div>
                </div>
                <div className="m-row-end">
                  <span className="m-row-amount">{formatMoney(d.amount_minor, d.currency)}</span>
                  <StatusPill status={d.status} />
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Intent Detail & Simulate Sheet */}
      <BottomSheet
        open={Boolean(selectedIntent)}
        title={selectedIntent?.reference || 'Payment Intent'}
        onClose={() => setSelectedIntent(null)}
      >
        {selectedIntent && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <StatusPill status={selectedIntent.status} />
              <strong className="tabular" style={{ fontSize: 20 }}>
                {formatMoney(selectedIntent.amount_minor, selectedIntent.currency)}
              </strong>
            </div>
            <div className="m-kv-list">
              <div className="m-kv-row">
                <span className="m-kv-label">Smart rail</span>
                <span className="m-kv-value">{selectedIntent.rail_name}</span>
              </div>
              <div className="m-kv-row">
                <span className="m-kv-label">Checkout flow</span>
                <span className="m-kv-value">{selectedIntent.checkout_flow || 'redirect'}</span>
              </div>
              <div className="m-kv-row">
                <span className="m-kv-label">Rail fee</span>
                <span className="m-kv-value">{formatMoney(selectedIntent.fee_minor, selectedIntent.currency)}</span>
              </div>
              <div className="m-kv-row">
                <span className="m-kv-label">Merchant net</span>
                <span className="m-kv-value">
                  {formatMoney(selectedIntent.merchant_net_minor ?? selectedIntent.net_minor, selectedIntent.currency)}
                </span>
              </div>
              <div className="m-kv-row">
                <span className="m-kv-label">Radar risk</span>
                <span className="m-kv-value">
                  {selectedIntent.radar?.risk_score ?? 0}/100 ({selectedIntent.radar?.risk_level || 'normal'})
                </span>
              </div>
              {Array.isArray(selectedIntent.failover_chain) && selectedIntent.failover_chain.length > 0 && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Failover cascade</span>
                  <span className="m-kv-value">{selectedIntent.failover_chain.join(' → ')}</span>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {selectedIntent.status === 'requires_review' && (
                <button
                  type="button"
                  className="m-btn m-btn-primary m-btn-block"
                  disabled={busy}
                  onClick={() => void runSimulate(selectedIntent.id, 'approve_review')}
                >
                  Approve Radar Hold
                </button>
              )}
              {selectedIntent.status === 'requires_action' && (
                <>
                  <button
                    type="button"
                    className="m-btn m-btn-accent m-btn-block"
                    disabled={busy}
                    onClick={() => void runSimulate(selectedIntent.id, 'succeed')}
                  >
                    Simulate Confirmed Payment
                  </button>
                  <button
                    type="button"
                    className="m-btn m-btn-secondary m-btn-block"
                    disabled={busy}
                    onClick={() => void runSimulate(selectedIntent.id, 'fail')}
                  >
                    Simulate Failed Attempt
                  </button>
                </>
              )}
              {selectedIntent.status === 'failed' && (
                <button
                  type="button"
                  className="m-btn m-btn-primary m-btn-block"
                  disabled={busy}
                  onClick={() => void runSimulate(selectedIntent.id, 'failover_retry')}
                >
                  <RefreshCw size={15} /> Retry via Failover Cascade
                </button>
              )}
              {selectedIntent.status === 'succeeded' && (
                <button
                  type="button"
                  className="m-btn m-btn-danger m-btn-block"
                  disabled={busy}
                  onClick={() => void runSimulate(selectedIntent.id, 'refund')}
                >
                  Refund & Post Ledger Reversal
                </button>
              )}
            </div>
          </>
        )}
      </BottomSheet>

      {/* Create Sheets */}
      <BottomSheet
        open={Boolean(createSheet)}
        title={
          createSheet === 'intent'
            ? 'New Payment Intent'
            : createSheet === 'connector'
              ? 'Connect Payment Provider'
              : createSheet === 'link'
                ? 'New Hosted Payment Link'
                : createSheet === 'offering'
                  ? 'New Offering & Entitlements'
                  : createSheet === 'radar'
                    ? 'New Radar Rule'
                    : 'New Split Rule'
        }
        onClose={() => setCreateSheet(null)}
      >
        {createSheet === 'intent' && (
          <form onSubmit={submitIntent} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="m-field">
              <span className="m-field-label">Description</span>
              <input className="m-input" name="description" placeholder="e.g. Wholesale order payment" required />
            </label>
            <div className="m-form-row">
              <label className="m-field">
                <span className="m-field-label">Amount</span>
                <input className="m-input tabular" name="amount" type="number" step="0.01" required />
              </label>
              <label className="m-field">
                <span className="m-field-label">Currency</span>
                <select className="m-select" name="currency" defaultValue={currency}>
                  {SUPPORTED_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </div>
            <label className="m-field">
              <span className="m-field-label">Payment rail</span>
              <select className="m-select" name="rail" defaultValue="">
                {RAILS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </label>
            <label className="m-field">
              <span className="m-field-label">Payer phone or email (optional)</span>
              <input className="m-input" name="payer_ref" placeholder="+2547... or buyer@co.ke" />
            </label>
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              {busy ? 'Routing…' : 'Create & Score Intent'}
            </button>
          </form>
        )}

        {createSheet === 'connector' && (
          <form onSubmit={submitConnector} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="m-field">
              <span className="m-field-label">Provider</span>
              <select className="m-select" name="provider" defaultValue="stripe">
                {(providerCatalog.length
                  ? providerCatalog
                  : [
                      { id: 'stripe', name: 'Stripe' },
                      { id: 'paystack', name: 'Paystack' },
                      { id: 'mpesa_stk', name: 'M-Pesa Daraja' },
                      { id: 'apple_pay', name: 'Apple Pay' },
                      { id: 'google_pay', name: 'Google Pay' },
                      { id: 'flutterwave', name: 'Flutterwave' },
                      { id: 'pesapal', name: 'Pesapal' },
                      { id: 'airtel_money', name: 'Airtel Money' },
                      { id: 'mtn_momo', name: 'MTN MoMo' },
                      { id: 'paypal', name: 'PayPal' },
                    ]
                ).map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="m-form-row">
              <label className="m-field">
                <span className="m-field-label">Label</span>
                <input className="m-input" name="label" placeholder="Primary Stripe" required />
              </label>
              <label className="m-field">
                <span className="m-field-label">Mode</span>
                <select className="m-select" name="mode" defaultValue="own_provider">
                  <option value="own_provider">BYOP (Own Provider Keys)</option>
                  <option value="africore_sandbox">AfriCore Managed Sandbox</option>
                </select>
              </label>
            </div>
            <label className="m-field">
              <span className="m-field-label">Public / Publishable Key</span>
              <input className="m-input mono" name="public_key" placeholder="pk_test_..." />
            </label>
            <label className="m-field">
              <span className="m-field-label">Secret Key (encrypted at rest)</span>
              <input className="m-input mono" name="secret_key" type="password" placeholder="sk_test_..." />
            </label>
            <label className="m-field">
              <span className="m-field-label">Webhook Signing Secret</span>
              <input className="m-input mono" name="webhook_secret" type="password" placeholder="whsec_..." />
            </label>
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              {busy ? 'Encrypting…' : 'Save Encrypted Connector'}
            </button>
          </form>
        )}

        {createSheet === 'link' && (
          <form onSubmit={submitLink} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="m-field">
              <span className="m-field-label">Title</span>
              <input className="m-input" name="title" placeholder="e.g. Deposit Payment" required />
            </label>
            <div className="m-form-row">
              <label className="m-field">
                <span className="m-field-label">Fixed amount (optional)</span>
                <input className="m-input tabular" name="amount" type="number" step="0.01" />
              </label>
              <label className="m-field">
                <span className="m-field-label">Currency</span>
                <select className="m-select" name="currency" defaultValue={currency}>
                  {SUPPORTED_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </div>
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              Create Payment Link
            </button>
          </form>
        )}

        {createSheet === 'offering' && (
          <form onSubmit={submitOffering} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="m-field">
              <span className="m-field-label">Offering name</span>
              <input className="m-input" name="name" placeholder="e.g. Pro Membership" required />
            </label>
            <label className="m-field">
              <span className="m-field-label">Key</span>
              <input className="m-input mono" name="key" placeholder="pro_membership" required />
            </label>
            <div className="m-form-row">
              <label className="m-field">
                <span className="m-field-label">Monthly price</span>
                <input className="m-input mono" name="amount" type="number" step="0.01" defaultValue="1500" required />
              </label>
              <label className="m-field">
                <span className="m-field-label">Currency</span>
                <select className="m-select" name="currency" defaultValue={currency}>
                  {SUPPORTED_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </div>
            <label className="m-field">
              <span className="m-field-label">Entitlement keys (comma-separated)</span>
              <input className="m-input mono" name="entitlements" defaultValue="pro_access" />
            </label>
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              Create Offering
            </button>
          </form>
        )}

        {createSheet === 'radar' && (
          <form onSubmit={submitRadar} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="m-field">
              <span className="m-field-label">Rule name</span>
              <input className="m-input" name="name" placeholder="e.g. Flag large tickets" required />
            </label>
            <label className="m-field">
              <span className="m-field-label">Rule type</span>
              <select className="m-select" name="rule_type" defaultValue="max_amount_minor">
                <option value="max_amount_minor">Amount exceeds threshold</option>
                <option value="max_hourly_velocity">Hourly velocity cap</option>
              </select>
            </label>
            <div className="m-form-row">
              <label className="m-field">
                <span className="m-field-label">Threshold</span>
                <input className="m-input tabular" name="threshold" type="number" step="0.01" defaultValue="50000" required />
              </label>
              <label className="m-field">
                <span className="m-field-label">Action</span>
                <select className="m-select" name="action" defaultValue="review">
                  <option value="review">Review</option>
                  <option value="block">Block</option>
                </select>
              </label>
            </div>
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              Save Radar Rule
            </button>
          </form>
        )}

        {createSheet === 'split' && (
          <form onSubmit={submitSplit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="m-field">
              <span className="m-field-label">Recipient name</span>
              <input className="m-input" name="recipient_name" placeholder="e.g. Partner Logistics Ltd" required />
            </label>
            <label className="m-field">
              <span className="m-field-label">Account / Paybill</span>
              <input className="m-input" name="recipient_account" placeholder="Paybill 400200" required />
            </label>
            <label className="m-field">
              <span className="m-field-label">Percentage share (%)</span>
              <input className="m-input tabular" name="percent" type="number" step="0.1" min="0.1" max="95" defaultValue="10" required />
            </label>
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              Save Split Rule
            </button>
          </form>
        )}
      </BottomSheet>
    </div>
  );
}
