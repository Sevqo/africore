import { useEffect, useMemo, useState, type FormEvent } from 'react';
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

export type OrdersSegment = 'orders' | 'invoices' | 'quotations' | 'payments' | 'pos';

export function OrdersTab({
  api,
  scope,
  currency,
  initialSegment = 'orders',
  autoOpenCreate,
  onClearAutoCreate,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  initialSegment?: OrdersSegment;
  autoOpenCreate?: 'order' | 'invoice' | null;
  onClearAutoCreate?: () => void;
}) {
  const [segment, setSegment] = useState<OrdersSegment>(initialSegment);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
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
    setSegment(initialSegment);
  }, [initialSegment]);

  useEffect(() => {
    if (autoOpenCreate) {
      setSegment(autoOpenCreate === 'invoice' ? 'invoices' : 'orders');
      setCreateOpen(autoOpenCreate);
      onClearAutoCreate?.();
    }
  }, [autoOpenCreate, onClearAutoCreate]);

  useEffect(() => {
    if (segment === 'pos') return;
    let alive = true;
    setLoading(true);
    setError('');

    const path =
      segment === 'orders'
        ? `/records/orders?limit=60${query ? '&q=' + encodeURIComponent(query) : ''}`
        : segment === 'invoices'
          ? `/records/invoices?limit=60${query ? '&q=' + encodeURIComponent(query) : ''}`
          : segment === 'quotations'
            ? `/sales/quotations?limit=60`
            : `/payments?limit=60`;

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
  }, [scope, segment, query, revision]);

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
        await api('/sales/quotations', 'POST', {
          customer_id: String(fd.customer_id),
          currency: cur,
          valid_until: String(fd.due_date || plusDaysISO(14)),
          items: [
            {
              description: String(fd.description || 'Line item').trim(),
              quantity: qty,
              unit_price_minor: unitPriceMinor,
            },
          ],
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
      <div className="m-pill-row" role="tablist" aria-label="Sales & orders views">
        {(
          [
            ['orders', 'Orders'],
            ['invoices', 'Invoices'],
            ['quotations', 'Quotes'],
            ['payments', 'Payments'],
            ['pos', 'POS'],
          ] as [OrdersSegment, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={segment === id}
            className={`m-action-pill${segment === id ? ' is-primary' : ''}`}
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
            {segment !== 'payments' && (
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
            )}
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
 * Touch-First Mobile POS Counter — built for fast counter sales on phones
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
  const [registers, setRegisters] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [selectedRegister, setSelectedRegister] = useState<any>(null);
  const [activeSession, setActiveSession] = useState<any>(null);
  const [cart, setCart] = useState<{ product: any; qty: number }[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'electronic'>('cash');
  const [tendered, setTendered] = useState('');
  const [receipt, setReceipt] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    Promise.allSettled([api('/pos'), api('/products?limit=80')]).then(([posRes, prodRes]) => {
      if (!alive) return;
      if (posRes.status === 'fulfilled') {
        const regs = posRes.value?.registers || posRes.value?.data || [];
        setRegisters(regs);
        if (regs[0]) {
          setSelectedRegister(regs[0]);
          setActiveSession(regs[0].open_session || posRes.value?.open_session || null);
        }
      }
      if (prodRes.status === 'fulfilled') {
        setProducts(prodRes.value?.data || []);
      } else if (posRes.status === 'rejected') {
        setError(posRes.reason?.message || 'POS service is not activated in this workspace yet.');
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [scope]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.sku || '').toLowerCase().includes(q),
    );
  }, [products, search]);

  const cartTotalMinor = cart.reduce(
    (sum, item) => sum + Number(item.product.sale_price_minor || item.product.price_minor || 0) * item.qty,
    0,
  );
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

  async function openShift() {
    if (!selectedRegister) return;
    setBusy(true);
    setError('');
    try {
      const res = await api(`/pos/registers/${selectedRegister.id}/sessions`, 'POST', {
        opening_cash_minor: 0,
      });
      setActiveSession(res?.session || res);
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
        const sale = await api(`/pos/registers/${selectedRegister.id}/sales`, 'POST', {
          session_id: activeSession.id,
          items: cart.map((i) => ({
            product_id: i.product.id,
            quantity_milli: i.qty * 1000,
          })),
          payment_method: paymentMethod,
          cash_received_minor:
            paymentMethod === 'cash'
              ? parseMoneyInput(tendered, currency) || cartTotalMinor
              : undefined,
        });
        setReceipt({
          id: sale?.id || sale?.sale?.id || 'POS-' + Date.now().toString().slice(-5),
          total_minor: cartTotalMinor,
          currency,
          method: paymentMethod,
          items: cart,
        });
      } else {
        // Fallback: record direct POS order via canonical orders endpoint
        const customersRes = await api('/records/customers?limit=5').catch(() => ({ data: [] }));
        const walkIn = customersRes?.data?.[0];
        if (!walkIn) {
          throw new Error('Create a walk-in customer or configure a POS register first.');
        }
        const created = await api('/records/orders', 'POST', {
          customer_id: walkIn.id,
          currency,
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
          currency,
          method: paymentMethod,
          items: cart,
        });
      }
      setCart([]);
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {error && <div className="m-alert is-error">{error}</div>}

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
        <div>
          <div style={{ fontWeight: 650, fontSize: 14.5 }}>
            {selectedRegister?.data?.name || selectedRegister?.name || 'Quick Counter'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
            {activeSession ? 'Shift open · Ready for sales' : registers.length ? 'Shift closed' : 'Connected to Orders'}
          </div>
        </div>
        {selectedRegister && !activeSession ? (
          <button type="button" className="m-btn m-btn-accent m-btn-sm" disabled={busy} onClick={openShift}>
            Open Shift
          </button>
        ) : (
          <StatusPill status={activeSession ? 'open' : 'active'} label={activeSession ? 'Shift open' : 'Ready'} />
        )}
      </div>

      <div className="m-search-box">
        <Search size={16} />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tap product or search SKU…"
        />
      </div>

      {filteredProducts.length === 0 ? (
        <div className="m-empty">
          <CreditCard size={22} />
          <p className="m-empty-title">No sellable products yet</p>
          <span>Add products in the Catalog tab to ring up counter sales here.</span>
        </div>
      ) : (
        <div className="m-pos-grid">
          {filteredProducts.map((p) => {
            const inCart = cart.find((i) => i.product.id === p.id);
            return (
              <button
                key={p.id}
                type="button"
                className="m-pos-tile"
                onClick={() => addItem(p)}
              >
                {inCart && <span className="m-pos-qty-badge">{inCart.qty}</span>}
                <div style={{ fontWeight: 600, fontSize: 'var(--fs-title)', lineHeight: 1.25, paddingRight: 22 }}>
                  {p.name}
                </div>
                <div style={{ fontSize: 'var(--fs-sub)', color: 'var(--fg-muted)' }}>{p.sku || 'Standard'}</div>
                <div className="tabular" style={{ fontSize: 'var(--fs-title)', fontWeight: 650, color: 'var(--fg)', marginTop: 2 }}>
                  {formatMoney(p.sale_price_minor ?? p.price_minor ?? 0, p.currency || currency)}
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
            setTendered(String(cartTotalMinor / 100));
            setCheckoutOpen(true);
          }}
        >
          <span>
            {cartCount} item{cartCount === 1 ? '' : 's'} · Checkout
          </span>
          <span className="mono">{formatMoney(cartTotalMinor, currency)}</span>
        </button>
      )}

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
                  {formatMoney(item.product.sale_price_minor ?? item.product.price_minor ?? 0, currency)}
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

        <div className="m-pill-row">
          <button
            type="button"
            className={`m-action-pill${paymentMethod === 'cash' ? ' is-primary' : ''}`}
            onClick={() => setPaymentMethod('cash')}
          >
            Cash Sale
          </button>
          <button
            type="button"
            className={`m-action-pill${paymentMethod === 'electronic' ? ' is-primary' : ''}`}
            onClick={() => setPaymentMethod('electronic')}
          >
            Electronic
          </button>
        </div>

        {paymentMethod === 'cash' && (
          <label className="m-field">
            <span className="m-field-label">Cash tendered ({currency})</span>
            <input
              className="m-input mono"
              type="number"
              step="0.01"
              value={tendered}
              onChange={(e) => setTendered(e.target.value)}
            />
            {parseMoneyInput(tendered, currency) >= cartTotalMinor && (
              <span style={{ fontSize: 12.5, color: 'var(--accent-fg)', fontWeight: 600 }}>
                Change due: {formatMoney(parseMoneyInput(tendered, currency) - cartTotalMinor, currency)}
              </span>
            )}
          </label>
        )}

        <button
          type="button"
          className="m-btn m-btn-accent m-btn-block"
          disabled={busy || cart.length === 0}
          onClick={completeSale}
        >
          {busy ? 'Completing sale…' : `Complete Sale · ${formatMoney(cartTotalMinor, currency)}`}
        </button>
      </BottomSheet>

      <BottomSheet
        open={Boolean(receipt)}
        title="Sale Receipt"
        onClose={() => setReceipt(null)}
      >
        {receipt && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'center' }}>
            <CheckCircle2 size={40} color="var(--accent-fg)" style={{ margin: '0 auto' }} />
            <div className="mono" style={{ fontSize: 26, fontWeight: 700 }}>
              {formatMoney(receipt.total_minor, receipt.currency)}
            </div>
            <div style={{ fontSize: 13, color: 'var(--fg-secondary)' }}>
              Ref {receipt.id} · Paid via {receipt.method}
            </div>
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
