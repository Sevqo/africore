import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart2,
  Bot,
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
  unreadCount,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  onCurrencyChange: (c: string) => void;
  onNavigateAction: (target: QuickActionTarget) => void;
  unreadCount: number;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [overview, setOverview] = useState<any>(null);
  const [intel, setIntel] = useState<any>(null);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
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
      api('/approvals'),
      api('/inventory'),
    ]).then(([ov, it, inv, ord, app, invy]) => {
      if (!alive) return;
      if (ov.status === 'fulfilled') setOverview(ov.value);
      if (it.status === 'fulfilled') setIntel(it.value);
      if (inv.status === 'fulfilled') setInvoices(inv.value?.data || []);
      if (ord.status === 'fulfilled') setOrders(ord.value?.data || []);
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

  const totals = intel?.totals || overview?.totals || {};
  const inflows = totals.confirmed_inflows_minor ?? overview?.confirmed_inflows_minor ?? 0;
  const outflows = totals.recorded_outflows_minor ?? overview?.recorded_outflows_minor ?? 0;
  const net = totals.net_movement_minor ?? inflows - outflows;
  const outstanding = totals.outstanding_minor ?? overview?.outstanding_minor ?? 0;
  const overdue = totals.overdue_minor ?? overview?.overdue_minor ?? 0;
  const invoicedSales = totals.invoiced_sales_minor ?? overview?.invoiced_sales_minor ?? 0;

  const chartPoints = useMemo<ChartPoint[]>(() => {
    if (Array.isArray(intel?.monthly) && intel.monthly.length > 0) {
      return intel.monthly.slice(-8).map((m: any) => ({
        label: m.month || m.label || '',
        value: Math.max(0, Number(m.inflows_minor ?? m.invoiced_minor ?? 0)),
      }));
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

      {/* THE ONLY CARD ON HOME: Hero Revenue & Shopify Smooth Line/Bar Chart */}
      <section className="m-hero-card">
        <div className="m-hero-top">
          <span className="m-hero-label">
            <TrendingUp size={14} color="var(--accent-fg)" />
            Confirmed inflows
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="m-icon-btn"
              style={{ width: 28, height: 28 }}
              aria-label={chartMode === 'line' ? 'Switch to bar chart' : 'Switch to line chart'}
              onClick={() => setChartMode((m) => (m === 'line' ? 'bar' : 'line'))}
            >
              {chartMode === 'line' ? <BarChart2 size={13} /> : <TrendingUp size={13} />}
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
                fontSize: 12,
                fontWeight: 600,
                height: 28,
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
              style={{ width: 28, height: 28 }}
              aria-label="Refresh dashboard"
              onClick={() => setRefreshTick((n) => n + 1)}
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </div>

        <div>
          <div className="m-hero-amount">
            {loading && !intel && !overview ? '···' : formatMoney(inflows, currency)}
          </div>
          <div className="m-hero-delta">
            <span className={`m-pill ${net >= 0 ? 'tone-success' : 'tone-danger'}`}>
              Net {net >= 0 ? '+' : ''}
              {formatMoney(net, currency)}
            </span>
            {intel?.as_of && <span>As of {formatShortDate(intel.as_of)}</span>}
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

      {/* T3 Code Style Quick Action Pills (Zero Cards!) */}
      <div className="m-pill-row" aria-label="Quick actions">
        <button
          type="button"
          className="m-action-pill is-accent"
          onClick={() => onNavigateAction('new-invoice')}
        >
          <FilePlus2 size={14} /> Invoice
        </button>
        <button
          type="button"
          className="m-action-pill"
          onClick={() => onNavigateAction('pos')}
        >
          <CreditCard size={14} /> POS
        </button>
        <button
          type="button"
          className="m-action-pill"
          onClick={() => onNavigateAction('new-order')}
        >
          <ShoppingBag size={14} /> Order
        </button>
        <button
          type="button"
          className="m-action-pill"
          onClick={() => onNavigateAction('new-expense')}
        >
          <Wallet size={14} /> Expense
        </button>
        <button
          type="button"
          className="m-action-pill"
          onClick={() => onNavigateAction('new-customer')}
        >
          <UserPlus size={14} /> Customer
        </button>
        <button
          type="button"
          className="m-action-pill"
          onClick={() => onNavigateAction('agent')}
        >
          <Bot size={14} /> AI Agent
        </button>
      </div>

      {/* Attention Pills (Only shown if items need action) */}
      {(overdue > 0 || approvalsCount > 0 || lowStockCount > 0 || unreadCount > 0) && (
        <div className="m-pill-row" aria-label="Needs attention">
          {overdue > 0 && (
            <button
              type="button"
              className="m-action-pill is-danger"
              onClick={() => onNavigateAction('overdue')}
            >
              <AlertTriangle size={13} /> Overdue {formatMoney(overdue, currency)}
            </button>
          )}
          {approvalsCount > 0 && (
            <button
              type="button"
              className="m-action-pill is-primary"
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
          {unreadCount > 0 && (
            <button
              type="button"
              className="m-action-pill"
              onClick={() => onNavigateAction('notifications')}
            >
              {unreadCount} unread alert{unreadCount === 1 ? '' : 's'}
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
            See all <ArrowUpRight size={13} />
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
                      {inv.customer_name || 'Customer'} · Due {formatShortDate(inv.due_date)}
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
              See all <ArrowUpRight size={13} />
            </button>
          </div>
          <div className="m-flat-list">
            {orders.slice(0, 5).map((ord) => {
              const tone = statusTone(ord.status);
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
                      {ord.customer_name || 'Customer'} ·{' '}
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
