import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronRight,
  ExternalLink,
  Globe,
  Plus,
  Search,
  Shield,
  Store,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import { formatMoney, formatShortDate } from '../lib/format';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';

function unwrap(row: any): any {
  if (!row || typeof row !== 'object') return {};
  return row.data && typeof row.data === 'object' ? { ...row.data, ...row } : row;
}

function rowTitle(row: any, fallback: string): string {
  const d = unwrap(row);
  return (
    d.title ||
    d.name ||
    d.subject ||
    d.number ||
    d.reference ||
    d.code ||
    d.slug ||
    d.legal_name ||
    d.customer_name ||
    d.supplier_name ||
    d.event_type ||
    d.canonical_product?.name ||
    fallback
  );
}

function rowSubtitle(row: any): string {
  const d = unwrap(row);
  const parts: string[] = [];
  if (d.supplier_name && d.supplier_name !== rowTitle(row, '')) parts.push(d.supplier_name);
  if (d.customer_name && d.customer_name !== rowTitle(row, '')) parts.push(d.customer_name);
  if (d.channel) parts.push(String(d.channel));
  if (d.priority) parts.push(String(d.priority));
  if (d.category) parts.push(String(d.category));
  if (d.slug && d.slug !== rowTitle(row, '')) parts.push(`/${d.slug}`);
  if (d.description && parts.length === 0) parts.push(String(d.description));
  if (d.email && parts.length === 0) parts.push(String(d.email));
  const dateStr = d.due_date || d.scheduled_for || d.start_date || d.created_at;
  if (dateStr) parts.push(formatShortDate(dateStr));
  return parts.filter(Boolean).join(' · ') || 'Synced with workspace';
}

/* ============================================================================
 * 1. COMMERCE STOREFRONT MOBILE WORKSPACE
 * ============================================================================ */
export function CommerceMobileView({
  api,
  scope,
  currency,
  environment = 'sandbox',
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  environment?: 'sandbox' | 'production';
}) {
  const [stores, setStores] = useState<any[]>([]);
  const [selectedStore, setSelectedStore] = useState<any>(null);
  const [storeTab, setStoreTab] = useState<'listings' | 'orders'>('listings');
  const [listings, setListings] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api('/commerce/stores')
      .then((res) => {
        if (!alive) return;
        const list = res?.data || res?.stores || [];
        setStores(list);
        if (list[0]) setSelectedStore(list[0]);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError((err as Error).message);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [scope]);

  useEffect(() => {
    if (!selectedStore?.id) return;
    let alive = true;
    Promise.allSettled([
      api(`/commerce/stores/${selectedStore.id}/listings`),
      api(`/commerce/stores/${selectedStore.id}/orders`),
    ]).then(([lRes, oRes]) => {
      if (!alive) return;
      if (lRes.status === 'fulfilled') setListings(lRes.value?.data || []);
      if (oRes.status === 'fulfilled') setOrders(oRes.value?.data || []);
    });
    return () => {
      alive = false;
    };
  }, [api, selectedStore?.id]);

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="m-skeleton" />
        <div className="m-skeleton" />
      </div>
    );
  }

  if (error) return <div className="m-alert is-error">{error}</div>;

  if (stores.length === 0) {
    return (
      <div className="m-empty">
        <Store size={20} />
        <p className="m-empty-title">No online stores yet</p>
        <span>Create your storefront in AfriCore Commerce to sell online.</span>
      </div>
    );
  }

  const sd = selectedStore?.data || selectedStore || {};

  return (
    <>
      {stores.length > 1 && (
        <div className="m-pill-row">
          {stores.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`m-action-pill${selectedStore?.id === s.id ? ' is-primary' : ''}`}
              onClick={() => setSelectedStore(s)}
            >
              {s.data?.name || s.name}
            </button>
          ))}
        </div>
      )}

      <div className="m-kv-list">
        <div className="m-kv-row">
          <span className="m-kv-label">Storefront</span>
          <span className="m-kv-value">{sd.name || 'Store'}</span>
        </div>
        <div className="m-kv-row">
          <span className="m-kv-label">Status</span>
          <StatusPill status={selectedStore?.status || sd.status || 'draft'} />
        </div>
        {sd.slug && (
          <div className="m-kv-row">
            <span className="m-kv-label">Public URL</span>
            <a
              href={`/s/${environment}/${sd.slug}`}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--brand-blue)' }}
            >
              /{sd.slug} <ExternalLink size={12} />
            </a>
          </div>
        )}
      </div>

      <div className="m-pill-row">
        <button
          type="button"
          className={`m-action-pill${storeTab === 'listings' ? ' is-primary' : ''}`}
          onClick={() => setStoreTab('listings')}
        >
          Listings ({listings.length})
        </button>
        <button
          type="button"
          className={`m-action-pill${storeTab === 'orders' ? ' is-primary' : ''}`}
          onClick={() => setStoreTab('orders')}
        >
          Store Orders ({orders.length})
        </button>
      </div>

      {storeTab === 'listings' ? (
        <div className="m-flat-list">
          {listings.map((item) => (
            <div key={item.id} className="m-flat-row">
              <div className="m-row-main">
                <div className="m-row-title">
                  {item.data?.title || item.canonical_product?.name || 'Listing'}
                </div>
                <div className="m-row-sub">{item.canonical_product?.sku || item.status}</div>
              </div>
              <span className="m-row-amount">
                {formatMoney(
                  item.data?.price_minor ?? item.canonical_product?.sale_price_minor ?? 0,
                  sd.currency || currency,
                )}
              </span>
            </div>
          ))}
          {listings.length === 0 && <div className="m-empty">No published product listings yet.</div>}
        </div>
      ) : (
        <div className="m-flat-list">
          {orders.map((ord) => {
            const d = unwrap(ord);
            return (
              <div key={ord.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{d.number || d.buyer_name || 'Store order'}</div>
                  <div className="m-row-sub">{formatShortDate(ord.created_at)}</div>
                </div>
                <div className="m-row-end">
                  <span className="m-row-amount">
                    {formatMoney(d.total_minor ?? 0, d.currency || currency)}
                  </span>
                  <StatusPill status={ord.status || d.status} />
                </div>
              </div>
            );
          })}
          {orders.length === 0 && <div className="m-empty">No online store orders yet.</div>}
        </div>
      )}
    </>
  );
}

