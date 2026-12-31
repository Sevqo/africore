import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  ChevronRight,
  CreditCard,
  FileText,
  Grid2x2,
  Package,
  RefreshCw,
  ShoppingBag,
  Store,
  TrendingUp,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import {
  formatMoney,
  formatShortDate,
  statusTone,
  SUPPORTED_CURRENCIES,
} from '../lib/format';
import { RevenueChart, type ChartPoint } from '../components/RevenueChart';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';

export type QuickActionTarget =
  | 'new-invoice'
  | 'new-order'
  | 'pos'
  | 'new-expense'
  | 'new-customer'
  | 'agent'
  | 'approvals'
  | 'overdue'
  | 'inventory'
  | 'notifications'
  | 'orders'
  | 'invoices'
  | 'payments';

export function HomeTab({
  api,
  scope,
  currency,
  workspaceName = 'AfriCore',
  environment = 'sandbox',
  onCurrencyChange,
  onNavigateAction,
  onOpenLauncher,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  workspaceName?: string;
  environment?: 'sandbox' | 'production';
  onCurrencyChange: (c: string) => void;
  onNavigateAction: (target: QuickActionTarget) => void;
  onOpenLauncher?: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [overview, setOverview] = useState<any>(null);
  const [intel, setIntel] = useState<any>(null);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [approvalsCount, setApprovalsCount] = useState(0);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [chartMode, setChartMode] = useState<'line' | 'bar'>('line');
  const [refreshTick, setRefreshTick] = useState(0);
  const [inspectRow, setInspectRow] = useState<{ kind: 'invoice' | 'order'; row: any } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');

    Promise.allSettled([
      api('/overview'),
      api(`/intelligence?currency=${encodeURIComponent(currency)}`),
      api('/records/invoices?limit=12'),
      api('/records/orders?limit=8'),
      api('/records/customers?limit=100'),
      api('/approvals'),
      api('/inventory'),
    ]).then(([ov, it, inv, ord, cust, app, invy]) => {
      if (!alive) return;
      if (ov.status === 'fulfilled') setOverview(ov.value);
      if (it.status === 'fulfilled') setIntel(it.value);
      if (inv.status === 'fulfilled') setInvoices(inv.value?.data || []);
      if (ord.status === 'fulfilled') setOrders(ord.value?.data || []);
      if (cust.status === 'fulfilled') setCustomers(cust.value?.data || []);
      if (app.status === 'fulfilled') {
        const list = app.value?.data || app.value?.approvals || [];
        setApprovalsCount(list.filter((a: any) => a.status === 'pending').length);
      }
      if (invy.status === 'fulfilled') {
        const low =
          invy.value?.low_stock?.length ??
          (invy.value?.summary?.low_stock_count || 0);
        setLowStockCount(Number(low) || 0);
      }
      if (ov.status === 'rejected' && it.status === 'rejected') {
        setError(ov.reason?.message || 'Unable to load workspace summary.');
      }
      setLoading(false);
    });

    return () => {
      alive = false;
    };
  }, [scope, currency, refreshTick]);

  const customerMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of customers) {
      if (c?.id && c?.name) map.set(String(c.id), String(c.name));
    }
    return map;
  }, [customers]);

  const resolveCustomer = (row: any) =>
    row?.customer_name ||
    (row?.customer_id ? customerMap.get(String(row.customer_id)) : undefined) ||
    row?.customer?.name ||
    '';

  const totals = intel?.totals || overview?.totals || {};
  const inflows = totals.confirmed_inflows_minor ?? overview?.confirmed_inflows_minor ?? 0;
  const outflows = totals.recorded_outflows_minor ?? overview?.recorded_outflows_minor ?? 0;
  const net = totals.net_movement_minor ?? inflows - outflows;
  const outstanding = totals.outstanding_minor ?? overview?.outstanding_minor ?? 0;
  const overdue = totals.overdue_minor ?? overview?.overdue_minor ?? 0;
  const agingEntries = Object.entries(overview?.aging || {});
  const providerEvents: any[] = Array.isArray(overview?.events) ? overview.events : [];

  const chartPoints = useMemo<ChartPoint[]>(() => {
    if (Array.isArray(intel?.series) && intel.series.length > 0) {
      const activeDays = intel.series
        .filter(
          (pt: any) =>
            Number(pt.confirmed_inflows_minor || 0) > 0 ||
            Number(pt.recorded_outflows_minor || 0) > 0,
        )
        .slice(-10);
      if (activeDays.length >= 2) {
        return activeDays.map((pt: any) => ({
          label: formatShortDate(pt.date).replace(/,\s*\d{4}$/, ''),
          value: Math.max(0, Number(pt.confirmed_inflows_minor ?? 0)),
        }));
      }
    }
    if (invoices.length > 0) {
      const byDay = new Map<string, number>();
      for (const inv of [...invoices].reverse()) {
        const d = formatShortDate(inv.issue_date || inv.created_at).replace(/,\s*\d{4}$/, '');
        byDay.set(d, (byDay.get(d) || 0) + Math.max(0, Number(inv.total_minor || 0)));
      }
      const list = [...byDay.entries()].map(([label, value]) => ({ label, value }));
      if (list.length === 1) {
        return [{ label: 'Prior', value: 0 }, list[0]];
      }
      return list;
    }
    return [
      { label: 'Start', value: 0 },
      { label: 'Today', value: inflows },
    ];
  }, [intel, invoices, inflows]);

  async function quickIssueOrConfirm() {
    if (!inspectRow) return;
    setBusy(true);
    setError('');
    try {
      const path =
        inspectRow.kind === 'invoice'
          ? `/records/invoices/${inspectRow.row.id}`
          : `/records/orders/${inspectRow.row.id}`;
      const nextStatus = inspectRow.kind === 'invoice' ? 'issued' : 'confirmed';
      const updated = await api(path, 'PATCH', { status: nextStatus });
      setInspectRow({ ...inspectRow, row: updated });
      setRefreshTick((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && (
        <div className="m-alert is-error" role="alert">
          <AlertTriangle size={15} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Desktop-Parity Workspace Title Header */}
      <div className="m-ws-heading">
        <div style={{ minWidth: 0 }}>
          <span className="m-eyebrow">
            {workspaceName} · BUSINESS · {environment.toUpperCase()}
          </span>
          <h1 className="m-page-title">Business Overview</h1>
          <p className="m-page-sub">
            Track payments, outstanding invoices, and activity that needs attention.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <select
            aria-label="Display currency"
            className="m-select-pill"
            value={currency}
            onChange={(e) => onCurrencyChange(e.target.value)}
          >
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="m-icon-btn"
            style={{ width: 36, height: 36 }}
            aria-label="Refresh dashboard"
            onClick={() => setRefreshTick((n) => n + 1)}
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* Desktop-Parity Odoo 4-Cell Flat Hairline KPI Strip (.o-kpi-row) */}
      <section className="m-odoo-kpi-grid" aria-label="Key business metrics">
        <button
          type="button"
          className="m-odoo-kpi-cell"
          onClick={() => onNavigateAction('payments')}
        >
          <span className="m-odoo-kpi-label">Confirmed inflows</span>
          <strong className="m-odoo-kpi-val">
            {loading && !intel && !overview ? '···' : formatMoney(inflows, currency)}
          </strong>
          <span className="m-odoo-kpi-sub">
            {environment === 'sandbox' ? 'Test payment events' : `${currency} · covered records`}
          </span>
        </button>

        <button
          type="button"
          className="m-odoo-kpi-cell"
          onClick={() => onNavigateAction('invoices')}
        >
          <span className="m-odoo-kpi-label">Receivables</span>
          <strong className="m-odoo-kpi-val">
            {loading && !intel && !overview ? '···' : formatMoney(outstanding, currency)}
          </strong>
          <span className="m-odoo-kpi-sub">Open issued balance</span>
        </button>

        <button
          type="button"
          className="m-odoo-kpi-cell"
          onClick={() => onNavigateAction('overdue')}
        >
          <span className="m-odoo-kpi-label">Overdue</span>
          <strong
            className="m-odoo-kpi-val"
            style={{ color: overdue > 0 ? 'var(--danger)' : 'var(--fg)' }}
          >
            {loading && !intel && !overview ? '···' : formatMoney(overdue, currency)}
          </strong>
          <span className="m-odoo-kpi-sub">
            {overdue > 0 ? 'Needs follow-up' : 'All current'}
          </span>
        </button>

        <button
          type="button"
          className="m-odoo-kpi-cell"
          onClick={() => onNavigateAction('new-expense')}
        >
          <span className="m-odoo-kpi-label">Recorded outflows</span>
          <strong className="m-odoo-kpi-val">
            {loading && !intel && !overview ? '···' : formatMoney(outflows, currency)}
          </strong>
          <span className="m-odoo-kpi-sub">Expenses &amp; payouts</span>
        </button>
      </section>

      {/* Attention Badges if Pending */}
      {(approvalsCount > 0 || lowStockCount > 0) && (
        <div className="m-chips" aria-label="Needs attention">
          {approvalsCount > 0 && (
            <button
              type="button"
              className="m-chip"
              onClick={() => onNavigateAction('approvals')}
            >
              {approvalsCount} pending approval{approvalsCount === 1 ? '' : 's'}
            </button>
          )}
          {lowStockCount > 0 && (
            <button
              type="button"
              className="m-action-pill is-warn"
              onClick={() => onNavigateAction('inventory')}
            >
              <Package size={13} /> {lowStockCount} low stock
            </button>
          )}
        </div>
      )}

      {/* Desktop-Parity Financial Activity Chart Panel */}
      <section className="m-panel">
        <div className="m-hero-top">
          <div>
            <span className="m-eyebrow">FINANCIAL ACTIVITY</span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 16, fontWeight: 700 }} className="tabular">
                Net {net >= 0 ? '+' : ''}
                {formatMoney(net, currency)}
              </strong>
              {intel?.as_of && (
                <span style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                  as of {formatShortDate(intel.as_of)}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="m-icon-btn"
            style={{ width: 34, height: 34 }}
            aria-label={chartMode === 'line' ? 'Switch to bar chart' : 'Switch to line chart'}
            onClick={() => setChartMode((m) => (m === 'line' ? 'bar' : 'line'))}
          >
            {chartMode === 'line' ? <BarChart2 size={15} /> : <TrendingUp size={15} />}
          </button>
        </div>

        <RevenueChart points={chartPoints} mode={chartMode} currency={currency} />
      </section>

      {/* Desktop-Parity Quick Actions Panel */}
      <section className="m-panel" aria-label="Business quick actions">
        <div>
          <span className="m-eyebrow">WORKSPACE</span>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Quick actions</h2>
        </div>
        <div className="m-flat-list" style={{ border: 0, borderRadius: 0, margin: '0 -14px -6px' }}>
          {(
            [
              ['new-invoice', 'Create or review invoices', FileText, 'tone-green'],
              ['payments', 'AfriCore Pay & checkout links', CreditCard, 'tone-green'],
              ['pos', 'Open POS counter', Store, 'tone-amber'],
              ['new-order', 'Create a sales order', ShoppingBag, 'tone-blue'],
              ['new-expense', 'Record an expense', Wallet, 'tone-amber'],
              ['new-customer', 'Add a customer', UserPlus, 'tone-purple'],
            ] as [QuickActionTarget, string, typeof FileText, string][]
          ).map(([target, label, IconComp, tone]) => (
            <button
              key={target}
              type="button"
              className="m-flat-row"
              onClick={() => onNavigateAction(target)}
            >
              <span className={`m-row-icon ${tone}`}>
                <IconComp size={16} />
              </span>
              <span className="m-row-main">
                <span className="m-row-title">{label}</span>
              </span>
              <ChevronRight size={15} color="var(--fg-muted)" />
            </button>
          ))}
          {onOpenLauncher && (
            <button type="button" className="m-flat-row" onClick={onOpenLauncher}>
              <span className="m-row-icon tone-green">
                <Grid2x2 size={16} />
              </span>
              <span className="m-row-main">
                <span className="m-row-title">Switch app (All 26 business apps)</span>
              </span>
              <ChevronRight size={15} color="var(--fg-muted)" />
            </button>
          )}
        </div>
      </section>

      {/* Desktop-Parity Receivables Aging Panel */}
      {agingEntries.length > 0 && (
        <section className="m-panel">
          <div className="m-hero-top">
            <div>
              <span className="m-eyebrow">INVOICES</span>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Receivables aging</h2>
            </div>
            <button
              type="button"
              className="m-section-link"
              onClick={() => onNavigateAction('invoices')}
            >
              View invoices <ChevronRight size={14} />
            </button>
          </div>
          <div className="m-aging-list">
            {agingEntries.map(([label, value]) => {
              const pct = Math.max(
                0,
                Math.min(100, (Number(value) / Math.max(1, outstanding)) * 100),
              );
              return (
                <div className="m-aging-row" key={label}>
                  <span style={{ color: 'var(--fg-secondary)', textTransform: 'capitalize' }}>
                    {label.replaceAll('_', ' ')}
                  </span>
                  <div className="m-aging-bar">
                    <i style={{ width: `${pct}%` }} />
                  </div>
                  <strong className="tabular">{formatMoney(Number(value), currency)}</strong>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Invoices */}
      <section className="m-section">
        <div className="m-section-head">
          <h3 className="m-section-title">Recent invoices</h3>
          <button
            type="button"
            className="m-section-link"
            onClick={() => onNavigateAction('invoices')}
          >
            View all <ChevronRight size={14} />
          </button>
        </div>

        {loading && invoices.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="m-skeleton" />
            <div className="m-skeleton" />
          </div>
        ) : invoices.length === 0 ? (
          <div className="m-empty">
            <p className="m-empty-title">No invoices yet</p>
            <span>Use Quick actions above to create and issue your first invoice.</span>
          </div>
        ) : (
          <div className="m-flat-list">
            {invoices.slice(0, 5).map((inv) => {
              const tone = statusTone(inv.status);
              const customerLabel = resolveCustomer(inv);
              return (
                <button
                  key={inv.id}
                  type="button"
                  className="m-flat-row"
                  onClick={() => setInspectRow({ kind: 'invoice', row: inv })}
                >
                  <div className="m-row-main">
                    <div className="m-row-title">
                      {inv.number || inv.reference || `Invoice ${String(inv.id).slice(0, 6)}`}
                    </div>
                    <div className="m-row-sub">
                      {customerLabel ? `${customerLabel} · ` : ''}Due {formatShortDate(inv.due_date)}
                    </div>
                  </div>
                  <div className="m-row-end">
                    <span className="m-row-amount">
                      {formatMoney(inv.total_minor, inv.currency || currency)}
                    </span>
                    <span className="m-status-inline">
                      <span className={`m-status-dot tone-${tone}`} />
                      {String(inv.status || 'draft').replaceAll('_', ' ')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Orders */}
      {orders.length > 0 && (
        <section className="m-section">
          <div className="m-section-head">
            <h3 className="m-section-title">Recent orders</h3>
            <button
              type="button"
              className="m-section-link"
              onClick={() => onNavigateAction('orders')}
            >
              View all <ChevronRight size={14} />
            </button>
          </div>
          <div className="m-flat-list">
            {orders.slice(0, 5).map((ord) => {
              const tone = statusTone(ord.status);
              const customerLabel = resolveCustomer(ord);
              return (
                <button
                  key={ord.id}
                  type="button"
                  className="m-flat-row"
                  onClick={() => setInspectRow({ kind: 'order', row: ord })}
                >
                  <div className="m-row-main">
                    <div className="m-row-title">
                      {ord.number || `Order ${String(ord.id).slice(0, 6)}`}
                    </div>
                    <div className="m-row-sub">
                      {customerLabel ? `${customerLabel} · ` : ''}
                      {formatShortDate(ord.issue_date || ord.created_at)}
                    </div>
                  </div>
                  <div className="m-row-end">
                    <span className="m-row-amount">
                      {formatMoney(ord.total_minor, ord.currency || currency)}
                    </span>
                    <span className="m-status-inline">
                      <span className={`m-status-dot tone-${tone}`} />
                      {String(ord.status || 'draft').replaceAll('_', ' ')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Desktop-Parity Recent Provider Events */}
      {providerEvents.length > 0 && (
        <section className="m-section">
          <div className="m-section-head">
            <h3 className="m-section-title">Recent provider events</h3>
            <button
              type="button"
              className="m-section-link"
              onClick={() => onNavigateAction('payments')}
            >
              View payments <ChevronRight size={14} />
            </button>
          </div>
          <div className="m-flat-list">
            {providerEvents.slice(0, 5).map((ev: any) => (
              <div key={ev.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title mono" style={{ fontSize: 12.5 }}>
                    {ev.provider_ref || ev.id}
                  </div>
                  <div className="m-row-sub">{formatShortDate(ev.created_at)}</div>
                </div>
                <span className="m-row-amount">
                  {formatMoney(Number(ev.amount_minor || 0), ev.currency || currency)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Inline Record Quick-View Sheet */}
      <BottomSheet
        open={Boolean(inspectRow)}
        title={
          inspectRow?.row?.number ||
          inspectRow?.row?.reference ||
          (inspectRow?.kind === 'invoice' ? 'Invoice Details' : 'Order Details')
        }
        onClose={() => setInspectRow(null)}
      >
        {inspectRow && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <StatusPill status={inspectRow.row.status} />
              <strong className="mono" style={{ fontSize: 20 }}>
                {formatMoney(inspectRow.row.total_minor, inspectRow.row.currency || currency)}
              </strong>
            </div>
            <div className="m-kv-list">
              <div className="m-kv-row">
                <span className="m-kv-label">Customer</span>
                <span className="m-kv-value">{resolveCustomer(inspectRow.row) || '—'}</span>
              </div>
              <div className="m-kv-row">
                <span className="m-kv-label">Issued</span>
                <span className="m-kv-value">
                  {formatShortDate(inspectRow.row.issue_date || inspectRow.row.created_at)}
                </span>
              </div>
              {inspectRow.row.due_date && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Due date</span>
                  <span className="m-kv-value">{formatShortDate(inspectRow.row.due_date)}</span>
                </div>
              )}
            </div>
            <div className="m-btn-row">
              {inspectRow.row.status === 'draft' && (
                <button
                  type="button"
                  className="m-btn m-btn-primary"
                  style={{ flex: 1 }}
                  disabled={busy}
                  onClick={() => void quickIssueOrConfirm()}
                >
                  {busy
                    ? 'Updating…'
                    : inspectRow.kind === 'invoice'
                      ? 'Issue Invoice'
                      : 'Confirm Order'}
                </button>
              )}
              <button
                type="button"
                className="m-btn m-btn-secondary"
                style={{ flex: 1 }}
                onClick={() => {
                  const kind = inspectRow.kind;
                  setInspectRow(null);
                  onNavigateAction(kind === 'invoice' ? 'invoices' : 'orders');
                }}
              >
                Open {inspectRow.kind === 'invoice' ? 'Invoices' : 'Orders'}
              </button>
            </div>
          </>
        )}
      </BottomSheet>
    </>
  );
}
