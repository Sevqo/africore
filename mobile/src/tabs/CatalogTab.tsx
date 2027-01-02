import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Box,
  Briefcase,
  CheckCircle2,
  Mail,
  Package,
  Phone,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import {
  formatMoney,
  formatShortDate,
  parseMoneyInput,
  SUPPORTED_CURRENCIES,
} from '../lib/format';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';

export type CatalogSegment = 'products' | 'inventory' | 'customers' | 'crm';

export function CatalogTab({
  api,
  scope,
  currency,
  initialSegment = 'products',
  autoOpenCustomer,
  onClearAutoCustomer,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  initialSegment?: CatalogSegment;
  autoOpenCustomer?: boolean;
  onClearAutoCustomer?: () => void;
}) {
  const [segment, setSegment] = useState<CatalogSegment>(initialSegment);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [allProducts, setAllProducts] = useState<any[]>([]);
  const [allCustomers, setAllCustomers] = useState<any[]>([]);
  const [inventorySummary, setInventorySummary] = useState<any>(null);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<any>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [crmKind, setCrmKind] = useState<'opportunity' | 'lead' | 'follow_up'>('opportunity');

  useEffect(() => {
    setSegment(initialSegment);
  }, [initialSegment]);

  useEffect(() => {
    if (autoOpenCustomer) {
      setSegment('customers');
      setCreateOpen(true);
      onClearAutoCustomer?.();
    }
  }, [autoOpenCustomer, onClearAutoCustomer]);

  const [debouncedQuery, setDebouncedQuery] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const q = debouncedQuery.trim();

    const load = async () => {
      try {
        if (segment === 'products') {
          const res = await api(`/products?limit=80${q ? '&q=' + encodeURIComponent(q) : ''}`);
          if (alive) setItems(res?.data || []);
        } else if (segment === 'inventory') {
          const [inv, wh, prods] = await Promise.allSettled([
            api('/inventory'),
            api('/inventory/warehouses'),
            api('/products?limit=100'),
          ]);
          if (!alive) return;
          if (inv.status === 'fulfilled') {
            setInventorySummary(inv.value);
            setItems(inv.value?.products || inv.value?.stock || inv.value?.low_stock || []);
          } else {
            setError(inv.reason?.message || 'Inventory service is not active yet.');
            setItems([]);
          }
          if (wh.status === 'fulfilled') setWarehouses(wh.value?.data || wh.value?.warehouses || []);
          if (prods.status === 'fulfilled') setAllProducts(prods.value?.data || []);
        } else if (segment === 'customers') {
          const res = await api(
            `/records/customers?limit=80${q ? '&q=' + encodeURIComponent(q) : ''}`,
          );
          if (alive) {
            setItems(res?.data || []);
            setAllCustomers(res?.data || []);
          }
        } else {
          const [crmRes, custRes] = await Promise.allSettled([
            api(`/crm/entries?limit=80&sort=recent`),
            api('/records/customers?limit=100'),
          ]);
          if (!alive) return;
          if (crmRes.status === 'fulfilled') {
            setItems(crmRes.value?.data || crmRes.value?.entries || []);
          } else {
            setError(crmRes.reason?.message || 'Unable to load CRM pipeline.');
            setItems([]);
          }
          if (custRes.status === 'fulfilled') {
            setAllCustomers(custRes.value?.data || []);
          }
        }
      } catch (err) {
        if (alive) {
          setError((err as Error).message);
          setItems([]);
        }
      } finally {
        if (alive) setLoading(false);
      }
    };

    void load();
    return () => {
      alive = false;
    };
  }, [scope, segment, debouncedQuery, revision]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || segment === 'products' || segment === 'customers') return items;
    return items.filter((it) => JSON.stringify(it).toLowerCase().includes(q));
  }, [items, query, segment]);

  async function submitCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (segment === 'products') {
        const cur = String(fd.currency || currency);
        const rawName = String(fd.name || '').trim();
        const rawSku = String(fd.sku || '').trim();
        const autoSku =
          rawSku ||
          `${rawName.replace(/[^A-Za-z0-9]+/g, '').slice(0, 6).toUpperCase() || 'SKU'}-${Math.floor(100 + Math.random() * 900)}`;
        await api('/products', 'POST', {
          name: rawName,
          sku: autoSku,
          currency: cur,
          sale_price_minor: parseMoneyInput(String(fd.sale_price || '0'), cur),
          purchase_cost_minor: parseMoneyInput(String(fd.cost_price || '0'), cur),
          track_inventory: fd.tracked === 'on',
          unit: String(fd.unit || 'unit').trim(),
        });
        setNotice('Product added to catalog.');
      } else if (segment === 'customers') {
        await api('/records/customers', 'POST', {
          name: String(fd.name || '').trim(),
          email: String(fd.email || '').trim(),
          phone: String(fd.phone || '').trim(),
          status: 'active',
        });
        setNotice('Customer saved.');
      } else if (segment === 'crm') {
        const cur = String(fd.currency || currency);
        const kind = String(fd.kind || 'opportunity');
        const customerId = String(fd.customer_id || '').trim() || null;
        const contactName = String(fd.contact_name || '').trim();
        const company = String(fd.company || '').trim();
        await api('/crm/entries', 'POST', {
          kind,
          customer_id: customerId,
          contact_name: contactName,
          company,
          title: String(fd.title || '').trim(),
          stage: String(fd.stage || 'qualified'),
          currency: cur,
          amount_minor: parseMoneyInput(String(fd.expected_value || '0'), cur),
          notes: String(fd.notes || '').trim(),
        });
        setNotice('CRM entry created.');
      } else if (segment === 'inventory') {
        const movementType = String(fd.movement_type || 'stock_in');
        const rawQty = Math.abs(Number(fd.quantity || 1));
        const signedQtyMilli =
          movementType === 'stock_out'
            ? -Math.max(1, Math.round(rawQty * 1000))
            : Math.max(1, Math.round(rawQty * 1000));
        const kind =
          movementType === 'stock_in'
            ? 'receipt'
            : movementType === 'return'
              ? 'return'
              : 'adjustment';
        const rawReason = String(fd.reason || '').trim();
        const reason = rawReason.length >= 8 ? rawReason : `${rawReason || 'Mobile'} stock movement`;
        await api('/inventory/movements', 'POST', {
          product_id: String(fd.product_id),
          warehouse_id: String(fd.warehouse_id || warehouses[0]?.id || ''),
          kind,
          quantity_milli: signedQtyMilli,
          reason,
        });
        setNotice('Stock movement recorded.');
      }
      setCreateOpen(false);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function advanceCrmStage(entry: any, nextStage: string) {
    setBusy(true);
    setError('');
    try {
      const payload = {
        expected_version: Number(entry.version || 1),
        entry: {
          kind: entry.kind || 'opportunity',
          customer_id: entry.customer_id || null,
          title: entry.title || 'Deal',
          notes: entry.notes || '',
          contact_name: entry.contact_name || '',
          company: entry.company || '',
          email: entry.email || '',
          phone: entry.phone || '',
          website: entry.website || '',
          country: entry.country || '',
          source: entry.source || 'manual',
          source_ref: entry.source_ref || '',
          business_need: entry.business_need || '',
          qualification_notes: entry.qualification_notes || '',
          stage: nextStage,
          status: entry.status || 'open',
          assigned_to: entry.assigned_to || null,
          due_at: entry.due_at || null,
          amount_minor: Number(entry.amount_minor ?? entry.expected_value_minor ?? 0),
          currency: entry.currency || currency,
          quotation_id: entry.quotation_id || null,
          order_id: entry.order_id || null,
          team_id: entry.team_id || null,
          probability_bps: entry.probability_bps ?? null,
          expected_close_on: entry.expected_close_on || null,
          tags: Array.isArray(entry.tags) ? entry.tags : [],
          outcome_reason: entry.outcome_reason || '',
          activity_type: entry.activity_type || 'note',
          position: Number(entry.position || 0),
          parent_entry_id: entry.parent_entry_id || null,
          priority: Number(entry.priority || 0),
        },
      };
      const updated = await api(`/crm/entries/${entry.id}`, 'PATCH', payload);
      setSelected(updated);
      setNotice(`Moved to ${nextStage}.`);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createQuotationFromDeal(entry: any) {
    setBusy(true);
    setError('');
    try {
      const res = await api(`/crm/entries/${entry.id}/quotation`, 'POST', {
        expected_version: entry.version,
      });
      const qRef = res?.quotation?.reference || res?.quotation?.id?.slice(0, 8) || 'Quotation';
      setNotice(`Created Sales Quotation ${qRef} and linked to deal.`);
      if (res?.entry) setSelected(res.entry);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="m-module-bar" role="tablist" aria-label="Catalog & customers">
        {(
          [
            ['products', 'Products'],
            ['inventory', 'Inventory'],
            ['customers', 'Customers'],
            ['crm', 'CRM'],
          ] as [CatalogSegment, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={segment === id}
            className={`m-module-tab${segment === id ? ' is-active' : ''}`}
            onClick={() => {
              setSegment(id);
              setError('');
              setNotice('');
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <div className="m-alert is-success" role="status">
          <CheckCircle2 size={16} />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="m-alert is-error" role="alert">
          {error}
        </div>
      )}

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
          onClick={() => setCreateOpen(true)}
        >
          <Plus size={17} /> {segment === 'inventory' ? 'Move' : 'Add'}
        </button>
      </div>

      {segment === 'inventory' && inventorySummary && (
        <div
          style={{
            display: 'flex',
            gap: 16,
            padding: '4px 0 10px',
            borderBottom: '0.5px solid var(--hairline)',
            fontSize: 13,
            color: 'var(--fg-secondary)',
          }}
        >
          <span>
            Warehouses:{' '}
            <strong className="tabular" style={{ color: 'var(--fg)' }}>
              {warehouses.length || inventorySummary.warehouses?.length || 0}
            </strong>
          </span>
          <span>
            Low stock:{' '}
            <strong className="tabular" style={{ color: 'var(--warning)' }}>
              {inventorySummary.low_stock?.length ?? inventorySummary.summary?.low_stock_count ?? 0}
            </strong>
          </span>
        </div>
      )}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="m-empty">
          {segment === 'customers' ? (
            <Users size={22} />
          ) : segment === 'crm' ? (
            <Briefcase size={22} />
          ) : (
            <Package size={22} />
          )}
          <p className="m-empty-title">No {segment} yet</p>
          <span>Tap Add above to create your first record.</span>
        </div>
      ) : (
        <div className="m-flat-list">
          {filtered.map((item) => (
            <button
              key={item.id || item.product_id}
              type="button"
              className="m-flat-row"
              onClick={() => setSelected(item)}
            >
              <div className="m-row-main">
                <div className="m-row-title">
                  {item.name || item.title || item.product_name || 'Untitled'}
                </div>
                <div className="m-row-sub">
                  {segment === 'products'
                    ? `${item.sku || 'No SKU'} · ${(item.track_inventory ?? item.tracked) ? 'Tracked stock' : 'Service / untracked'}`
                    : segment === 'inventory'
                      ? `${item.warehouse_name || 'Main warehouse'} · On hand: ${
                          typeof item.on_hand_milli === 'number'
                            ? item.on_hand_milli / 1000
                            : item.available ?? item.quantity ?? 0
                        }`
                      : segment === 'customers'
                        ? item.email || item.phone || 'Customer profile'
                        : `${item.kind || 'opportunity'} · ${item.customer_name || item.company || item.contact_name || formatShortDate(item.created_at)}`}
                </div>
              </div>
              <div className="m-row-end">
                {segment === 'products' && (
                  <span className="m-row-amount">
                    {formatMoney(item.sale_price_minor ?? item.price_minor ?? 0, item.currency || currency)}
                  </span>
                )}
                {segment === 'crm' && typeof (item.amount_minor ?? item.expected_value_minor) === 'number' && (
                  <span className="m-row-amount">
                    {formatMoney(item.amount_minor ?? item.expected_value_minor, item.currency || currency)}
                  </span>
                )}
                <StatusPill status={item.stage || item.status || ((item.track_inventory ?? item.tracked) ? 'active' : 'open')} />
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Detail Bottom Sheet */}
      <BottomSheet
        open={Boolean(selected)}
        title={selected?.name || selected?.title || 'Details'}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <>
            <div className="m-kv-list">
              {selected.sku && (
                <div className="m-kv-row">
                  <span className="m-kv-label">SKU</span>
                  <span className="m-kv-value mono">{selected.sku}</span>
                </div>
              )}
              {typeof selected.sale_price_minor === 'number' && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Sale price</span>
                  <span className="m-kv-value">
                    {formatMoney(selected.sale_price_minor, selected.currency || currency)}
                  </span>
                </div>
              )}
              {typeof selected.purchase_cost_minor === 'number' && selected.purchase_cost_minor > 0 && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Purchase cost</span>
                  <span className="m-kv-value">
                    {formatMoney(selected.purchase_cost_minor, selected.currency || currency)}
                  </span>
                </div>
              )}
              {selected.email && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Email</span>
                  <span className="m-kv-value">{selected.email}</span>
                </div>
              )}
              {selected.phone && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Phone</span>
                  <span className="m-kv-value">{selected.phone}</span>
                </div>
              )}
              {selected.stage && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Pipeline stage</span>
                  <span className="m-kv-value">{selected.stage}</span>
                </div>
              )}
              {typeof (selected.amount_minor ?? selected.expected_value_minor) === 'number' && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Expected value</span>
                  <span className="m-kv-value">
                    {formatMoney(
                      selected.amount_minor ?? selected.expected_value_minor,
                      selected.currency || currency,
                    )}
                  </span>
                </div>
              )}
            </div>

            {segment === 'customers' && (selected.phone || selected.email) && (
              <div style={{ display: 'flex', gap: 8 }}>
                {selected.phone && (
                  <a href={`tel:${selected.phone}`} className="m-btn m-btn-secondary" style={{ flex: 1 }}>
                    <Phone size={15} /> Call
                  </a>
                )}
                {selected.email && (
                  <a href={`mailto:${selected.email}`} className="m-btn m-btn-secondary" style={{ flex: 1 }}>
                    <Mail size={15} /> Email
                  </a>
                )}
              </div>
            )}

            {segment === 'crm' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <button
                  type="button"
                  className="m-btn m-btn-primary m-btn-block"
                  disabled={busy}
                  onClick={() => void createQuotationFromDeal(selected)}
                >
                  {busy ? 'Creating quotation…' : 'Create Sales Quotation'}
                </button>
                <span className="m-field-label">Move stage</span>
                <div className="m-pill-row">
                  {['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={busy}
                      className={`m-action-pill${selected.stage === st ? ' is-primary' : ''}`}
                      onClick={() => advanceCrmStage(selected, st)}
                    >
                      {st[0].toUpperCase() + st.slice(1)} <ArrowRight size={12} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </BottomSheet>

      {/* Create Bottom Sheet */}
      <BottomSheet
        open={createOpen}
        title={
          segment === 'products'
            ? 'New Product'
            : segment === 'customers'
              ? 'New Customer'
              : segment === 'crm'
                ? 'New CRM Deal / Lead'
                : 'Record Stock Movement'
        }
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={submitCreate} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          {segment === 'products' && (
            <>
              <label className="m-field">
                <span className="m-field-label">Product name</span>
                <input className="m-input" name="name" placeholder="e.g. Organic Arabica 1kg" required />
              </label>
              <div className="m-form-row">
                <label className="m-field">
                  <span className="m-field-label">SKU (auto if blank)</span>
                  <input className="m-input mono" name="sku" placeholder="ARB-001" />
                </label>
                <label className="m-field">
                  <span className="m-field-label">Unit</span>
                  <select className="m-select" name="unit" defaultValue="unit">
                    <option value="unit">Unit</option>
                    <option value="box">Box</option>
                    <option value="kg">Kilogram (kg)</option>
                    <option value="litre">Litre</option>
                    <option value="metre">Metre</option>
                    <option value="hour">Hour</option>
                  </select>
                </label>
              </div>
              <div className="m-form-row">
                <label className="m-field">
                  <span className="m-field-label">Sale price</span>
                  <input className="m-input mono" name="sale_price" type="number" step="0.01" required />
                </label>
                <label className="m-field">
                  <span className="m-field-label">Purchase cost</span>
                  <input className="m-input mono" name="cost_price" type="number" step="0.01" defaultValue="0" />
                </label>
              </div>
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
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, minHeight: 36 }}>
                <input type="checkbox" name="tracked" defaultChecked style={{ width: 20, height: 20 }} />
                Track stock quantities in Inventory
              </label>
            </>
          )}

          {segment === 'customers' && (
            <>
              <label className="m-field">
                <span className="m-field-label">Customer / business name</span>
                <input className="m-input" name="name" placeholder="e.g. Westlands Grocers Ltd" required />
              </label>
              <label className="m-field">
                <span className="m-field-label">Email</span>
                <input className="m-input" name="email" type="email" placeholder="orders@customer.co.ke" />
              </label>
              <label className="m-field">
                <span className="m-field-label">Phone</span>
                <input className="m-input mono" name="phone" type="tel" placeholder="+254 712 345 678" />
              </label>
            </>
          )}

          {segment === 'crm' && (
            <>
              <label className="m-field">
                <span className="m-field-label">Deal / lead title</span>
                <input className="m-input" name="title" placeholder="e.g. Q1 Wholesale Supply Contract" required />
              </label>
              <div className="m-form-row">
                <label className="m-field">
                  <span className="m-field-label">Type</span>
                  <select
                    className="m-select"
                    name="kind"
                    value={crmKind}
                    onChange={(e) => setCrmKind(e.target.value as 'opportunity' | 'lead' | 'follow_up')}
                  >
                    <option value="opportunity">Opportunity</option>
                    <option value="lead">Lead</option>
                    <option value="follow_up">Follow-up</option>
                  </select>
                </label>
                <label className="m-field">
                  <span className="m-field-label">Stage</span>
                  <select className="m-select" name="stage" defaultValue="qualified">
                    <option value="new">New</option>
                    <option value="qualified">Qualified</option>
                    <option value="proposal">Proposal</option>
                    <option value="negotiation">Negotiation</option>
                  </select>
                </label>
              </div>
              <label className="m-field">
                <span className="m-field-label">
                  Linked customer {crmKind === 'opportunity' ? '(required)' : '(optional)'}
                </span>
                <select
                  className="m-select"
                  name="customer_id"
                  required={crmKind === 'opportunity'}
                  defaultValue={allCustomers[0]?.id || ''}
                >
                  <option value="">{allCustomers.length ? '— Select customer —' : 'No customers yet (switch to Lead or add customer)'}</option>
                  {allCustomers.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.email ? `(${c.email})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              {crmKind === 'lead' && (
                <div className="m-form-row">
                  <label className="m-field">
                    <span className="m-field-label">Contact name</span>
                    <input className="m-input" name="contact_name" placeholder="e.g. Jane Wanjiku" />
                  </label>
                  <label className="m-field">
                    <span className="m-field-label">Company</span>
                    <input className="m-input" name="company" placeholder="e.g. Rift Valley Foods" />
                  </label>
                </div>
              )}
              <div className="m-form-row">
                <label className="m-field">
                  <span className="m-field-label">Expected value</span>
                  <input className="m-input mono" name="expected_value" type="number" step="0.01" defaultValue="0" />
                </label>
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
              </div>
              <label className="m-field">
                <span className="m-field-label">Notes</span>
                <textarea className="m-textarea" name="notes" placeholder="Next steps…" />
              </label>
            </>
          )}

          {segment === 'inventory' && (
            <>
              <label className="m-field">
                <span className="m-field-label">Product</span>
                <select
                  className="m-select"
                  name="product_id"
                  required
                  defaultValue={allProducts[0]?.id || items[0]?.product_id || items[0]?.id || ''}
                >
                  {allProducts.length === 0 && items.length === 0 && (
                    <option value="">Add a product first</option>
                  )}
                  {(allProducts.length > 0 ? allProducts : items).map((p: any) => (
                    <option key={p.id || p.product_id} value={p.id || p.product_id}>
                      {p.name || p.product_name} {p.sku ? `(${p.sku})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              {warehouses.length > 0 && (
                <label className="m-field">
                  <span className="m-field-label">Warehouse</span>
                  <select className="m-select" name="warehouse_id" defaultValue={warehouses[0]?.id || ''}>
                    {warehouses.map((w: any) => (
                      <option key={w.id} value={w.id}>
                        {w.name || w.data?.name || 'Main Warehouse'}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="m-form-row">
                <label className="m-field">
                  <span className="m-field-label">Movement</span>
                  <select className="m-select" name="movement_type" defaultValue="stock_in">
                    <option value="stock_in">Stock In (Receipt)</option>
                    <option value="stock_out">Stock Out (Adjustment -)</option>
                    <option value="return">Customer / Supplier Return</option>
                    <option value="adjustment">Positive Count Adjustment</option>
                  </select>
                </label>
                <label className="m-field">
                  <span className="m-field-label">Quantity</span>
                  <input className="m-input mono" name="quantity" type="number" step="0.1" min="0.1" defaultValue="10" required />
                </label>
              </div>
              <label className="m-field">
                <span className="m-field-label">Reason (min 8 chars)</span>
                <input className="m-input" name="reason" defaultValue="Mobile stock count" minLength={8} required />
              </label>
            </>
          )}

          <button type="submit" className="m-btn m-btn-accent m-btn-block" disabled={busy}>
            <Box size={16} /> {busy ? 'Saving…' : 'Save'}
          </button>
        </form>
      </BottomSheet>
    </>
  );
}
