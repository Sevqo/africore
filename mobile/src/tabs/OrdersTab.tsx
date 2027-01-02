import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Minus,
  Plus,
  Receipt,
  Search,
  Send,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import {
  formatMoney,
  formatShortDate,
  parseMoneyInput,
  plusDaysISO,
  SUPPORTED_CURRENCIES,
  todayISO,
} from '../lib/format';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';

const PayMobileView = lazy(() =>
  import('../modules/PayMobileView').then((m) => ({ default: m.PayMobileView })),
);

export type OrdersSegment = 'orders' | 'invoices' | 'quotations' | 'payments' | 'pos';

export function OrdersTab({
  api,
  scope,
  currency,
  initialSegment = 'orders',
  initialStatusFilter = 'all',
  autoOpenCreate,
  onClearAutoCreate,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  initialSegment?: OrdersSegment;
  initialStatusFilter?: string;
  autoOpenCreate?: 'order' | 'invoice' | null;
  onClearAutoCreate?: () => void;
}) {
  const [segment, setSegment] = useState<OrdersSegment>(initialSegment);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [rows, setRows] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<any>(null);
  const [checkoutLink, setCheckoutLink] = useState('');
  const [createOpen, setCreateOpen] = useState<'order' | 'invoice' | 'quote' | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    setSegment(initialSegment);
  }, [initialSegment]);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  useEffect(() => {
    if (autoOpenCreate) {
      setSegment(autoOpenCreate === 'invoice' ? 'invoices' : 'orders');
      setCreateOpen(autoOpenCreate);
      onClearAutoCreate?.();
    }
  }, [autoOpenCreate, onClearAutoCreate]);

  useEffect(() => {
    if (segment === 'pos' || segment === 'payments') return;
    let alive = true;
    setLoading(true);
    setError('');

    const q = debouncedQuery.trim();
    const path =
      segment === 'orders'
        ? `/records/orders?limit=60${q ? '&q=' + encodeURIComponent(q) : ''}`
        : segment === 'invoices'
          ? `/records/invoices?limit=60${q ? '&q=' + encodeURIComponent(q) : ''}`
          : `/sales/quotations?limit=60`;

    Promise.allSettled([api(path), api('/records/customers?limit=100')]).then(([main, cust]) => {
      if (!alive) return;
      if (main.status === 'fulfilled') {
        const list = main.value?.data || main.value?.quotations || main.value?.payments || [];
        setRows(Array.isArray(list) ? list : []);
      } else {
        setError(main.reason?.message || 'Unable to load records.');
        setRows([]);
      }
      if (cust.status === 'fulfilled') {
        setCustomers(cust.value?.data || []);
      }
      setLoading(false);
    });

    return () => {
      alive = false;
    };
  }, [scope, segment, debouncedQuery, revision]);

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
    row?.provider ||
    '';

  const filtered = useMemo(() => {
    let list = rows;
    if (query && (segment === 'quotations' || segment === 'payments')) {
      const q = query.toLowerCase();
      list = list.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
    }
    if (statusFilter !== 'all') {
      list = list.filter((r) => String(r.status || '').toLowerCase() === statusFilter);
    }
    return list;
  }, [rows, statusFilter, query, segment]);

  async function issueInvoice(inv: any) {
    setBusy(true);
    setError('');
    try {
      const updated = await api(`/records/invoices/${inv.id}`, 'PATCH', { status: 'issued' });
      setSelected(updated);
      setNotice('Invoice issued.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createPaymentLink(inv: any) {
    setBusy(true);
    setError('');
    try {
      const res = await api('/payment-requests', 'POST', { document_id: inv.id });
      const href = res?.checkout_url || (res?.token ? `${window.location.origin}/checkout/${res.token}` : '');
      setCheckoutLink(href);
      setNotice('Payment link created.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmOrder(ord: any) {
    setBusy(true);
    setError('');
    try {
      const updated = await api(`/records/orders/${ord.id}`, 'PATCH', { status: 'confirmed' });
      setSelected(updated);
      setNotice('Order confirmed.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const cur = String(fd.currency || currency);
    const unitPriceMinor = parseMoneyInput(String(fd.unit_price || '0'), cur);
    const qty = Math.max(1, Number(fd.quantity || 1));

    try {
      if (createOpen === 'quote') {
        const dueDate = String(fd.due_date || plusDaysISO(14));
        await api('/sales/quotations', 'POST', {
          customer_id: String(fd.customer_id),
          currency: cur,
          issue_date: todayISO(),
          due_date: dueDate,
          valid_until: dueDate,
          items: [
            {
              description: String(fd.description || 'Line item').trim(),
              quantity: qty,
              unit_price_minor: unitPriceMinor,
            },
          ],
          discount_minor: 0,
          tax_bps: 0,
          notes: String(fd.notes || '').trim(),
        });
        setNotice('Quotation created.');
      } else {
        const endpoint = createOpen === 'invoice' ? '/records/invoices' : '/records/orders';
        await api(endpoint, 'POST', {
          customer_id: String(fd.customer_id),
          currency: cur,
          issue_date: todayISO(),
          due_date: String(fd.due_date || plusDaysISO(14)),
          items: [
            {
              description: String(fd.description || 'Service or product').trim(),
              quantity: qty,
              unit_price_minor: unitPriceMinor,
            },
          ],
          discount_minor: 0,
          tax_bps: Math.round(Number(fd.tax_percent || 0) * 100),
          notes: String(fd.notes || '').trim(),
        });
        setNotice(createOpen === 'invoice' ? 'Draft invoice created.' : 'Order created.');
      }
      setCreateOpen(null);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="m-module-bar" role="tablist" aria-label="Sales & orders views">
        {(
          [
            ['orders', 'Orders'],
            ['invoices', 'Invoices'],
            ['quotations', 'Quotations'],
            ['payments', 'AfriCore Pay'],
            ['pos', 'POS'],
          ] as [OrdersSegment, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={segment === id}
            className={`m-module-tab${segment === id ? ' is-active' : ''}`}
            onClick={() => {
              setSegment(id);
              setStatusFilter('all');
              setNotice('');
              setError('');
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <div className="m-alert is-success" role="status">
          <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="m-alert is-error" role="alert">
          {error}
        </div>
      )}

      {segment === 'pos' ? (
        <MobilePOSCounter api={api} scope={scope} currency={currency} />
      ) : segment === 'payments' ? (
        <Suspense fallback={<div className="m-skeleton" />}>
          <PayMobileView api={api} scope={scope} currency={currency} />
        </Suspense>
      ) : (
        <>
          <div className="m-search-row">
            <div className="m-search-box">
              <Search size={16} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${segment}…`}
              />
            </div>
            <button
              type="button"
              className="m-btn m-btn-primary"
              style={{ padding: '0 14px', flexShrink: 0 }}
              onClick={() =>
                setCreateOpen(
                  segment === 'invoices'
                    ? 'invoice'
                    : segment === 'quotations'
                      ? 'quote'
                      : 'order',
                )
              }
            >
              <Plus size={17} /> New
            </button>
          </div>

          <div className="m-pill-row">
            {['all', 'draft', 'issued', 'confirmed', 'paid', 'overdue', 'pending'].map((st) => (
              <button
                key={st}
                type="button"
                className={`m-action-pill${statusFilter === st ? ' is-active' : ''}`}
                style={{ height: 30, fontSize: 12 }}
                onClick={() => setStatusFilter(st)}
              >
                {st[0].toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>

          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="m-skeleton" />
              <div className="m-skeleton" />
              <div className="m-skeleton" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="m-empty">
              {segment === 'invoices' ? <Receipt size={22} /> : <ShoppingBag size={22} />}
              <p className="m-empty-title">No {segment} found</p>
              <span>
                {statusFilter !== 'all'
                  ? `No ${segment} match the "${statusFilter}" filter.`
                  : `Create your first entry using the New button.`}
              </span>
            </div>
          ) : (
            <div className="m-flat-list">
              {filtered.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="m-flat-row"
                  onClick={() => {
                    setSelected(row);
                    setCheckoutLink('');
                  }}
                >
                  <div className="m-row-main">
                    <div className="m-row-title">
                      {row.number ||
                        row.reference ||
                        row.provider_reference ||
                        `${segment.slice(0, -1)} ${String(row.id).slice(0, 8)}`}
                    </div>
                    <div className="m-row-sub">
                      {resolveCustomer(row) ? `${resolveCustomer(row)} · ` : ''}
                      {formatShortDate(row.due_date || row.issue_date || row.created_at)}
                    </div>
                  </div>
                  <div className="m-row-end">
                    <span className="m-row-amount">
                      {formatMoney(
                        row.total_minor ?? row.amount_minor ?? row.paid_minor ?? 0,
                        row.currency || currency,
                      )}
                    </span>
                    <StatusPill status={row.status} />
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {/* Record Detail Sheet */}
      <BottomSheet
        open={Boolean(selected)}
        title={selected?.number || selected?.reference || 'Record Details'}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <StatusPill status={selected.status} />
              <span className="mono" style={{ fontSize: 22, fontWeight: 700 }}>
                {formatMoney(
                  selected.total_minor ?? selected.amount_minor ?? 0,
                  selected.currency || currency,
                )}
              </span>
            </div>

            <div className="m-kv-list">
              <div className="m-kv-row">
                <span className="m-kv-label">Customer</span>
                <span className="m-kv-value">{resolveCustomer(selected) || '—'}</span>
              </div>
              <div className="m-kv-row">
                <span className="m-kv-label">Date</span>
                <span className="m-kv-value">
                  {formatShortDate(selected.issue_date || selected.created_at)}
                </span>
              </div>
              {selected.due_date && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Due date</span>
                  <span className="m-kv-value">{formatShortDate(selected.due_date)}</span>
                </div>
              )}
              {typeof selected.paid_minor === 'number' && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Paid</span>
                  <span className="m-kv-value">
                    {formatMoney(selected.paid_minor, selected.currency || currency)}
                  </span>
                </div>
              )}
            </div>

            {Array.isArray(selected.items) && selected.items.length > 0 && (
              <div>
                <h4 className="m-section-title" style={{ marginBottom: 4 }}>
                  Line items
                </h4>
                <div className="m-flat-list">
                  {selected.items.map((it: any, idx: number) => (
                    <div key={idx} className="m-flat-row">
                      <div className="m-row-main">
                        <div className="m-row-title">{it.description || it.name}</div>
                        <div className="m-row-sub">
                          Qty {it.quantity} × {formatMoney(it.unit_price_minor, selected.currency || currency)}
                        </div>
                      </div>
                      <span className="m-row-amount">
                        {formatMoney(
                          (it.quantity || 1) * (it.unit_price_minor || 0),
                          selected.currency || currency,
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {checkoutLink && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>
                <span className="m-field-label">Payment link</span>
                <code className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>
                  {checkoutLink}
                </code>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="m-btn m-btn-secondary m-btn-sm"
                    onClick={() => navigator.clipboard?.writeText(checkoutLink)}
                  >
                    <Copy size={14} /> Copy link
                  </button>
                  <a
                    className="m-btn m-btn-accent m-btn-sm"
                    href={checkoutLink}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={14} /> Open checkout
                  </a>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {segment === 'invoices' && selected.status === 'draft' && (
                <button
                  type="button"
                  className="m-btn m-btn-accent m-btn-block"
                  disabled={busy}
                  onClick={() => issueInvoice(selected)}
                >
                  <Send size={16} /> Issue Invoice
                </button>
              )}
              {segment === 'invoices' && ['issued', 'partially_paid', 'overdue'].includes(selected.status) && (
                <button
                  type="button"
                  className="m-btn m-btn-primary m-btn-block"
                  disabled={busy}
                  onClick={() => createPaymentLink(selected)}
                >
                  <CreditCard size={15} /> Generate Payment Link
                </button>
              )}
              {segment === 'orders' && selected.status === 'draft' && (
                <button
                  type="button"
                  className="m-btn m-btn-accent m-btn-block"
                  disabled={busy}
                  onClick={() => confirmOrder(selected)}
                >
                  <CheckCircle2 size={16} /> Confirm Order
                </button>
              )}
            </div>
          </>
        )}
      </BottomSheet>

      {/* Create Order / Invoice / Quotation Sheet */}
      <BottomSheet
        open={Boolean(createOpen)}
        title={
          createOpen === 'invoice'
            ? 'New Invoice'
            : createOpen === 'quote'
              ? 'New Quotation'
              : 'New Customer Order'
        }
        onClose={() => setCreateOpen(null)}
      >
        <form onSubmit={submitCreate} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          <label className="m-field">
            <span className="m-field-label">Customer</span>
            <select className="m-select" name="customer_id" required defaultValue={customers[0]?.id || ''}>
              {customers.length === 0 && <option value="">Add a customer first in Catalog</option>}
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.email ? `(${c.email})` : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="m-field">
            <span className="m-field-label">Item / service description</span>
            <input
              className="m-input"
              name="description"
              placeholder="e.g. Monthly supply delivery"
              required
            />
          </label>

          <div className="m-form-row">
            <label className="m-field">
              <span className="m-field-label">Quantity</span>
              <input className="m-input mono" name="quantity" type="number" min="1" defaultValue="1" required />
            </label>
            <label className="m-field">
              <span className="m-field-label">Unit price ({currency})</span>
              <input
                className="m-input mono"
                name="unit_price"
                type="number"
                step="0.01"
                min="0"
                placeholder="1500.00"
                required
              />
            </label>
          </div>

          <div className="m-form-row">
            <label className="m-field">
              <span className="m-field-label">Currency</span>
              <select className="m-select" name="currency" defaultValue={currency}>
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="m-field">
              <span className="m-field-label">Due / valid date</span>
              <input className="m-input" name="due_date" type="date" defaultValue={plusDaysISO(14)} />
            </label>
          </div>

          {createOpen !== 'quote' && (
            <label className="m-field">
              <span className="m-field-label">Tax % (optional)</span>
              <input className="m-input mono" name="tax_percent" type="number" step="0.1" min="0" defaultValue="0" />
            </label>
          )}

          <label className="m-field">
            <span className="m-field-label">Notes</span>
            <textarea className="m-textarea" name="notes" placeholder="Payment instructions or delivery notes…" />
          </label>

          <button
            type="submit"
            className="m-btn m-btn-accent m-btn-block"
            disabled={busy || customers.length === 0}
          >
            <FileText size={16} />
            {busy ? 'Saving…' : createOpen === 'invoice' ? 'Create Draft Invoice' : createOpen === 'quote' ? 'Create Quotation' : 'Create Order'}
          </button>
        </form>
      </BottomSheet>
    </>
  );
}

/**
 * Touch-First Mobile POS Counter — Canonical Odoo 20 parity (registers, shifts, cash drawer,
 * live stock availability, split tender, draft->quote->confirm, receipts & Z-report closure)
 */
function MobilePOSCounter({
  api,
  scope,
  currency,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
}) {
  const [posView, setPosView] = useState<'counter' | 'sales'>('counter');
  const [registers, setRegisters] = useState<any[]>([]);
  const [selectedRegisterId, setSelectedRegisterId] = useState<string>('');
  const [registerDetail, setRegisterDetail] = useState<any>(null);
  const [activeSession, setActiveSession] = useState<any>(null);
  const [drawerInfo, setDrawerInfo] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>('');
  const [recentSales, setRecentSales] = useState<any[]>([]);
  const [cart, setCart] = useState<{ product: any; qty: number }[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [shiftModal, setShiftModal] = useState<'open' | 'close' | null>(null);
  const [openingCash, setOpeningCash] = useState('0');
  const [closingCash, setClosingCash] = useState('0');
  const [varianceReason, setVarianceReason] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'electronic' | 'split'>('cash');
  const [cashPart, setCashPart] = useState('');
  const [tendered, setTendered] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [receipt, setReceipt] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  // Load registers + fallback products
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    Promise.allSettled([api('/pos/registers'), api('/products?limit=80')]).then(
      ([posRes, prodRes]) => {
        if (!alive) return;
        if (posRes.status === 'fulfilled') {
          const regs = posRes.value?.registers || posRes.value?.data || [];
          setRegisters(regs);
          if (regs.length > 0) {
            setSelectedRegisterId((prev) =>
              prev && regs.some((r: any) => r.id === prev) ? prev : regs[0].id,
            );
          }
        }
        if (prodRes.status === 'fulfilled') {
          setProducts(prodRes.value?.data || []);
        } else if (posRes.status === 'rejected') {
          setError(posRes.reason?.message || 'POS service is not activated in this workspace yet.');
        }
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [scope, revision]);

  // Load selected register overview, register-scoped products (with live stock), active session drawer & recent sales
  useEffect(() => {
    if (!selectedRegisterId) return;
    let alive = true;
    Promise.allSettled([
      api(`/pos/registers/${selectedRegisterId}`),
      api(`/pos/registers/${selectedRegisterId}/products`),
      api(`/pos/registers/${selectedRegisterId}/sales`),
    ]).then(([ovRes, prodRes, salesRes]) => {
      if (!alive) return;
      if (ovRes.status === 'fulfilled') {
        const ov = ovRes.value;
        setRegisterDetail(ov);
        const openSess = (ov?.sessions || []).find((s: any) => s.status === 'open') || null;
        setActiveSession(openSess);
        if (openSess) {
          api(`/pos/sessions/${openSess.id}`)
            .then((dr) => {
              if (alive) setDrawerInfo(dr);
            })
            .catch(() => {});
        } else {
          setDrawerInfo(null);
        }
      }
      if (prodRes.status === 'fulfilled' && Array.isArray(prodRes.value?.data)) {
        if (prodRes.value.data.length > 0) {
          setProducts(prodRes.value.data);
        }
        setCategories(prodRes.value?.categories || []);
      }
      if (salesRes.status === 'fulfilled') {
        setRecentSales(salesRes.value?.data || []);
      }
    });
    return () => {
      alive = false;
    };
  }, [selectedRegisterId, scope, revision]);

  const selectedRegister = registerDetail?.register || registers.find((r) => r.id === selectedRegisterId) || null;
  const regCurrency = selectedRegister?.data?.currency || currency;
  const allowElectronic =
    selectedRegister?.data?.electronic_method && selectedRegister.data.electronic_method !== 'disabled';

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (activeCategory && String(p.category || '') !== activeCategory) return false;
      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.sku || '').toLowerCase().includes(q) ||
        String(p.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, activeCategory]);

  const cartSubtotalMinor = cart.reduce(
    (sum, item) => sum + Number(item.product.sale_price_minor || item.product.price_minor || 0) * item.qty,
    0,
  );
  const discountMinor = Math.min(
    cartSubtotalMinor,
    Math.max(0, parseMoneyInput(discountInput || '0', regCurrency)),
  );
  const cartTotalMinor = Math.max(0, cartSubtotalMinor - discountMinor);
  const cartCount = cart.reduce((sum, item) => sum + item.qty, 0);

  function addItem(product: any) {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { product, qty: 1 }];
    });
  }

  function updateQty(productId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((i) => (i.product.id === productId ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0),
    );
  }

  async function submitOpenShift(e: FormEvent) {
    e.preventDefault();
    if (!selectedRegister) return;
    setBusy(true);
    setError('');
    try {
      const res = await api(`/pos/registers/${selectedRegister.id}/sessions`, 'POST', {
        expected_register_version: selectedRegister.version || 1,
        opening_cash_minor: parseMoneyInput(openingCash || '0', regCurrency),
        note: 'Opened from mobile counter',
        acknowledge_count: true,
      });
      setActiveSession(res?.session || res);
      setShiftModal(null);
      setNotice('Register shift opened.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitCloseShift(e: FormEvent) {
    e.preventDefault();
    if (!activeSession) return;
    setBusy(true);
    setError('');
    try {
      await api(`/pos/sessions/${activeSession.id}/close`, 'POST', {
        expected_version: activeSession.version || 1,
        counted_cash_minor: parseMoneyInput(closingCash || '0', regCurrency),
        variance_reason: varianceReason.trim(),
        acknowledge_close: true,
      });
      setActiveSession(null);
      setDrawerInfo(null);
      setShiftModal(null);
      setNotice('Shift closed and cash drawer reconciled.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function completeSale() {
    setBusy(true);
    setError('');
    try {
      if (selectedRegister && activeSession) {
        // Canonical Odoo-style 2-step POS checkout: Draft -> Quote Hash -> Confirm
        const draft = await api(`/pos/sessions/${activeSession.id}/drafts`, 'POST', {
          expected_session_version: activeSession.version || 1,
          customer_id: null,
          items: cart.map((i) => ({
            product_id: i.product.id,
            quantity_milli: i.qty * 1000,
          })),
          discount_minor: discountMinor,
          notes: 'Mobile POS counter sale',
        });
        const quoteTotal = draft?.quote?.amounts?.total_minor ?? cartTotalMinor;
        const cashApplied =
          paymentMethod === 'cash'
            ? quoteTotal
            : paymentMethod === 'split'
              ? Math.min(quoteTotal, parseMoneyInput(cashPart || '0', regCurrency))
              : 0;
        const cashTendered =
          cashApplied > 0
            ? Math.max(cashApplied, parseMoneyInput(tendered || '0', regCurrency) || cashApplied)
            : 0;

        const confirmed = await api(`/pos/sales/${draft.id}/confirm`, 'POST', {
          expected_version: draft.version || 1,
          quote_hash: draft.quote?.quote_hash,
          payment_intent: paymentMethod,
          cash_amount_minor: cashApplied,
          tendered_cash_minor: cashTendered,
          handover_now: paymentMethod === 'cash',
          acknowledge_recorded_cash: cashApplied > 0,
          acknowledge_sandbox_electronic: ['electronic', 'split'].includes(paymentMethod),
          acknowledge_handover: paymentMethod === 'cash',
        });

        setReceipt({
          id: confirmed?.invoice?.number || confirmed?.sale?.id || draft.id.slice(0, 8),
          total_minor: quoteTotal,
          change_minor: Math.max(0, cashTendered - cashApplied),
          currency: regCurrency,
          method: paymentMethod,
          checkout_url: confirmed?.checkout?.url || null,
          items: cart,
        });
        setRevision((n) => n + 1);
      } else {
        // Fallback when no POS register is configured yet: record direct order via canonical orders
        const customersRes = await api('/records/customers?limit=5').catch(() => ({ data: [] }));
        const walkIn = customersRes?.data?.[0];
        if (!walkIn) {
          throw new Error('Create a walk-in customer or configure a POS register first.');
        }
        const created = await api('/records/orders', 'POST', {
          customer_id: walkIn.id,
          currency: regCurrency,
          issue_date: todayISO(),
          due_date: todayISO(),
          items: cart.map((i) => ({
            description: i.product.name,
            quantity: i.qty,
            unit_price_minor: Number(i.product.sale_price_minor || i.product.price_minor || 0),
          })),
          notes: `Mobile POS (${paymentMethod})`,
        });
        setReceipt({
          id: created?.number || created?.id || 'SALE',
          total_minor: cartTotalMinor,
          change_minor: 0,
          currency: regCurrency,
          method: paymentMethod,
          items: cart,
        });
      }
      setCart([]);
      setDiscountInput('');
      setCheckoutOpen(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="m-pos-grid">
        <div className="m-skeleton" style={{ height: 92 }} />
        <div className="m-skeleton" style={{ height: 92 }} />
        <div className="m-skeleton" style={{ height: 92 }} />
        <div className="m-skeleton" style={{ height: 92 }} />
      </div>
    );
  }

  const expectedCashMinor = drawerInfo?.expected_minor ?? activeSession?.data?.opening_cash_minor ?? 0;
  const countedPreviewMinor = parseMoneyInput(closingCash || '0', regCurrency);
  const variancePreviewMinor = countedPreviewMinor - expectedCashMinor;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

      {/* Register & Shift Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '4px 0 8px',
          borderBottom: '0.5px solid var(--hairline)',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 650, fontSize: 14.5 }}>
            {selectedRegister?.data?.name || selectedRegister?.name || 'Quick Counter'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
            {activeSession
              ? `Shift open · Drawer ${formatMoney(expectedCashMinor, regCurrency)}`
              : registers.length
                ? 'Shift closed · Open to ring sales'
                : 'No POS register yet · Saving to Orders'}
          </div>
        </div>
        {selectedRegister && !activeSession ? (
          <button
            type="button"
            className="m-btn m-btn-primary m-btn-sm"
            disabled={busy}
            onClick={() => {
              setOpeningCash('0');
              setShiftModal('open');
            }}
          >
            Open Shift
          </button>
        ) : activeSession ? (
          <button
            type="button"
            className="m-btn m-btn-secondary m-btn-sm"
            disabled={busy}
            onClick={() => {
              setClosingCash(String(expectedCashMinor / (['UGX', 'RWF'].includes(regCurrency) ? 1 : 100)));
              setVarianceReason('');
              setShiftModal('close');
            }}
          >
            Close Shift
          </button>
        ) : (
          <StatusPill status="active" label="Quick Mode" />
        )}
      </div>

      {/* Multi-Register Switcher + Counter/Sales Toggle */}
      <div className="m-pill-row">
        <button
          type="button"
          className={`m-action-pill${posView === 'counter' ? ' is-primary' : ''}`}
          onClick={() => setPosView('counter')}
        >
          Counter
        </button>
        {selectedRegister && (
          <button
            type="button"
            className={`m-action-pill${posView === 'sales' ? ' is-primary' : ''}`}
            onClick={() => setPosView('sales')}
          >
            Receipts ({recentSales.length})
          </button>
        )}
        {registers.length > 1 &&
          registers.map((r) => (
            <button
              key={r.id}
              type="button"
              className={`m-action-pill${selectedRegisterId === r.id ? ' is-primary' : ''}`}
              onClick={() => setSelectedRegisterId(r.id)}
            >
              {r.data?.name || r.name}
            </button>
          ))}
      </div>

      {posView === 'sales' ? (
        recentSales.length === 0 ? (
          <div className="m-empty">
            <Receipt size={20} />
            <p className="m-empty-title">No receipts yet</p>
            <span>Confirmed counter sales on this register appear here.</span>
          </div>
        ) : (
          <div className="m-flat-list">
            {recentSales.map((s) => (
              <div key={s.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">
                    {s.customer_name || 'Walk-in'} · {s.invoice_number || String(s.id).slice(0, 8)}
                  </div>
                  <div className="m-row-sub">
                    {s.payment_intent || s.status} · {formatShortDate(s.created_at)}
                  </div>
                </div>
                <div className="m-row-end">
                  <span className="m-row-amount">
                    {formatMoney(s.total_minor || 0, s.currency || regCurrency)}
                  </span>
                  <StatusPill status={s.status || 'confirmed'} />
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <>
          <div className="m-search-box">
            <Search size={16} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product, SKU, or barcode…"
            />
          </div>

          {categories.length > 0 && (
            <div className="m-pill-row">
              <button
                type="button"
                className={`m-action-pill${!activeCategory ? ' is-primary' : ''}`}
                onClick={() => setActiveCategory('')}
              >
                All
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`m-action-pill${activeCategory === cat ? ' is-primary' : ''}`}
                  onClick={() => setActiveCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {filteredProducts.length === 0 ? (
            <div className="m-empty">
              <CreditCard size={22} />
              <p className="m-empty-title">No sellable products yet</p>
              <span>Add active products in Catalog matching {regCurrency} to ring sales.</span>
            </div>
          ) : (
            <div className="m-pos-grid">
              {filteredProducts.map((p) => {
                const inCart = cart.find((i) => i.product.id === p.id);
                const avail =
                  typeof p.available_milli === 'number'
                    ? `${Math.floor(p.available_milli / 1000)} in stock`
                    : p.sku || 'Standard';
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="m-pos-tile"
                    onClick={() => addItem(p)}
                  >
                    {inCart && <span className="m-pos-qty-badge">{inCart.qty}</span>}
                    <div
                      style={{
                        fontWeight: 600,
                        fontSize: 'var(--fs-title)',
                        lineHeight: 1.25,
                        paddingRight: 22,
                      }}
                    >
                      {p.name}
                    </div>
                    <div style={{ fontSize: 'var(--fs-sub)', color: 'var(--fg-muted)' }}>{avail}</div>
                    <div
                      className="tabular"
                      style={{
                        fontSize: 'var(--fs-title)',
                        fontWeight: 650,
                        color: 'var(--fg)',
                        marginTop: 2,
                      }}
                    >
                      {formatMoney(p.sale_price_minor ?? p.price_minor ?? 0, p.currency || regCurrency)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {cartCount > 0 && (
            <button
              type="button"
              className="m-pos-cart-bar"
              onClick={() => {
                setTendered(String(cartTotalMinor / (['UGX', 'RWF'].includes(regCurrency) ? 1 : 100)));
                setCashPart(String(Math.round(cartTotalMinor / 2) / (['UGX', 'RWF'].includes(regCurrency) ? 1 : 100)));
                setCheckoutOpen(true);
              }}
            >
              <span>
                {cartCount} item{cartCount === 1 ? '' : 's'} · Checkout
              </span>
              <span className="mono">{formatMoney(cartTotalMinor, regCurrency)}</span>
            </button>
          )}
        </>
      )}

      {/* Checkout Bottom Sheet */}
      <BottomSheet
        open={checkoutOpen}
        title="Counter Checkout"
        onClose={() => setCheckoutOpen(false)}
      >
        <div className="m-flat-list">
          {cart.map((item) => (
            <div key={item.product.id} className="m-flat-row">
              <div className="m-row-main">
                <div className="m-row-title">{item.product.name}</div>
                <div className="m-row-sub tabular">
                  {formatMoney(
                    item.product.sale_price_minor ?? item.product.price_minor ?? 0,
                    regCurrency,
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="m-icon-btn"
                  style={{ width: 32, height: 32 }}
                  onClick={() => updateQty(item.product.id, -1)}
                >
                  {item.qty === 1 ? <Trash2 size={14} /> : <Minus size={14} />}
                </button>
                <span className="tabular" style={{ minWidth: 22, textAlign: 'center', fontWeight: 700 }}>
                  {item.qty}
                </span>
                <button
                  type="button"
                  className="m-icon-btn"
                  style={{ width: 32, height: 32 }}
                  onClick={() => updateQty(item.product.id, 1)}
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <label className="m-field">
          <span className="m-field-label">Discount ({regCurrency}, optional)</span>
          <input
            className="m-input mono"
            type="number"
            step="0.01"
            min="0"
            value={discountInput}
            onChange={(e) => setDiscountInput(e.target.value)}
            placeholder="0.00"
          />
        </label>

        <div className="m-pill-row">
          <button
            type="button"
            className={`m-action-pill${paymentMethod === 'cash' ? ' is-primary' : ''}`}
            onClick={() => setPaymentMethod('cash')}
          >
            Cash
          </button>
          <button
            type="button"
            className={`m-action-pill${paymentMethod === 'electronic' ? ' is-primary' : ''}`}
            disabled={Boolean(selectedRegister && !allowElectronic)}
            onClick={() => setPaymentMethod('electronic')}
          >
            Electronic
          </button>
          {selectedRegister && allowElectronic && (
            <button
              type="button"
              className={`m-action-pill${paymentMethod === 'split' ? ' is-primary' : ''}`}
              onClick={() => setPaymentMethod('split')}
            >
              Split
            </button>
          )}
        </div>

        {paymentMethod === 'split' && (
          <label className="m-field">
            <span className="m-field-label">Cash portion ({regCurrency})</span>
            <input
              className="m-input mono"
              type="number"
              step="0.01"
              value={cashPart}
              onChange={(e) => setCashPart(e.target.value)}
            />
            <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
              Remaining electronic:{' '}
              {formatMoney(
                Math.max(0, cartTotalMinor - parseMoneyInput(cashPart || '0', regCurrency)),
                regCurrency,
              )}
            </span>
          </label>
        )}

        {(paymentMethod === 'cash' || paymentMethod === 'split') && (
          <label className="m-field">
            <span className="m-field-label">Cash tendered ({regCurrency})</span>
            <input
              className="m-input mono"
              type="number"
              step="0.01"
              value={tendered}
              onChange={(e) => setTendered(e.target.value)}
            />
            {parseMoneyInput(tendered, regCurrency) >=
              (paymentMethod === 'split'
                ? parseMoneyInput(cashPart || '0', regCurrency)
                : cartTotalMinor) && (
              <span style={{ fontSize: 12.5, color: 'var(--accent-fg)', fontWeight: 600 }}>
                Change due:{' '}
                {formatMoney(
                  parseMoneyInput(tendered, regCurrency) -
                    (paymentMethod === 'split'
                      ? parseMoneyInput(cashPart || '0', regCurrency)
                      : cartTotalMinor),
                  regCurrency,
                )}
              </span>
            )}
          </label>
        )}

        <button
          type="button"
          className="m-btn m-btn-primary m-btn-block"
          disabled={busy || cart.length === 0 || Boolean(selectedRegister && !activeSession)}
          onClick={completeSale}
        >
          {busy
            ? 'Confirming sale…'
            : selectedRegister && !activeSession
              ? 'Open shift first to confirm'
              : `Confirm Sale · ${formatMoney(cartTotalMinor, regCurrency)}`}
        </button>
      </BottomSheet>

      {/* Open / Close Shift Bottom Sheet */}
      <BottomSheet
        open={shiftModal !== null}
        title={shiftModal === 'open' ? 'Open Register Shift' : 'Close Shift & Count Drawer'}
        onClose={() => setShiftModal(null)}
      >
        {shiftModal === 'open' ? (
          <form onSubmit={submitOpenShift} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="m-field">
              <span className="m-field-label">Opening cash float ({regCurrency})</span>
              <input
                className="m-input mono"
                type="number"
                step="0.01"
                min="0"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                required
              />
            </label>
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              {busy ? 'Opening…' : 'Confirm Float & Open Shift'}
            </button>
          </form>
        ) : (
          <form onSubmit={submitCloseShift} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="m-kv-list">
              <div className="m-kv-row">
                <span className="m-kv-label">Expected cash in drawer</span>
                <span className="m-kv-value mono">{formatMoney(expectedCashMinor, regCurrency)}</span>
              </div>
              <div className="m-kv-row">
                <span className="m-kv-label">Variance</span>
                <span
                  className="m-kv-value mono"
                  style={{
                    color:
                      variancePreviewMinor === 0
                        ? 'var(--accent-fg)'
                        : 'var(--warning)',
                  }}
                >
                  {variancePreviewMinor >= 0 ? '+' : ''}
                  {formatMoney(variancePreviewMinor, regCurrency)}
                </span>
              </div>
            </div>
            <label className="m-field">
              <span className="m-field-label">Counted physical cash ({regCurrency})</span>
              <input
                className="m-input mono"
                type="number"
                step="0.01"
                min="0"
                value={closingCash}
                onChange={(e) => setClosingCash(e.target.value)}
                required
              />
            </label>
            {variancePreviewMinor !== 0 && (
              <label className="m-field">
                <span className="m-field-label">Variance explanation</span>
                <input
                  className="m-input"
                  value={varianceReason}
                  onChange={(e) => setVarianceReason(e.target.value)}
                  placeholder="Reason for drawer overage or shortage"
                  required
                />
              </label>
            )}
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              {busy ? 'Closing…' : 'Close Shift'}
            </button>
          </form>
        )}
      </BottomSheet>

      {/* Receipt Bottom Sheet */}
      <BottomSheet
        open={Boolean(receipt)}
        title="Sale Receipt"
        onClose={() => setReceipt(null)}
      >
        {receipt && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'center' }}>
            <CheckCircle2 size={38} color="var(--accent-fg)" style={{ margin: '0 auto' }} />
            <div className="mono" style={{ fontSize: 24, fontWeight: 700 }}>
              {formatMoney(receipt.total_minor, receipt.currency)}
            </div>
            <div style={{ fontSize: 13, color: 'var(--fg-secondary)' }}>
              Ref {receipt.id} · {receipt.method}
              {receipt.change_minor > 0
                ? ` · Change ${formatMoney(receipt.change_minor, receipt.currency)}`
                : ''}
            </div>
            {receipt.checkout_url && (
              <a
                href={receipt.checkout_url}
                target="_blank"
                rel="noopener noreferrer"
                className="m-btn m-btn-secondary m-btn-block"
              >
                <ExternalLink size={14} /> Open Sandbox Checkout
              </a>
            )}
            <button
              type="button"
              className="m-btn m-btn-primary m-btn-block"
              onClick={() => setReceipt(null)}
            >
              Start Next Sale
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
