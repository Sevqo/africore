import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Database,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  TrendingUp,
  Truck,
  Webhook,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import { formatMoney, formatShortDate, parseMoneyInput, todayISO } from '../lib/format';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';

export type PlatformServiceModule =
  | 'reconciliation'
  | 'intelligence'
  | 'forecasts'
  | 'cash_flow'
  | 'data_connect'
  | 'fulfillment'
  | 'protected_payments'
  | 'webhooks_verify';

export function PlatformServiceMobileView({
  service,
  api,
  scope,
  currency,
}: {
  service: PlatformServiceModule;
  api: OrgApi;
  scope: string;
  currency: string;
}) {
  if (service === 'reconciliation') return <ReconciliationMobileView api={api} scope={scope} currency={currency} />;
  if (service === 'intelligence') return <IntelligenceMobileView api={api} scope={scope} currency={currency} />;
  if (service === 'forecasts') return <ForecastsMobileView api={api} scope={scope} currency={currency} />;
  if (service === 'cash_flow') return <CashFlowMobileView api={api} scope={scope} currency={currency} />;
  if (service === 'data_connect') return <DataConnectMobileView api={api} scope={scope} currency={currency} />;
  if (service === 'fulfillment') return <FulfillmentMobileView api={api} scope={scope} />;
  if (service === 'protected_payments') return <ProtectedPaymentsMobileView api={api} scope={scope} currency={currency} />;
  return <WebhooksVerifyMobileView api={api} scope={scope} />;
}