/* ============================================================================
 * 2. PROCUREMENT MOBILE WORKSPACE
 * ============================================================================ */
export function ProcurementMobileView({
  api,
  scope,
  currency,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
}) {
  const [type, setType] = useState<'order' | 'request' | 'bill' | 'supplier'>('order');
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api(`/procurement?type=${type}`)
      .then((res) => {
        if (!alive) return;
        setRows(res?.data || []);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError((err as Error).message);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [scope, type]);

  return (
    <>
      <div className="m-pill-row">
        {(
          [
            ['order', 'POs'],
            ['request', 'Requests'],
            ['bill', 'Bills'],
            ['supplier', 'Suppliers'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`m-action-pill${type === id ? ' is-primary' : ''}`}
            onClick={() => setType(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <div className="m-alert is-error">{error}</div>}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : rows.length === 0 ? (
        <div className="m-empty">No procurement {type}s recorded yet.</div>
      ) : (
        <div className="m-flat-list">
          {rows.map((r) => {
            const d = unwrap(r);
            return (
              <div key={r.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{rowTitle(r, `${type.toUpperCase()} ${String(r.id).slice(0, 6)}`)}</div>
                  <div className="m-row-sub">{rowSubtitle(r)}</div>
                </div>
                <div className="m-row-end">
                  {typeof (d.total_minor ?? d.amount_minor) === 'number' && (
                    <span className="m-row-amount">
                      {formatMoney(d.total_minor ?? d.amount_minor, d.currency || currency)}
                    </span>
                  )}
                  <StatusPill status={r.status || d.status} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

/* ============================================================================
 * 3. WEBSITE MOBILE WORKSPACE
 * ============================================================================ */
export function WebsiteMobileView({
  api,
  scope,
}: {
  api: OrgApi;
  scope: string;
}) {
  const [segment, setSegment] = useState<'pages' | 'forms'>('pages');
  const [pages, setPages] = useState<any[]>([]);
  const [forms, setForms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    Promise.allSettled([api('/website/pages'), api('/website/forms')]).then(([pRes, fRes]) => {
      if (!alive) return;
      if (pRes.status === 'fulfilled') setPages(pRes.value?.data || []);
      if (fRes.status === 'fulfilled') setForms(fRes.value?.data || []);
      if (pRes.status === 'rejected') setError(pRes.reason?.message || 'Unable to load Website.');
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [scope]);

  return (
    <>
      <div className="m-pill-row">
        <button
          type="button"
          className={`m-action-pill${segment === 'pages' ? ' is-primary' : ''}`}
          onClick={() => setSegment('pages')}
        >
          Pages ({pages.length})
        </button>
        <button
          type="button"
          className={`m-action-pill${segment === 'forms' ? ' is-primary' : ''}`}
          onClick={() => setSegment('forms')}
        >
          Form Leads ({forms.length})
        </button>
      </div>

      {error && <div className="m-alert is-error">{error}</div>}

      {loading ? (
        <div className="m-skeleton" />
      ) : segment === 'pages' ? (
        pages.length === 0 ? (
          <div className="m-empty">
            <Globe size={20} />
            <p className="m-empty-title">No website pages yet</p>
          </div>
        ) : (
          <div className="m-flat-list">
            {pages.map((p) => {
              const d = unwrap(p);
              return (
                <div key={p.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{d.title || d.name || 'Page'}</div>
                    <div className="m-row-sub">/{d.slug || ''}</div>
                  </div>
                  <StatusPill status={p.status || d.status} />
                </div>
              );
            })}
          </div>
        )
      ) : forms.length === 0 ? (
        <div className="m-empty">No website form submissions yet.</div>
      ) : (
        <div className="m-flat-list">
          {forms.map((f) => {
            const d = unwrap(f);
            return (
              <div key={f.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{d.name || d.email || 'Lead submission'}</div>
                  <div className="m-row-sub">{d.message || d.email || formatShortDate(f.created_at)}</div>
                </div>
                <StatusPill status={f.status || 'new'} />
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

/* ============================================================================
 * 4. BUSINESS PASSPORT / TRUST MOBILE WORKSPACE
 * ============================================================================ */
export function PassportMobileView({
  api,
  scope,
}: {
  api: OrgApi;
  scope: string;
}) {
  const [sub, setSub] = useState<'profile' | 'credentials' | 'evidence' | 'network'>('profile');
  const [passport, setPassport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [verifyResult, setVerifyResult] = useState<any>(null);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api('/trust/passport')
      .then((res) => {
        if (!alive) return;
        setPassport(res);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError((err as Error).message);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [scope, rev]);

  async function runSandboxSelfVerify() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await api('/trust/sandbox/self-verify', 'POST', {});
      setNotice(
        `Sandbox verified (${r.approved_reviews || 0} reviews, ${r.approved_issuers || 0} issuers).`,
      );
      setRev((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyCred(credentialId: string) {
    setBusy(true);
    setError('');
    try {
      const res = await api('/trust/verify', 'POST', {
        credential_id: credentialId,
        verify_anchor: true,
      });
      setVerifyResult(res);
      setNotice(`Credential check: ${res.overall || 'completed'}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="m-skeleton" />;

  const profile = passport?.passport || passport?.profile || {};
  const credentials: any[] = passport?.credentials || [];
  const evidence: any[] = passport?.evidence || [];
  const relationships: any[] = passport?.relationships || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && <div className="m-alert is-error">{error}</div>}
      {notice && <div className="m-alert is-success">{notice}</div>}

      <div className="m-chips" role="tablist">
        {(
          [
            ['profile', 'Passport'],
            ['credentials', `Credentials (${credentials.length})`],
            ['evidence', `Evidence (${evidence.length})`],
            ['network', `Network (${relationships.length})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={`m-chip${sub === k ? ' is-active' : ''}`}
            onClick={() => setSub(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {sub === 'profile' && (
        <>
          <div className="m-kv-list">
            <div className="m-kv-row">
              <span className="m-kv-label">Business name</span>
              <span className="m-kv-value">{profile.display_name || profile.legal_name || 'Not set'}</span>
            </div>
            <div className="m-kv-row">
              <span className="m-kv-label">Country</span>
              <span className="m-kv-value">{profile.country || 'KE'}</span>
            </div>
            <div className="m-kv-row">
              <span className="m-kv-label">Verification</span>
              <StatusPill status={profile.verification_status || 'not_submitted'} />
            </div>
            {profile.registration_number && (
              <div className="m-kv-row">
                <span className="m-kv-label">Registration</span>
                <span className="m-kv-value mono">{profile.registration_number}</span>
              </div>
            )}
          </div>
          <div className="m-btn-row">
            <button
              type="button"
              className="m-btn m-btn-secondary m-btn-sm"
              disabled={busy}
              onClick={runSandboxSelfVerify}
            >
              {busy ? 'Running…' : 'Sandbox Self-Verify & Batch'}
            </button>
          </div>
        </>
      )}

      {sub === 'credentials' && (
        <section className="m-section">
          {verifyResult && (
            <div className="m-alert is-success" style={{ marginBottom: 8 }}>
              Verification: {verifyResult.overall} · Signature: {verifyResult.signature}
            </div>
          )}
          {credentials.length === 0 ? (
            <div className="m-empty">
              <Shield size={20} />
              <p className="m-empty-title">No credentials issued yet</p>
            </div>
          ) : (
            <div className="m-flat-list">
              {credentials.map((cred) => (
                <div key={cred.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{cred.type || cred.credential_type || 'Credential'}</div>
                    <div className="m-row-sub">{formatShortDate(cred.issued_at || cred.created_at)}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <StatusPill status={cred.status || 'active'} />
                    <button
                      type="button"
                      className="m-btn m-btn-ghost m-btn-sm"
                      disabled={busy}
                      onClick={() => verifyCred(cred.id)}
                    >
                      Verify
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {sub === 'evidence' && (
        <section className="m-section">
          {evidence.length === 0 ? (
            <div className="m-empty">
              <Shield size={20} />
              <p className="m-empty-title">No evidence collected yet</p>
            </div>
          ) : (
            <div className="m-flat-list">
              {evidence.map((ev) => (
                <div key={ev.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{ev.summary || ev.source_kind || 'Evidence'}</div>
                    <div className="m-row-sub">
                      {ev.source_kind} · {formatShortDate(ev.created_at)}
                    </div>
                  </div>
                  <StatusPill status={ev.status || 'collected'} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {sub === 'network' && (
        <section className="m-section">
          {relationships.length === 0 ? (
            <div className="m-empty">
              <Shield size={20} />
              <p className="m-empty-title">No counterparty relationships yet</p>
            </div>
          ) : (
            <div className="m-flat-list">
              {relationships.map((rel) => (
                <div key={rel.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{rel.counterparty_name || rel.relationship_type || 'Relationship'}</div>
                    <div className="m-row-sub">{rel.relationship_type || 'Counterparty'}</div>
                  </div>
                  <StatusPill status={rel.status || 'pending'} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/* ============================================================================
 * 5. SMART EXTENDED ERP WORKSPACE (Unwraps row.data cleanly + supports tabs & create!)
 * ============================================================================ */
const EXTENDED_CONFIG: Record<
  string,
  {
    tabs: { id: string; label: string; path: string; method?: 'GET' | 'POST'; body?: Record<string, unknown> }[];
    create?: {
      label: string;
      path: string;
      fields: { name: string; label: string; placeholder?: string; required?: boolean }[];
      buildPayload: (fd: Record<string, string>) => Record<string, unknown>;
    };
  }
> = {
  marketing: {
    tabs: [
      { id: 'campaigns', label: 'Campaigns', path: '/marketing/campaigns' },
      { id: 'funnel', label: 'Funnel', path: '/marketing/funnel', method: 'POST', body: {} },
    ],
    create: {
      label: 'Campaign',
      path: '/marketing/campaigns',
      fields: [
        { name: 'name', label: 'Campaign name', placeholder: 'e.g. Holiday SMS Offer', required: true },
        { name: 'channel', label: 'Channel (email, sms, whatsapp, social)', placeholder: 'whatsapp', required: true },
      ],
      buildPayload: (fd) => ({ name: fd.name, channel: fd.channel || 'whatsapp', status: 'draft' }),
    },
  },
  support: {
    tabs: [
      { id: 'tickets', label: 'Tickets', path: '/support/tickets' },
      { id: 'kb', label: 'Knowledge Base', path: '/support/kb-articles' },
    ],
    create: {
      label: 'Ticket',
      path: '/support/tickets',
      fields: [
        { name: 'subject', label: 'Ticket subject', placeholder: 'e.g. Delivery delay inquiry', required: true },
        { name: 'priority', label: 'Priority (low, normal, high, urgent)', placeholder: 'normal' },
      ],
      buildPayload: (fd) => ({ subject: fd.subject, priority: fd.priority || 'normal' }),
    },
  },
  subscriptions: {
    tabs: [
      { id: 'contracts', label: 'Contracts', path: '/subscriptions/contracts' },
      { id: 'plans', label: 'Plans', path: '/subscriptions/plans' },
    ],
  },
  manufacturing: {
    tabs: [
      { id: 'orders', label: 'Production', path: '/mrp/orders' },
      { id: 'boms', label: 'BOMs', path: '/mrp/boms' },
    ],
  },
  field_operations: {
    tabs: [
      { id: 'dispatches', label: 'Dispatches', path: '/field-ops/dispatches' },
      { id: 'fleet', label: 'Fleet', path: '/fleet/vehicles' },
      { id: 'maintenance', label: 'Maintenance', path: '/maintenance/requests' },
    ],
  },
  logistics: {
    tabs: [{ id: 'shipments', label: 'Shipments', path: '/logistics/shipments' }],
  },
  property_hospitality: {
    tabs: [
      { id: 'units', label: 'Units', path: '/property/units' },
      { id: 'leases', label: 'Leases', path: '/property/leases' },
      { id: 'reservations', label: 'Reservations', path: '/property/reservations' },
    ],
  },
  knowledge_learning: {
    tabs: [
      { id: 'articles', label: 'Wiki', path: '/learning/articles' },
      { id: 'courses', label: 'Courses', path: '/learning/courses' },
    ],
  },
  studio: {
    tabs: [{ id: 'apps', label: 'Custom Apps', path: '/studio/apps' }],
  },
  integrations_hub: {
    tabs: [
      { id: 'events', label: 'Event Bus', path: '/integrations-hub/events' },
      { id: 'pipelines', label: 'Pipelines', path: '/integrations-hub/pipelines' },
      { id: 'connectors', label: 'Connectors', path: '/integrations-hub/connectors' },
    ],
  },
  analytics: {
    tabs: [
      { id: 'summary', label: 'Analytics', path: '/business/analytics' },
      { id: 'reports', label: 'Saved Reports', path: '/business/saved-reports' },
    ],
  },
};

export function SmartExtendedAppView({
  module,
  api,
  scope,
  currency,
}: {
  module: string;
  api: OrgApi;
  scope: string;
  currency: string;
}) {
  const cfg = EXTENDED_CONFIG[module] || {
    tabs: [{ id: 'main', label: 'Records', path: `/${module}` }],
  };
  const [activeTab, setActiveTab] = useState(cfg.tabs[0].id);
  const [payload, setPayload] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  const currentTab = cfg.tabs.find((t) => t.id === activeTab) || cfg.tabs[0];

  useEffect(() => {
    setActiveTab(cfg.tabs[0].id);
  }, [module]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const req =
      currentTab.method === 'POST'
        ? api(currentTab.path, 'POST', currentTab.body || {})
        : api(currentTab.path);
    req
      .then((res) => {
        if (!alive) return;
        setPayload(res);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError((err as Error).message);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [scope, currentTab.path, currentTab.method, revision]);

  async function submitCreate(e: FormEvent<HTMLFormElement>) {
    if (!cfg.create) return;
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd: Record<string, string> = {};
    for (const [k, v] of new FormData(e.currentTarget).entries()) fd[k] = String(v).trim();
    try {
      await api(cfg.create.path, 'POST', cfg.create.buildPayload(fd));
      setCreateOpen(false);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const isAnalyticsSummary = module === 'analytics' && currentTab.id === 'summary' && payload && !Array.isArray(payload);
  const isFunnelSummary = module === 'marketing' && currentTab.id === 'funnel' && payload && !Array.isArray(payload);

  const rows: any[] = Array.isArray(payload)
    ? payload
    : payload?.data ||
      payload?.items ||
      payload?.events ||
      payload?.pipelines ||
      payload?.connectors ||
      payload?.apps ||
      payload?.reports ||
      [];

  const availableStatuses = useMemo(() => {
    const s = new Set<string>();
    for (const row of rows) {
      const d = unwrap(row);
      const st = String(row?.status || d?.status || '').toLowerCase();
      if (st) s.add(st);
    }
    return [...s].slice(0, 6);
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      const d = unwrap(row);
      const st = String(row?.status || d?.status || '').toLowerCase();
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      return `${rowTitle(row, '')} ${rowSubtitle(row)} ${st}`.toLowerCase().includes(q);
    });
  }, [rows, query, statusFilter]);

  async function runQuickTransition(path: string, method: 'POST' | 'PATCH' | 'PUT', body: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      await api(path, method, body);
      setSelected(null);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        {cfg.tabs.length > 1 ? (
          <div className="m-pill-row" style={{ margin: 0, padding: 0 }}>
            {cfg.tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`m-action-pill${activeTab === t.id ? ' is-primary' : ''}`}
                onClick={() => {
                  setActiveTab(t.id);
                  setStatusFilter('all');
                  setQuery('');
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        ) : (
          <span className="m-section-title">{currentTab.label}</span>
        )}
        {cfg.create && (
          <button
            type="button"
            className="m-btn m-btn-primary m-btn-sm"
            onClick={() => setCreateOpen(true)}
          >
            <Plus size={14} /> {cfg.create.label}
          </button>
        )}
      </div>

      {!isAnalyticsSummary && !isFunnelSummary && rows.length > 0 && (
        <>
          <div className="m-search-row" style={{ marginTop: 8 }}>
            <div className="m-search-box" style={{ flex: 1 }}>
              <Search size={15} color="var(--fg-muted)" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Filter ${currentTab.label.toLowerCase()}…`}
                aria-label={`Filter ${currentTab.label}`}
              />
            </div>
          </div>
          {availableStatuses.length > 1 && (
            <div className="m-chips" style={{ padding: '4px 0 6px' }}>
              <button
                type="button"
                className={`m-chip${statusFilter === 'all' ? ' is-active' : ''}`}
                onClick={() => setStatusFilter('all')}
              >
                All ({rows.length})
              </button>
              {availableStatuses.map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`m-chip${statusFilter === st ? ' is-active' : ''}`}
                  onClick={() => setStatusFilter(st)}
                >
                  {st.replaceAll('_', ' ')}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {error && <div className="m-alert is-error">{error}</div>}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : isAnalyticsSummary ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {payload.financial?.totals && (
            <div className="m-kpi-grid">
              <div className="m-kpi-tile">
                <span className="m-kpi-label">Confirmed inflows</span>
                <span className="m-kpi-val">
                  {formatMoney(payload.financial.totals.confirmed_inflows_minor || 0, payload.currency || currency)}
                </span>
              </div>
              <div className="m-kpi-tile">
                <span className="m-kpi-label">Recorded outflows</span>
                <span className="m-kpi-val">
                  {formatMoney(payload.financial.totals.recorded_outflows_minor || 0, payload.currency || currency)}
                </span>
              </div>
              <div className="m-kpi-tile">
                <span className="m-kpi-label">Invoiced sales</span>
                <span className="m-kpi-val">
                  {formatMoney(payload.financial.totals.invoiced_sales_minor || 0, payload.currency || currency)}
                </span>
              </div>
              <div className="m-kpi-tile">
                <span className="m-kpi-label">Outstanding AR</span>
                <span className="m-kpi-val">
                  {formatMoney(payload.financial.totals.outstanding_minor || 0, payload.currency || currency)}
                </span>
              </div>
            </div>
          )}
          {payload.inventory && (
            <section className="m-section">
              <h3 className="m-section-title">Inventory snapshot</h3>
              <div className="m-kv-list">
                <div className="m-kv-row">
                  <span className="m-kv-label">Tracked products</span>
                  <span className="m-kv-value">{payload.inventory.total_products ?? 0}</span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Low stock</span>
                  <span className="m-kv-value">{payload.inventory.low_stock ?? 0}</span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Out of stock</span>
                  <span className="m-kv-value">{payload.inventory.out_of_stock ?? 0}</span>
                </div>
              </div>
            </section>
          )}
          {Array.isArray(payload.orders) && payload.orders.length > 0 && (
            <section className="m-section">
              <h3 className="m-section-title">Orders by status</h3>
              <div className="m-kv-list">
                {payload.orders.map((o: any, i: number) => (
                  <div key={i} className="m-kv-row">
                    <span className="m-kv-label">{String(o.status || 'other').replaceAll('_', ' ')}</span>
                    <span className="m-kv-value">{o.count}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : isFunnelSummary ? (
        <div className="m-kv-list">
          {Object.entries(payload.funnel || payload)
            .filter(([, v]) => typeof v === 'number' || typeof v === 'string')
            .map(([k, v]) => (
              <div key={k} className="m-kv-row">
                <span className="m-kv-label">{k.replaceAll('_', ' ')}</span>
                <span className="m-kv-value">
                  {k.endsWith('_minor') && typeof v === 'number' ? formatMoney(v, currency) : String(v)}
                </span>
              </div>
            ))}
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="m-empty">
          <p className="m-empty-title">
            {rows.length > 0
              ? `No matching ${currentTab.label.toLowerCase()}`
              : `No ${currentTab.label.toLowerCase()} yet`}
          </p>
          <span>
            {rows.length > 0
              ? 'Try clearing your search or status filter.'
              : 'Entries created on mobile or desktop sync here automatically.'}
          </span>
        </div>
      ) : (
        <div className="m-flat-list">
          {filteredRows.slice(0, 50).map((row, idx) => {
            const d = unwrap(row);
            const moneyVal = d.total_minor ?? d.amount_minor ?? d.price_minor ?? d.mrr_minor;
            return (
              <button
                key={row.id || idx}
                type="button"
                className="m-flat-row"
                onClick={() => setSelected(row)}
              >
                <div className="m-row-main">
                  <div className="m-row-title">{rowTitle(row, `${currentTab.label} item`)}</div>
                  <div className="m-row-sub">{rowSubtitle(row)}</div>
                </div>
                <div className="m-row-end">
                  {typeof moneyVal === 'number' && (
                    <span className="m-row-amount">{formatMoney(moneyVal, d.currency || currency)}</span>
                  )}
                  {(row.status || d.status) ? (
                    <StatusPill status={row.status || d.status} />
                  ) : (
                    <ChevronRight size={14} color="var(--fg-muted)" />
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={Boolean(selected)}
        title={selected ? rowTitle(selected, currentTab.label) : ''}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="m-kv-list">
              {Object.entries(unwrap(selected))
                .filter(
                  ([k, v]) =>
                    !['id', 'org_id', 'environment', 'data', '_data', 'version'].includes(k) &&
                    v !== null &&
                    v !== undefined &&
                    typeof v !== 'object' &&
                    String(v).length > 0,
                )
                .slice(0, 12)
                .map(([k, v]) => (
                  <div key={k} className="m-kv-row">
                    <span className="m-kv-label">{k.replaceAll('_', ' ')}</span>
                    <span className="m-kv-value">
                      {k.endsWith('_minor') && typeof v === 'number'
                        ? formatMoney(v, currency)
                        : String(v)}
                    </span>
                  </div>
                ))}
            </div>
            {module === 'support' && currentTab.id === 'tickets' && selected.id && (
              <div style={{ display: 'flex', gap: 8 }}>
                {String(selected.status || '').toLowerCase() !== 'resolved' && (
                  <button
                    type="button"
                    className="m-btn m-btn-primary m-btn-sm"
                    style={{ flex: 1 }}
                    disabled={busy}
                    onClick={() =>
                      void runQuickTransition(`/support/tickets/${selected.id}/status`, 'PATCH', {
                        status: 'resolved',
                      })
                    }
                  >
                    <Check size={14} /> Resolve ticket
                  </button>
                )}
                {String(selected.status || '').toLowerCase() !== 'closed' && (
                  <button
                    type="button"
                    className="m-btn m-btn-secondary m-btn-sm"
                    style={{ flex: 1 }}
                    disabled={busy}
                    onClick={() =>
                      void runQuickTransition(`/support/tickets/${selected.id}/status`, 'PATCH', {
                        status: 'closed',
                      })
                    }
                  >
                    Close
                  </button>
                )}
              </div>
            )}
            {module === 'marketing' &&
              currentTab.id === 'campaigns' &&
              selected.id &&
              String(selected.status || '').toLowerCase() === 'draft' && (
                <button
                  type="button"
                  className="m-btn m-btn-primary m-btn-block"
                  disabled={busy}
                  onClick={() =>
                    void runQuickTransition(`/marketing/campaigns/${selected.id}/launch`, 'POST', {})
                  }
                >
                  <Check size={14} /> Launch campaign
                </button>
              )}
          </div>
        )}
      </BottomSheet>

      {cfg.create && (
        <BottomSheet
          open={createOpen}
          title={`New ${cfg.create.label}`}
          onClose={() => setCreateOpen(false)}
        >
          <form onSubmit={submitCreate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {cfg.create.fields.map((f) => (
              <label key={f.name} className="m-field">
                <span className="m-field-label">{f.label}</span>
                <input
                  className="m-input"
                  name={f.name}
                  placeholder={f.placeholder}
                  required={f.required}
                />
              </label>
            ))}
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              {busy ? 'Creating…' : `Create ${cfg.create.label}`}
            </button>
          </form>
        </BottomSheet>
      )}
    </>
  );
}
