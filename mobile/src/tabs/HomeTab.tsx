import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  ChevronRight,
  CreditCard,
  FilePlus2,
  Package,
  RefreshCw,
  ShoppingBag,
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
  | 'invoices';

export function HomeTab({
  api,
  scope,
  currency,
  onCurrencyChange,
  onNavigateAction,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  onCurrencyChange: (c: string) => void;
  onNavigateAction: (target: QuickActionTarget) => void;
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
  const invoicedSales = totals.invoiced_sales_minor ?? overview?.invoiced_sales_minor ?? 0;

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

  return (
    <>
      {error && (
        <div className="m-alert is-error" role="alert">
          <AlertTriangle size={15} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Hero Revenue & Chart Panel */}
      <section className="m-hero-card">
        <div className="m-hero-top">
          <span className="m-hero-label">Confirmed inflows</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <button
              type="button"
              className="m-icon-btn"
              style={{ width: 26, height: 26 }}
              aria-label={chartMode === 'line' ? 'Switch to bar chart' : 'Switch to line chart'}
              onClick={() => setChartMode((m) => (m === 'line' ? 'bar' : 'line'))}
            >
              {chartMode === 'line' ? <BarChart2 size={12} /> : <TrendingUp size={12} />}
            </button>
            <select
              aria-label="Display currency"
              value={currency}
              onChange={(e) => onCurrencyChange(e.target.value)}
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border)',
                borderRadius: 999,
                padding: '0 8px',
                fontSize: 11.5,
                fontWeight: 600,
                height: 26,
              }}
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
              style={{ width: 26, height: 26 }}
              aria-label="Refresh dashboard"
              onClick={() => setRefreshTick((n) => n + 1)}
            >
              <RefreshCw size={11.5} />
            </button>
          </div>
        </div>

        <div>
          <div className="m-hero-amount">
            {loading && !intel && !overview ? '···' : formatMoney(inflows, currency)}
          </div>
          <div className="m-hero-delta">
            <span
              className="tabular"
              style={{ color: net >= 0 ? 'var(--fg-secondary)' : 'var(--danger)' }}
            >
              Net {net >= 0 ? '+' : ''}
              {formatMoney(net, currency)}
            </span>
            {intel?.as_of && <span>· {formatShortDate(intel.as_of)}</span>}
          </div>
        </div>

        <RevenueChart points={chartPoints} mode={chartMode} currency={currency} />

        {/* Embedded hairline stats — zero extra cards */}
        <div className="m-hero-stats">
          <button
            type="button"
            className="m-hero-stat"
            onClick={() => onNavigateAction('invoices')}
          >
            <span className="m-hero-stat-label">Invoiced</span>
            <span className="m-hero-stat-val">{formatMoney(invoicedSales, currency)}</span>
          </button>
          <button
            type="button"
            className="m-hero-stat"
            onClick={() => onNavigateAction('invoices')}
          >
            <span className="m-hero-stat-label">Receivables</span>
            <span className="m-hero-stat-val">{formatMoney(outstanding, currency)}</span>
          </button>
          <button
            type="button"
            className="m-hero-stat"
            onClick={() => onNavigateAction('new-expense')}
          >
            <span className="m-hero-stat-label">Expenses</span>
            <span className="m-hero-stat-val">{formatMoney(outflows, currency)}</span>
          </button>
        </div>
      </section>

      {/* Monochrome T3 Code Quick Action Pills */}
      <div className="m-pill-row" aria-label="Quick actions">
        <button
          type="button"
          className="m-action-pill"
          onClick={() => onNavigateAction('new-invoice')}
        >
          <FilePlus2 size={13} /> Invoice
        </button>
        <button
          type="button"
          className="m-action-pill"
          onClick={() => onNavigateAction('pos')}
        >
          <CreditCard size={13} /> POS
        </button>
        <button
          type="button"
          className="m-action-pill"
          onClick={() => onNavigateAction('new-order')}
        >
          <ShoppingBag size={13} /> Order
        </button>
        <button
          type="button"
          className="m-action-pill"
          onClick={() => onNavigateAction('new-expense')}
        >
          <Wallet size={13} /> Expense
        </button>
        <button
          type="button"
          className="m-action-pill"
          onClick={() => onNavigateAction('new-customer')}
        >
          <UserPlus size={13} /> Customer
        </button>
      </div>

      {/* Subtle Attention Pills (Only when overdue / approvals / low stock exist) */}
      {(overdue > 0 || approvalsCount > 0 || lowStockCount > 0) && (
        <div className="m-pill-row" aria-label="Needs attention">
          {overdue > 0 && (
            <button
              type="button"
              className="m-action-pill is-danger"
              onClick={() => onNavigateAction('overdue')}
            >
              <AlertTriangle size={12} /> Overdue {formatMoney(overdue, currency)}
            </button>
          )}
          {approvalsCount > 0 && (
            <button
              type="button"
              className="m-action-pill"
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
              <Package size={12} /> {lowStockCount} low stock
            </button>
          )}
        </div>
      )}

      {/* Flat Embedded Recent Invoices */}
      <section className="m-section">
        <div className="m-section-head">
          <h3 className="m-section-title">Recent invoices</h3>
          <button
            type="button"
            className="m-section-link"
            onClick={() => onNavigateAction('invoices')}
          >
            All <ChevronRight size={13} />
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
            <span>Tap Invoice above to create your first one.</span>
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
                  onClick={() => onNavigateAction('invoices')}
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

      {/* Flat Embedded Recent Orders */}
      {orders.length > 0 && (
        <section className="m-section">
          <div className="m-section-head">
            <h3 className="m-section-title">Recent orders</h3>
            <button
              type="button"
              className="m-section-link"
              onClick={() => onNavigateAction('orders')}
            >
              All <ChevronRight size={13} />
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
                  onClick={() => onNavigateAction('orders')}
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
    </>
  );
}