/* 1. SMART RECONCILIATION */
function ReconciliationMobileView({ api, scope, currency }: { api: OrgApi; scope: string; currency: string }) {
  const [rec, setRec] = useState<any>(null);
  const [scan, setScan] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api('/reconciliation')
      .then((r) => alive && setRec(r))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [scope, rev]);

  async function runAutoMatch(apply: boolean) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await api('/reconciliation/auto-match', 'POST', { currency, apply, min_score: 75 });
      setScan(r);
      setNotice(
        apply
          ? `Allocated ${(r.applied || []).filter((x: any) => x.status === 'allocated').length} matches.`
          : `Found ${r.high_confidence_count || 0} high-confidence matches across ${r.inflows_analyzed || 0} inflows.`,
      );
      if (apply) setRev((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function dismissException(id: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/reconciliation/${id}/resolve`, 'POST', {
        action: 'dismiss',
        reason: 'Reviewed and resolved from mobile',
      });
      setNotice('Exception resolved.');
      setRev((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="m-skeleton" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && <div className="m-alert is-error">{error}</div>}
      {notice && <div className="m-alert is-success">{notice}</div>}
      <div className="m-btn-row">
        <button type="button" className="m-btn m-btn-secondary m-btn-sm" disabled={busy} onClick={() => runAutoMatch(false)}>
          <RefreshCw size={13} /> Preview Matches
        </button>
        <button type="button" className="m-btn m-btn-accent m-btn-sm" disabled={busy} onClick={() => runAutoMatch(true)}>
          <Check size={13} /> Auto-Match All
        </button>
      </div>

      {scan?.matches?.length > 0 && (
        <section className="m-section">
          <h3 className="m-section-title">Smart matches · {scan.matches.length}</h3>
          <div className="m-flat-list">
            {scan.matches.map((m: any) => (
              <div key={m.inflow_id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{m.best_match?.invoice_reference} · {m.best_match?.score}%</div>
                  <div className="m-row-sub">
                    {formatMoney(m.amount_minor, currency)} · {(m.best_match?.reasons || []).slice(0, 2).join(', ')}
                  </div>
                </div>
                <StatusPill status={m.best_match?.confidence || 'medium'} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="m-section">
        <h3 className="m-section-title">Exceptions · {(rec?.exceptions || []).length}</h3>
        {(rec?.exceptions || []).length === 0 ? (
          <div className="m-empty">
            <Check size={20} />
            <p className="m-empty-title">No reconciliation exceptions</p>
          </div>
        ) : (
          <div className="m-flat-list">
            {rec.exceptions.map((ex: any) => (
              <div key={ex.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{String(ex.reason || '').replaceAll('_', ' ')}</div>
                  <div className="m-row-sub">{ex.status} · {String(ex.event_id || '').slice(0, 8)}</div>
                </div>
                {ex.status === 'pending_review' && (
                  <button type="button" className="m-btn m-btn-ghost m-btn-sm" disabled={busy} onClick={() => dismissException(ex.id)}>
                    Resolve
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* 2. CFO FINANCIAL INTELLIGENCE */
function IntelligenceMobileView({ api, scope, currency }: { api: OrgApi; scope: string; currency: string }) {
  const [deep, setDeep] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api(`/intelligence/deep?currency=${encodeURIComponent(currency)}&window_days=90`)
      .then((r) => alive && setDeep(r))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [scope, currency]);

  if (loading) return <div className="m-skeleton" />;
  if (error) return <div className="m-alert is-error">{error}</div>;

  const k = deep?.kpis || {};
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="m-kv-list">
        <div className="m-kv-row">
          <span className="m-kv-label">Financial Health Score</span>
          <span className="m-kv-value">{deep?.health_score ?? 0} / 100</span>
        </div>
        <div className="m-kv-row">
          <span className="m-kv-label">DSO / DPO</span>
          <span className="m-kv-value">{k.dso_days ?? 0}d / {k.dpo_days ?? 0}d</span>
        </div>
        <div className="m-kv-row">
          <span className="m-kv-label">Net Margin</span>
          <span className="m-kv-value">{((k.net_margin_bps || 0) / 100).toFixed(1)}%</span>
        </div>
        <div className="m-kv-row">
          <span className="m-kv-label">Monthly Burn</span>
          <span className="m-kv-value">{formatMoney(k.monthly_burn_minor || 0, currency)}</span>
        </div>
        <div className="m-kv-row">
          <span className="m-kv-label">Cash Runway</span>
          <span className="m-kv-value">
            {k.runway_months === 99 ? 'Cash-positive' : k.runway_months != null ? `${k.runway_months} months` : '—'}
          </span>
        </div>
        <div className="m-kv-row">
          <span className="m-kv-label">Recurring MRR</span>
          <span className="m-kv-value">{formatMoney(k.mrr_minor || 0, currency)}</span>
        </div>
        <div className="m-kv-row">
          <span className="m-kv-label">AfriCore Pay Settled</span>
          <span className="m-kv-value">{formatMoney(deep?.pay_intelligence?.settled_volume_minor || 0, currency)}</span>
        </div>
      </div>

      {(deep?.anomalies || []).length > 0 && (
        <section className="m-section">
          <h3 className="m-section-title">Anomalies &amp; Signals</h3>
          <div className="m-flat-list">
            {deep.anomalies.map((an: any, i: number) => (
              <div key={i} className="m-flat-row">
                <span className="m-row-icon"><AlertTriangle size={14} /></span>
                <div className="m-row-main">
                  <div className="m-row-title">{an.title}</div>
                  <div className="m-row-sub">{an.detail}</div>
                </div>
                <StatusPill status={an.severity || 'medium'} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* 3. MULTI-SCENARIO FORECASTS */
function ForecastsMobileView({ api, scope, currency }: { api: OrgApi; scope: string; currency: string }) {
  const [data, setData] = useState<any>(null);
  const [horizon, setHorizon] = useState(90);
  const [startCash, setStartCash] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadForecast(h = horizon) {
    setLoading(true);
    setError('');
    try {
      const startMinor = startCash.trim() ? parseMoneyInput(startCash, currency) : null;
      const r = await api('/forecasts/compare', 'POST', {
        currency,
        horizon_days: h,
        starting_balance_minor: startMinor,
      });
      setData(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadForecast(horizon);
  }, [scope, currency]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && <div className="m-alert is-error">{error}</div>}
      <div className="m-chips">
        {[30, 60, 90].map((d) => (
          <button
            key={d}
            type="button"
            className={`m-chip${horizon === d ? ' is-active' : ''}`}
            onClick={() => {
              setHorizon(d);
              void loadForecast(d);
            }}
          >
            {d} days
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          className="m-input"
          type="number"
          placeholder={`Opening cash (${currency})`}
          value={startCash}
          onChange={(e) => setStartCash(e.target.value)}
        />
        <button type="button" className="m-btn m-btn-secondary m-btn-sm" onClick={() => void loadForecast(horizon)}>
          <TrendingUp size={13} /> Run
        </button>
      </div>
      {loading ? (
        <div className="m-skeleton" />
      ) : (
        <div className="m-flat-list">
          {(['conservative', 'expected', 'optimistic'] as const).map((k) => {
            const sc = data?.scenarios?.[k];
            if (!sc) return null;
            return (
              <div key={k} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title" style={{ textTransform: 'capitalize' }}>
                    {k} · {formatMoney(sc.ending_balance_minor, currency)}
                  </div>
                  <div className="m-row-sub">
                    In {formatMoney(sc.inflow_total_minor, currency)} · Out {formatMoney(sc.outflow_total_minor, currency)}
                    {sc.zero_cash_date ? ` · Zero-cash ${sc.zero_cash_date}` : ''}
                  </div>
                </div>
                <StatusPill status={sc.zero_cash_date ? 'overdue' : 'active'} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* 4. CASH FLOW & OBLIGATIONS */
function CashFlowMobileView({ api, scope, currency }: { api: OrgApi; scope: string; currency: string }) {
  const [cf, setCf] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api(`/cash-flow/overview?currency=${encodeURIComponent(currency)}`)
      .then((r) => alive && setCf(r))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [scope, currency, rev]);

  async function payObligation(id: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/obligations/${id}/fulfill`, 'POST', {
        action: 'fulfill',
        record_expense: true,
        allow_early: true,
      });
      setNotice('Obligation paid and logged to Expenses.');
      setRev((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createObligation(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api('/obligations', 'POST', {
        description: String(fd.description || '').trim(),
        amount_minor: parseMoneyInput(String(fd.amount || '0'), currency),
        currency,
        next_due_date: String(fd.next_due_date || todayISO()),
        recurrence: String(fd.recurrence || 'monthly'),
        category: String(fd.category || 'operations'),
      });
      setCreateOpen(false);
      setNotice('Recurring obligation scheduled.');
      setRev((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="m-skeleton" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && <div className="m-alert is-error">{error}</div>}
      {notice && <div className="m-alert is-success">{notice}</div>}
      <div className="m-kv-list">
        <div className="m-kv-row">
          <span className="m-kv-label">Operating Cash Flow</span>
          <span className="m-kv-value">{formatMoney(cf?.operating?.net_minor || 0, currency)}</span>
        </div>
        <div className="m-kv-row">
          <span className="m-kv-label">Investing Cash Flow</span>
          <span className="m-kv-value">{formatMoney(cf?.investing?.net_minor || 0, currency)}</span>
        </div>
        <div className="m-kv-row">
          <span className="m-kv-label">Financing Cash Flow</span>
          <span className="m-kv-value">{formatMoney(cf?.financing?.net_minor || 0, currency)}</span>
        </div>
        <div className="m-kv-row">
          <span className="m-kv-label">Monthly Recurring Bills</span>
          <span className="m-kv-value">{formatMoney(cf?.monthly_recurring_obligations_minor || 0, currency)}</span>
        </div>
      </div>

      <button type="button" className="m-action-pill" onClick={() => setCreateOpen(true)}>
        <Plus size={14} /> Schedule Recurring Bill
      </button>

      <section className="m-section">
        <h3 className="m-section-title">Upcoming 30 days · {(cf?.upcoming_30d || []).length}</h3>
        {(cf?.upcoming_30d || []).length === 0 ? (
          <div className="m-empty">
            <Activity size={20} />
            <p className="m-empty-title">No upcoming obligations due</p>
          </div>
        ) : (
          <div className="m-flat-list">
            {cf.upcoming_30d.map((ob: any) => (
              <div key={ob.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{ob.description}</div>
                  <div className="m-row-sub">
                    {formatMoney(ob.amount_minor, ob.currency || currency)} · Due {formatShortDate(ob.next_due_date)}
                  </div>
                </div>
                <button type="button" className="m-btn m-btn-secondary m-btn-sm" disabled={busy} onClick={() => payObligation(ob.id)}>
                  Pay
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <BottomSheet open={createOpen} onClose={() => setCreateOpen(false)} title="Schedule Obligation">
        <form onSubmit={createObligation} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="m-field">
            <label className="m-label">Description</label>
            <input name="description" className="m-input" required placeholder="Office rent or cloud hosting" />
          </div>
          <div className="m-field">
            <label className="m-label">Amount ({currency})</label>
            <input name="amount" className="m-input" type="number" step="0.01" required />
          </div>
          <div className="m-field">
            <label className="m-label">Next due date</label>
            <input name="next_due_date" className="m-input" type="date" defaultValue={todayISO()} required />
          </div>
          <div className="m-field">
            <label className="m-label">Recurrence</label>
            <select name="recurrence" className="m-select" defaultValue="monthly">
              <option value="once">Once</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>
          <button type="submit" className="m-btn m-btn-primary" disabled={busy}>
            Save Obligation
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}

/* 5. DATA & CONNECT */
function DataConnectMobileView({ api, scope, currency }: { api: OrgApi; scope: string; currency: string }) {
  const [quality, setQuality] = useState<any>(null);
  const [connectors, setConnectors] = useState<any[]>([]);
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.allSettled([api('/data/quality'), api('/connectors')]).then(([q, c]) => {
      if (!alive) return;
      if (q.status === 'fulfilled') setQuality(q.value);
      if (c.status === 'fulfilled') setConnectors(c.value?.data || []);
    });
    return () => { alive = false; };
  }, [scope, rev]);

  async function importCsv() {
    if (!csv.trim()) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const parsed = await api('/data/parse-statement', 'POST', {
        source_type: 'auto',
        csv,
        currency,
      });
      const res = await api('/data/imports', 'POST', {
        source_id: `mobile_${parsed.detected_source_type || 'csv'}`,
        purpose: 'Mobile statement import for expense tracking and reconciliation',
        authorized: true,
        rows: parsed.rows,
      });
      setCsv('');
      setNotice(`Imported ${res.imported} records (${parsed.detected_source_type}).`);
      setRev((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function routeExpenses() {
    setBusy(true);
    setError('');
    try {
      const r = await api('/data/route-expenses', 'POST', { limit: 100 });
      setNotice(`Routed ${r.routed || 0} outflows into Expenses.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function syncConnector(id: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/connectors/${id}/sync`, 'POST', {});
      setNotice('Connector synced.');
      setRev((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && <div className="m-alert is-error">{error}</div>}
      {notice && <div className="m-alert is-success">{notice}</div>}
      <div className="m-field">
        <label className="m-label">Paste M-Pesa or Bank CSV</label>
        <textarea
          className="m-textarea"
          rows={4}
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          placeholder="Date,Description,Debit,Credit,Balance..."
        />
      </div>
      <div className="m-btn-row">
        <button type="button" className="m-btn m-btn-accent m-btn-sm" disabled={busy || !csv.trim()} onClick={importCsv}>
          <Database size={13} /> Parse &amp; Import
        </button>
        <button type="button" className="m-btn m-btn-secondary m-btn-sm" disabled={busy} onClick={routeExpenses}>
          Route Outflows → Expenses
        </button>
      </div>

      <section className="m-section">
        <h3 className="m-section-title">Sources · {(quality?.sources || []).length}</h3>
        <div className="m-flat-list">
          {(quality?.sources || []).map((s: any) => (
            <div key={s.source_id} className="m-flat-row">
              <div className="m-row-main">
                <div className="m-row-title">{s.source_id}</div>
                <div className="m-row-sub">{s.records} records · {formatShortDate(s.last_sync)}</div>
              </div>
              <StatusPill status={s.stale ? 'warning' : 'active'} />
            </div>
          ))}
        </div>
      </section>

      <section className="m-section">
        <h3 className="m-section-title">Connectors · {connectors.length}</h3>
        <div className="m-flat-list">
          {connectors.map((c) => (
            <div key={c.id} className="m-flat-row">
              <div className="m-row-main">
                <div className="m-row-title">{c.provider}</div>
                <div className="m-row-sub">{c.status}</div>
              </div>
              <button type="button" className="m-btn m-btn-ghost m-btn-sm" disabled={busy} onClick={() => syncConnector(c.id)}>
                Sync
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/* 6. FULFILLMENT & OTP POD */
function FulfillmentMobileView({ api, scope }: { api: OrgApi; scope: string }) {
  const [shipments, setShipments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api('/shipments')
      .then((r) => alive && setShipments(r?.data || []))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [scope, rev]);

  async function advance(id: string, status: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/shipments/${id}/transition`, 'POST', { status, note: `Updated on mobile` });
      setNotice(`Shipment moved to ${status.replaceAll('_', ' ')}.`);
      setRev((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="m-skeleton" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {error && <div className="m-alert is-error">{error}</div>}
      {notice && <div className="m-alert is-success">{notice}</div>}
      {shipments.length === 0 ? (
        <div className="m-empty">
          <Truck size={20} />
          <p className="m-empty-title">No shipments yet</p>
        </div>
      ) : (
        <div className="m-flat-list">
          {shipments.map((s) => (
            <div key={s.id} className="m-flat-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>{s.tracking_reference || s.id.slice(0, 8)}</strong>
                <StatusPill status={s.status} />
              </div>
              <div className="m-row-sub">
                {s.courier} {s.delivery_otp ? `· OTP: ${s.delivery_otp}` : ''}
              </div>
              {(s.allowed_next_states || []).length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {s.allowed_next_states.slice(0, 3).map((st: string) => (
                    <button
                      key={st}
                      type="button"
                      className="m-btn m-btn-secondary m-btn-sm"
                      disabled={busy}
                      onClick={() => advance(s.id, st)}
                    >
                      → {st.replaceAll('_', ' ')}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* 7. PROTECTED PAYMENTS & DISPUTES */
function ProtectedPaymentsMobileView({ api, scope, currency }: { api: OrgApi; scope: string; currency: string }) {
  const [sales, setSales] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.allSettled([api('/protected-sales'), api('/disputes')])
      .then(([s, d]) => {
        if (!alive) return;
        if (s.status === 'fulfilled') setSales(s.value?.data || []);
        if (d.status === 'fulfilled') setDisputes(d.value?.data || []);
      })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [scope]);

  if (loading) return <div className="m-skeleton" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && <div className="m-alert is-error">{error}</div>}
      <section className="m-section">
        <h3 className="m-section-title">Protected Sales · {sales.length}</h3>
        {sales.length === 0 ? (
          <div className="m-empty">
            <Lock size={20} />
            <p className="m-empty-title">No protected agreements</p>
          </div>
        ) : (
          <div className="m-flat-list">
            {sales.map((s) => (
              <div key={s.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{s.title || `Agreement ${s.id.slice(0, 8)}`}</div>
                  <div className="m-row-sub">
                    {formatMoney(Number(s.amount_minor || 0), s.currency || currency)} · {String(s.state || '').replaceAll('_', ' ')}
                  </div>
                </div>
                <StatusPill status={s.state || 'pending'} />
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="m-section">
        <h3 className="m-section-title">Disputes · {disputes.length}</h3>
        <div className="m-flat-list">
          {disputes.map((d) => (
            <div key={d.id} className="m-flat-row">
              <div className="m-row-main">
                <div className="m-row-title">{d.reason || 'Dispute'}</div>
                <div className="m-row-sub">{formatShortDate(d.created_at)}</div>
              </div>
              <StatusPill status={d.status || 'open'} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/* 8. WEBHOOKS & VERIFICATION API */
function WebhooksVerifyMobileView({ api, scope }: { api: OrgApi; scope: string }) {
  const [sub, setSub] = useState<'webhooks' | 'verify'>('webhooks');
  const [wh, setWh] = useState<{ data: any[]; deliveries: any[] }>({ data: [], deliveries: [] });
  const [jwt, setJwt] = useState('');
  const [verifyRes, setVerifyRes] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.allSettled([api('/webhooks'), api('/verification/history')]).then(([w, h]) => {
      if (!alive) return;
      if (w.status === 'fulfilled') setWh({ data: w.value?.data || [], deliveries: w.value?.deliveries || [] });
      if (h.status === 'fulfilled') setHistory(h.value?.data || []);
    });
    return () => { alive = false; };
  }, [scope, rev]);

  async function pingWebhook(id: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/webhooks/${id}/test`, 'POST', {});
      setNotice('Signed test ping dispatched.');
      setRev((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runVerify() {
    setBusy(true);
    setError('');
    try {
      const r = await api('/verification', 'POST', { credential: jwt.trim() });
      setVerifyRes(r);
      setNotice(`Verified: ${r.overall || 'checked'}`);
      setRev((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && <div className="m-alert is-error">{error}</div>}
      {notice && <div className="m-alert is-success">{notice}</div>}
      <div className="m-chips">
        <button type="button" className={`m-chip${sub === 'webhooks' ? ' is-active' : ''}`} onClick={() => setSub('webhooks')}>
          Webhooks ({wh.data.length})
        </button>
        <button type="button" className={`m-chip${sub === 'verify' ? ' is-active' : ''}`} onClick={() => setSub('verify')}>
          Verification API ({history.length})
        </button>
      </div>

      {sub === 'webhooks' ? (
        <div className="m-flat-list">
          {wh.data.length === 0 ? (
            <div className="m-empty">
              <Webhook size={20} />
              <p className="m-empty-title">No webhook endpoints</p>
            </div>
          ) : (
            wh.data.map((ep) => (
              <div key={ep.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{ep.url}</div>
                  <div className="m-row-sub">{ep.environment}</div>
                </div>
                <button type="button" className="m-btn m-btn-secondary m-btn-sm" disabled={busy} onClick={() => pingWebhook(ep.id)}>
                  Ping
                </button>
              </div>
            ))
          )}
        </div>
      ) : (
        <>
          <div className="m-field">
            <label className="m-label">Compact VC JWT</label>
            <textarea
              className="m-textarea"
              rows={4}
              value={jwt}
              onChange={(e) => setJwt(e.target.value)}
              placeholder="Paste signed W3C VC JWT…"
            />
          </div>
          <button type="button" className="m-btn m-btn-primary" disabled={busy || jwt.trim().length < 20} onClick={runVerify}>
            <Shield size={14} /> Verify Credential
          </button>
          {verifyRes && (
            <div className="m-alert is-success">
              Result: {verifyRes.overall || 'checked'} · Signature: {verifyRes.signature || 'verified'}
            </div>
          )}
          <div className="m-flat-list">
            {history.slice(0, 10).map((h) => (
              <div key={h.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{String(h.check_kind || 'credential').toUpperCase()}</div>
                  <div className="m-row-sub">{h.overall} · {formatShortDate(h.created_at)}</div>
                </div>
                <StatusPill status={h.valid ? 'active' : 'warning'} />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
