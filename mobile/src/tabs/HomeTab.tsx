import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  ChevronRight,
  CreditCard,
  FilePlus2,
  Package,
  Receipt,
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
  SUPPORTED_CURRENCIES,
} from '../lib/format';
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
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');

    Promise.allSettled([
      api(`/overview`),
      api(`/intelligence?currency=${encodeURIComponent(currency)}`),
      api(`/records/invoices?limit=6`),
      api(`/records/orders?limit=6`),
      api(`/approvals`),
      api(`/inventory`),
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

  // Build compact sparkline bars from invoices/trend or calm baseline
  const sparkValues: number[] = (() => {
    if (Array.isArray(intel?.monthly) && intel.monthly.length > 0) {
      return intel.monthly.slice(-10).map((m: any) => Math.max(0, Number(m.inflows_minor || m.invoiced_minor || 0)));
    }
    if (invoices.length > 0) {
      return [...invoices].reverse().map((i) => Math.max(0, Number(i.total_minor || 0)));
    }
    return [12, 24, 18, 35, 29, 44, 38, 52];
  })();
  const maxSpark = Math.max(1, ...sparkValues);

  return (
    <>
      {error && (
        <div className="m-alert is-error" role="alert">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Hero Shopify × T3 Code Metric Card */}
      <section className="m-card is-hero">
        <div className="m-card-head" style={{ marginBottom: 4 }}>
          <span className="m-hero-label">
            <TrendingUp size={14} color="var(--accent-fg)" />
            Confirmed inflows · {intel?.as_of ? formatShortDate(intel.as_of) : 'Live'}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <select
              aria-label="Display currency"
              value={currency}
              onChange={(e) => onCurrencyChange(e.target.value)}
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border)',
                borderRadius: 999,
                padding: '3px 9px',
                fontSize: 12,
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                minHeight: 30,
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
              aria-label="Refresh dashboard"
              style={{ width: 30, height: 30 }}
              onClick={() => setRefreshTick((n) => n + 1)}
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </div>

        <div className="m-hero-amount mono">
          {loading && !intel && !overview ? '···' : formatMoney(inflows, currency)}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className={`m-pill ${net >= 0 ? 'tone-success' : 'tone-danger'}`}>
            Net {net >= 0 ? '+' : ''}
            {formatMoney(net, currency)}
          </span>
          <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
            Invoiced {formatMoney(invoicedSales, currency)}
          </span>
        </div>

        <div className="m-sparkline" aria-hidden="true">
          {sparkValues.map((v, idx) => (
            <div
              key={idx}
              className={`m-spark-bar${idx === sparkValues.length - 1 ? ' is-accent' : ''}`}
              style={{ height: `${Math.max(14, Math.round((v / maxSpark) * 100))}%` }}
            />
          ))}
        </div>
      </section>

      {/* Needs Attention Strip */}
      {(overdue > 0 || approvalsCount > 0 || lowStockCount > 0 || unreadCount > 0) && (
        <div className="m-attention-row" aria-label="Items needing attention">
          {overdue > 0 && (
            <button
              type="button"
              className="m-attention-chip is-danger"
              onClick={() => onNavigateAction('overdue')}
            >
              <AlertTriangle size={14} />
              Overdue {formatMoney(overdue, currency)}
            </button>
          )}
          {approvalsCount > 0 && (
            <button
              type="button"
              className="m-attention-chip is-agent"
              onClick={() => onNavigateAction('approvals')}
            >
              <Bot size={14} />
              {approvalsCount} pending approval{approvalsCount === 1 ? '' : 's'}
            </button>
          )}
          {lowStockCount > 0 && (
            <button
              type="button"
              className="m-attention-chip is-warn"
              onClick={() => onNavigateAction('inventory')}
            >
              <Package size={14} />
              {lowStockCount} low stock
            </button>
          )}
          {unreadCount > 0 && (
            <button
              type="button"
              className="m-attention-chip"
              onClick={() => onNavigateAction('notifications')}
            >
              {unreadCount} unread alert{unreadCount === 1 ? '' : 's'}
            </button>
          )}
        </div>
      )}

      {/* KPI Breakdown */}
      <div className="m-kpi-grid">
        <button
          type="button"
          className="m-kpi-cell"
          style={{ textAlign: 'left' }}
          onClick={() => onNavigateAction('invoices')}
        >
          <span className="m-kpi-label">Receivables</span>
          <span className="m-kpi-value mono">{formatMoney(outstanding, currency)}</span>
        </button>
        <button
          type="button"
          className="m-kpi-cell"
          style={{ textAlign: 'left' }}
          onClick={() => onNavigateAction('new-expense')}
        >
          <span className="m-kpi-label">Recorded expenses</span>
          <span className="m-kpi-value mono">{formatMoney(outflows, currency)}</span>
        </button>
      </div>

      {/* Shopify-inspired Quick Actions */}
      <section>
        <div className="m-card-head">
          <h3 className="m-section-title">Quick Actions</h3>
        </div>
        <div className="m-quick-grid">
          <button
            type="button"
            className="m-quick-tile"
            onClick={() => onNavigateAction('new-invoice')}
          >
            <span className="m-quick-icon tone-green">
              <FilePlus2 size={18} />
            </span>
            <span>New Invoice</span>
          </button>
          <button
            type="button"
            className="m-quick-tile"
            onClick={() => onNavigateAction('pos')}
          >
            <span className="m-quick-icon tone-blue">
              <CreditCard size={18} />
            </span>
            <span>POS Counter</span>
          </button>
          <button
            type="button"
            className="m-quick-tile"
            onClick={() => onNavigateAction('new-order')}
          >
            <span className="m-quick-icon tone-amber">
              <ShoppingBag size={18} />
            </span>
            <span>New Order</span>
          </button>
          <button
            type="button"
            className="m-quick-tile"
            onClick={() => onNavigateAction('new-expense')}
          >
            <span className="m-quick-icon">
              <Wallet size={18} />
            </span>
            <span>Log Expense</span>
          </button>
          <button
            type="button"
            className="m-quick-tile"
            onClick={() => onNavigateAction('new-customer')}
          >
            <span className="m-quick-icon">
              <UserPlus size={18} />
            </span>
            <span>Add Customer</span>
          </button>
          <button
            type="button"
            className="m-quick-tile"
            onClick={() => onNavigateAction('agent')}
          >
            <span className="m-quick-icon tone-purple">
              <Bot size={18} />
            </span>
            <span>Ask AI Agent</span>
          </button>
        </div>
      </section>

      {/* Recent Invoices */}
      <section>
        <div className="m-card-head">
          <h3 className="m-section-title">Recent Invoices</h3>
          <button
            type="button"
            onClick={() => onNavigateAction('invoices')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              fontSize: 12.5,
              fontWeight: 600,
              color: 'var(--accent-fg)',
            }}
          >
            See all <ArrowUpRight size={14} />
          </button>
        </div>

        {loading && invoices.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="m-skeleton" />
            <div className="m-skeleton" />
          </div>
        ) : invoices.length === 0 ? (
          <div className="m-card m-empty">
            <Receipt size={24} />
            <p className="m-empty-title">No invoices yet</p>
            <span>Tap New Invoice above to send your first invoice.</span>
          </div>
        ) : (
          <div className="m-list">
            {invoices.slice(0, 4).map((inv) => (
              <button
                key={inv.id}
                type="button"
                className="m-list-row"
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
                  <span className="m-row-amount mono">
                    {formatMoney(inv.total_minor, inv.currency || currency)}
                  </span>
                  <StatusPill status={inv.status} />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Recent Orders */}
      {orders.length > 0 && (
        <section>
          <div className="m-card-head">
            <h3 className="m-section-title">Recent Orders</h3>
            <button
              type="button"
              onClick={() => onNavigateAction('orders')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--accent-fg)',
              }}
            >
              See all <ChevronRight size={14} />
            </button>
          </div>
          <div className="m-list">
            {orders.slice(0, 4).map((ord) => (
              <button
                key={ord.id}
                type="button"
                className="m-list-row"
                onClick={() => onNavigateAction('orders')}
              >
                <div className="m-row-main">
                  <div className="m-row-title">
                    {ord.number || `Order ${String(ord.id).slice(0, 6)}`}
                  </div>
                  <div className="m-row-sub">
                    {ord.customer_name || 'Customer'} · {formatShortDate(ord.issue_date || ord.created_at)}
                  </div>
                </div>
                <div className="m-row-end">
                  <span className="m-row-amount mono">
                    {formatMoney(ord.total_minor, ord.currency || currency)}
                  </span>
                  <StatusPill status={ord.status} />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
