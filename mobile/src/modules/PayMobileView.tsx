import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Copy,
  CreditCard,
  Link2,
  Plus,
  Shield,
  Split,
  Trash2,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import { formatMoney, formatShortDate, parseMoneyInput, SUPPORTED_CURRENCIES } from '../lib/format';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';

type PaySection = 'intents' | 'links' | 'radar' | 'splits' | 'disputes';

const RAILS = [
  { id: '', label: 'Auto Smart Route (Best Rail)' },
  { id: 'mpesa_stk', label: 'M-Pesa STK Push' },
  { id: 'airtel_money', label: 'Airtel Money' },
  { id: 'mtn_momo', label: 'MTN MoMo' },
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
  const [createSheet, setCreateSheet] = useState<'intent' | 'link' | 'radar' | 'split' | null>(null);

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
        allowed_rails: ['mpesa_stk', 'airtel_money', 'pesalink_bank', 'card_3ds'],
        reusable: true,
      });
      setCreateSheet(null);
      setNotice('Reusable Payment Link created.');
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

  const treasury = overview?.treasury;
  const intents: any[] = overview?.intents || [];
  const links: any[] = overview?.links || [];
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
              {((treasury.approval_rate_bps || 0) / 100).toFixed(0)}% approval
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
              <span className="m-hero-stat-label">Review / Disp.</span>
              <span className="m-hero-stat-val">
                {formatMoney((treasury.pending_review_minor || 0) + (treasury.disputed_open_minor || 0), currency)}
              </span>
            </div>
          </div>
        </section>
      )}

      <div className="m-pill-row">
        {(
          [
            ['intents', 'Intents'],
            ['links', 'Pay Links'],
            ['radar', 'Radar'],
            ['splits', 'Splits'],
            ['disputes', 'Disputes'],
          ] as [PaySection, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`m-action-pill${section === id ? ' is-active' : ''}`}
            onClick={() => setSection(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="m-pill-row">
        <button type="button" className="m-action-pill" onClick={() => setCreateSheet('intent')}>
          <Plus size={13} /> Payment Intent
        </button>
        <button type="button" className="m-action-pill" onClick={() => setCreateSheet('link')}>
          <Link2 size={13} /> Payment Link
        </button>
        <button type="button" className="m-action-pill" onClick={() => setCreateSheet('radar')}>
          <Shield size={13} /> Radar Rule
        </button>
        <button type="button" className="m-action-pill" onClick={() => setCreateSheet('split')}>
          <Split size={13} /> Split Rule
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
            <span>Tap Payment Intent above to route across M-Pesa, Airtel, Bank, or 3DS Cards.</span>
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
                    {it.rail_name} · Radar {it.radar?.risk_score ?? 0}/100 · {formatShortDate(it.created_at)}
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
      ) : section === 'links' ? (
        links.length === 0 ? (
          <div className="m-empty">
            <Link2 size={22} />
            <p className="m-empty-title">No payment links yet</p>
            <span>Create shareable multi-rail checkout links for customers.</span>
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
                <button
                  type="button"
                  className="m-btn m-btn-secondary m-btn-sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`${window.location.origin}${l.checkout_path}`);
                    setNotice('Payment link copied.');
                  }}
                >
                  <Copy size={12} /> Copy
                </button>
              </div>
            ))}
          </div>
        )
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
                  style={{ width: 30, height: 30 }}
                  aria-label="Delete rule"
                  onClick={async () => {
                    await api(`/pay/radar/rules/${r.id}`, 'DELETE');
                    await load();
                  }}
                >
                  <Trash2 size={13} />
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
                  style={{ width: 30, height: 30 }}
                  aria-label="Delete split rule"
                  onClick={async () => {
                    await api(`/pay/splits/${s.id}`, 'DELETE');
                    await load();
                  }}
                >
                  <Trash2 size={13} />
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
                    className="m-btn m-btn-primary m-btn-block"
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
              {selectedIntent.status === 'succeeded' && (
                <button
                  type="button"
                  className="m-btn m-btn-danger m-btn-block"
                  disabled={busy}
                  onClick={() => void runSimulate(selectedIntent.id, 'refund')}
                >
                  Simulate Refund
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
            : createSheet === 'link'
              ? 'New Payment Link'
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
              <input className="m-input" name="payer_ref" placeholder="+2547..." />
            </label>
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              {busy ? 'Routing…' : 'Create & Score Intent'}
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
