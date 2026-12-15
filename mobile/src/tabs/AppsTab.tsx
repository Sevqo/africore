import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { appCatalog, type AppDefinition } from '../../../src/apps/catalog';
import type { OrgApi } from '../lib/api';
import {
  formatMoney,
  formatShortDate,
  parseMoneyInput,
  SUPPORTED_CURRENCIES,
  todayISO,
} from '../lib/format';
import type { ThemeMode } from '../lib/theme';
import { switchToDesktop } from '../lib/router';
import { AppIcon } from '../components/AppIcon';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';

export type ModuleView =
  | null
  | 'expenses'
  | 'accounting'
  | 'work'
  | 'people'
  | 'calendar'
  | 'documents'
  | 'commerce'
  | 'procurement'
  | 'business_id'
  | 'automations'
  | 'notifications'
  | 'services'
  | 'team'
  | 'settings'
  | 'marketing'
  | 'support'
  | 'subscriptions'
  | 'manufacturing'
  | 'field_operations'
  | 'logistics'
  | 'property_hospitality'
  | 'knowledge_learning'
  | 'studio'
  | 'integrations_hub'
  | 'website'
  | 'analytics';

const EXTENDED_ENDPOINT_MAP: Record<string, { title: string; getPath: string }> = {
  marketing: { title: 'Marketing Campaigns', getPath: '/marketing/campaigns' },
  support: { title: 'Support & Helpdesk', getPath: '/support/tickets' },
  subscriptions: { title: 'Subscriptions', getPath: '/subscriptions/contracts' },
  manufacturing: { title: 'Manufacturing Orders', getPath: '/mrp/orders' },
  field_operations: { title: 'Field Operations', getPath: '/field-ops/dispatches' },
  logistics: { title: 'Logistics & Shipments', getPath: '/logistics/shipments' },
  property_hospitality: { title: 'Property & Hospitality', getPath: '/property/units' },
  knowledge_learning: { title: 'Knowledge & Learning', getPath: '/learning/articles' },
  studio: { title: 'AfriCore Studio', getPath: '/studio/apps' },
  integrations_hub: { title: 'Integrations Hub', getPath: '/integrations-hub/events' },
  website: { title: 'Website Pages', getPath: '/website/pages' },
  analytics: { title: 'Business Analytics', getPath: '/business/analytics' },
};

const APP_TONE: Record<string, string> = {
  pos: 'amber',
  commerce: 'green',
  sales: 'green',
  finance: 'green',
  accounting: 'green',
  crm: 'purple',
  inventory: 'blue',
  procurement: 'amber',
  work: 'blue',
  people: 'purple',
  calendar: 'blue',
  documents: 'blue',
  business_id: 'green',
  automations: 'purple',
  analytics: 'purple',
  website: 'blue',
};

export function AppsTab({
  api,
  scope,
  currency,
  environment,
  onEnvironmentChange,
  themeMode,
  onThemeChange,
  workspaceApps,
  appsError,
  onRefreshApps,
  activeModule,
  onSelectModule,
  onOpenCoreTab,
  onSignOut,
  onOpenWorkspaces,
  workspaceName,
  userEmail,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
  environment: 'sandbox' | 'production';
  onEnvironmentChange: (env: 'sandbox' | 'production') => void;
  themeMode: ThemeMode;
  onThemeChange: (m: ThemeMode) => void;
  workspaceApps: any[] | null;
  appsError: string;
  onRefreshApps: () => void;
  activeModule: ModuleView;
  onSelectModule: (m: ModuleView) => void;
  onOpenCoreTab: (tab: 'orders' | 'catalog' | 'agent', sub?: string) => void;
  onSignOut: () => void;
  onOpenWorkspaces: () => void;
  workspaceName: string;
  userEmail: string;
}) {
  const [query, setQuery] = useState('');
  const [installingId, setInstallingId] = useState('');
  const [installNotice, setInstallNotice] = useState('');
  const [installError, setInstallError] = useState('');

  async function installApp(app: AppDefinition) {
    setInstallingId(app.id);
    setInstallError('');
    setInstallNotice('');
    try {
      await api(`/apps/${app.id}/install`, 'POST', { optional_services: [] });
      setInstallNotice(`${app.name.replace(/^AfriCore\s+/, '')} installed on your account.`);
      onRefreshApps();
    } catch (err) {
      setInstallError((err as Error).message);
    } finally {
      setInstallingId('');
    }
  }

  function openApp(appId: string) {
    if (appId === 'pos') {
      onOpenCoreTab('orders', 'pos');
      return;
    }
    if (appId === 'sales') {
      onOpenCoreTab('orders', 'orders');
      return;
    }
    if (appId === 'finance') {
      onOpenCoreTab('orders', 'invoices');
      return;
    }
    if (appId === 'crm') {
      onOpenCoreTab('catalog', 'crm');
      return;
    }
    if (appId === 'inventory') {
      onOpenCoreTab('catalog', 'inventory');
      return;
    }
    onSelectModule(appId as ModuleView);
  }

  const { installedApps, availableApps } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const source = workspaceApps || [];
    const matches = (a: any) =>
      !q ||
      String(a.name || '').toLowerCase().includes(q) ||
      String(a.description || '').toLowerCase().includes(q) ||
      String(a.id || '').toLowerCase().includes(q);

    const installed = source.filter(
      (a) =>
        (a.installation?.status === 'installed' || a.installed === true || a.status === 'installed') &&
        matches(a),
    );
    const available = source.filter(
      (a) =>
        a.installation?.status !== 'installed' &&
        a.installed !== true &&
        a.status !== 'installed' &&
        matches(a),
    );
    return { installedApps: installed, availableApps: available };
  }, [workspaceApps, query]);

  if (activeModule) {
    return (
      <ModuleSubView
        module={activeModule}
        api={api}
        scope={scope}
        currency={currency}
        environment={environment}
        onEnvironmentChange={onEnvironmentChange}
        themeMode={themeMode}
        onThemeChange={onThemeChange}
        onBack={() => onSelectModule(null)}
        onSignOut={onSignOut}
        onOpenWorkspaces={onOpenWorkspaces}
        workspaceName={workspaceName}
        userEmail={userEmail}
      />
    );
  }

  return (
    <>
      <div className="m-search-row">
        <div className="m-search-box">
          <Search size={15} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter apps and tools…"
          />
        </div>
        <button
          type="button"
          className="m-icon-btn"
          aria-label="Sync installed apps"
          onClick={onRefreshApps}
        >
          <RefreshCw size={15} />
        </button>
      </div>

      {installNotice && <div className="m-alert is-success">{installNotice}</div>}
      {(installError || appsError) && (
        <div className="m-alert is-error">{installError || appsError}</div>
      )}

      {/* Account-Synced Installed Apps (Flat Cardless T3 Code Rows — NO Install spam!) */}
      <section className="m-section">
        <div className="m-section-head">
          <h3 className="m-section-title">
            Installed apps{workspaceApps ? ` · ${installedApps.length}` : ''}
          </h3>
        </div>

        {!workspaceApps && !appsError ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="m-skeleton" />
            <div className="m-skeleton" />
            <div className="m-skeleton" />
          </div>
        ) : installedApps.length === 0 ? (
          <div className="m-empty">
            <p className="m-empty-title">
              {query ? 'No matching installed apps' : 'No apps installed yet'}
            </p>
            <span>
              {query
                ? 'Try a different keyword.'
                : 'Install apps below — they sync across desktop and mobile.'}
            </span>
          </div>
        ) : (
          <div className="m-flat-list">
            {installedApps.map((app) => (
              <button
                key={app.id}
                type="button"
                className="m-flat-row"
                onClick={() => openApp(app.id)}
              >
                <span className={`m-row-icon tone-${APP_TONE[app.id] || 'green'}`}>
                  <AppIcon name={app.id} size={17} />
                </span>
                <span className="m-row-main">
                  <span className="m-row-title">{String(app.name).replace(/^AfriCore\s+/, '')}</span>
                  <span className="m-row-sub">{app.description}</span>
                </span>
                <ChevronRight size={15} color="var(--fg-muted)" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Workspace Essentials (Flat Hairline Rows — Zero Cards!) */}
      {!query && (
        <section className="m-section">
          <div className="m-section-head">
            <h3 className="m-section-title">Workspace</h3>
          </div>
          <div className="m-flat-list">
            {(
              [
                ['expenses', 'Expenses & Cash Flow', 'Log costs and inspect outflows', Wallet, 'amber'],
                ['notifications', 'Notifications', 'Workspace alerts & activity', Bell, 'blue'],
                ['automations', 'Approvals & Automations', 'Pending reviews and workflow runs', Shield, 'purple'],
                ['team', 'Team & Roles', 'Members, usernames, and RBAC invites', Users, 'green'],
                ['services', 'Services & Usage', 'Manage modular services & limits', Plus, 'blue'],
                ['settings', 'Settings & Appearance', 'Theme, account & desktop view', Moon, ''],
              ] as const
            ).map(([id, label, sub, IconComp, tone]) => (
              <button
                key={id}
                type="button"
                className="m-flat-row"
                onClick={() => onSelectModule(id)}
              >
                <span className={`m-row-icon${tone ? ` tone-${tone}` : ''}`}>
                  <IconComp size={16} />
                </span>
                <span className="m-row-main">
                  <span className="m-row-title">{label}</span>
                  <span className="m-row-sub">{sub}</span>
                </span>
                <ChevronRight size={15} color="var(--fg-muted)" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Only Uninstalled Apps Appear Under "Available to add" */}
      {workspaceApps && availableApps.length > 0 && (
        <section className="m-section">
          <div className="m-section-head">
            <h3 className="m-section-title">Available to add · {availableApps.length}</h3>
          </div>
          <div className="m-flat-list">
            {availableApps.map((app) => {
              const def = appCatalog.find((c) => c.id === app.id) || app;
              return (
                <div key={app.id} className="m-flat-row">
                  <span className="m-row-icon">
                    <AppIcon name={app.id} size={17} />
                  </span>
                  <div className="m-row-main">
                    <div className="m-row-title">
                      {String(app.name).replace(/^AfriCore\s+/, '')}
                    </div>
                    <div className="m-row-sub">{app.description}</div>
                  </div>
                  <button
                    type="button"
                    className="m-btn m-btn-secondary m-btn-sm"
                    disabled={installingId === app.id}
                    onClick={() => void installApp(def)}
                  >
                    {installingId === app.id ? 'Installing…' : 'Install'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

function ModuleSubView({
  module,
  api,
  scope,
  currency,
  environment,
  onEnvironmentChange,
  themeMode,
  onThemeChange,
  onBack,
  onSignOut,
  onOpenWorkspaces,
  workspaceName,
  userEmail,
}: {
  module: Exclude<ModuleView, null>;
  api: OrgApi;
  scope: string;
  currency: string;
  environment: 'sandbox' | 'production';
  onEnvironmentChange: (env: 'sandbox' | 'production') => void;
  themeMode: ThemeMode;
  onThemeChange: (m: ThemeMode) => void;
  onBack: () => void;
  onSignOut: () => void;
  onOpenWorkspaces: () => void;
  workspaceName: string;
  userEmail: string;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(module !== 'settings');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (module === 'settings') return;
    let alive = true;
    setLoading(true);
    setError('');

    const fetchModule = async () => {
      try {
        if (module === 'expenses') return await api('/expenses');
        if (module === 'accounting') {
          const [accounts, entries] = await Promise.allSettled([
            api('/accounting/accounts'),
            api('/accounting/entries'),
          ]);
          return {
            accounts: accounts.status === 'fulfilled' ? accounts.value?.data || accounts.value?.accounts || [] : [],
            entries: entries.status === 'fulfilled' ? entries.value?.data || entries.value?.entries || [] : [],
          };
        }
        if (module === 'work') {
          const [projects, tasks] = await Promise.allSettled([
            api('/work/projects'),
            api('/work/tasks'),
          ]);
          return {
            projects: projects.status === 'fulfilled' ? projects.value?.data || projects.value?.projects || [] : [],
            tasks: tasks.status === 'fulfilled' ? tasks.value?.data || tasks.value?.tasks || [] : [],
          };
        }
        if (module === 'people') {
          const [emps, leave] = await Promise.allSettled([
            api('/people/employees'),
            api('/people/leave'),
          ]);
          return {
            employees: emps.status === 'fulfilled' ? emps.value?.data || [] : [],
            leave: leave.status === 'fulfilled' ? leave.value?.data || [] : [],
          };
        }
        if (module === 'calendar') return await api('/calendar/events');
        if (module === 'documents') return await api('/documents');
        if (module === 'commerce') return await api('/commerce/stores');
        if (module === 'procurement') return await api('/procurement');
        if (module === 'business_id') return await api('/passport');
        if (module === 'automations') {
          const [approvals, rules] = await Promise.allSettled([
            api('/approvals'),
            api('/automations'),
          ]);
          return {
            approvals: approvals.status === 'fulfilled' ? approvals.value?.data || approvals.value?.approvals || [] : [],
            rules: rules.status === 'fulfilled' ? rules.value?.data || rules.value?.automations || [] : [],
          };
        }
        if (module === 'notifications') return await api('/notifications');
        if (module === 'services') return await api('/services');
        if (module === 'team') return await api('/team');

        const ext = EXTENDED_ENDPOINT_MAP[module];
        if (ext) return await api(ext.getPath);
        return null;
      } catch (err) {
        if (alive) setError((err as Error).message);
        return null;
      }
    };

    fetchModule().then((res) => {
      if (!alive) return;
      setData(res);
      setLoading(false);
    });

    return () => {
      alive = false;
    };
  }, [module, scope, revision]);

  async function submitExpense(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const cur = String(fd.currency || currency);
    try {
      await api('/expenses', 'POST', {
        description: String(fd.description || '').trim(),
        category: String(fd.category || 'operations'),
        vendor_name: String(fd.vendor || '').trim() || undefined,
        currency: cur,
        amount_minor: parseMoneyInput(String(fd.amount || '0'), cur),
        occurred_on: String(fd.occurred_on || todayISO()),
      });
      setCreateOpen(false);
      setNotice('Expense recorded.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitCalendarEvent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const day = String(fd.date || todayISO());
    try {
      await api('/calendar/events', 'POST', {
        title: String(fd.title || '').trim(),
        starts_at: `${day}T${String(fd.start_time || '09:00')}:00.000Z`,
        ends_at: `${day}T${String(fd.end_time || '10:00')}:00.000Z`,
        description: String(fd.description || '').trim(),
      });
      setCreateOpen(false);
      setNotice('Event scheduled.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitTeamInvite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api('/invitations', 'POST', {
        email: String(fd.email || '').trim(),
        role: String(fd.role || 'operations'),
      });
      setCreateOpen(false);
      setNotice('Invitation created.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function decideWorkspaceApproval(id: string, decision: 'approved' | 'rejected') {
    setBusy(true);
    setError('');
    try {
      await api(`/approvals/${id}/decide`, 'POST', { decision, note: 'Reviewed on mobile' });
      setNotice(`Approval ${decision}.`);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleService(serviceId: string, active: boolean) {
    setBusy(true);
    setError('');
    try {
      await api(`/services/${serviceId}/${active ? 'deactivate' : 'activate'}`, 'POST', {});
      setNotice(active ? 'Service deactivated.' : 'Service activated.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const titleMap: Record<string, string> = {
    expenses: 'Expenses & Cash Flow',
    accounting: 'Accounting',
    work: 'Work & Projects',
    people: 'People & HR',
    calendar: 'Calendar',
    documents: 'Documents',
    commerce: 'Online Commerce',
    procurement: 'Procurement',
    business_id: 'Business Passport',
    automations: 'Approvals & Automations',
    notifications: 'Notifications',
    services: 'Services & Billing',
    team: 'Team & Roles',
    settings: 'Settings',
  };
  const headerTitle = titleMap[module] || EXTENDED_ENDPOINT_MAP[module]?.title || module;

  return (
    <>
      <div className="m-subbar">
        <button type="button" className="m-back-btn" aria-label="Back" onClick={onBack}>
          <ChevronLeft size={18} />
        </button>
        <h2 className="m-subbar-title">{headerTitle}</h2>
        {['expenses', 'calendar', 'team'].includes(module) && (
          <button
            type="button"
            className="m-btn m-btn-primary m-btn-sm"
            onClick={() => setCreateOpen(true)}
          >
            <Plus size={14} /> Add
          </button>
        )}
      </div>

      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

      {module === 'settings' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="m-section">
            <h3 className="m-section-title" style={{ marginBottom: 6 }}>
              Appearance
            </h3>
            <div className="m-pill-row">
              {(
                [
                  ['dark', 'Dark', Moon],
                  ['light', 'Light', Sun],
                  ['system', 'System', Monitor],
                ] as const
              ).map(([m, label, IconComp]) => (
                <button
                  key={m}
                  type="button"
                  className={`m-action-pill${themeMode === m ? ' is-active' : ''}`}
                  onClick={() => onThemeChange(m)}
                >
                  <IconComp size={14} /> {label}
                </button>
              ))}
            </div>
          </section>

          <section className="m-section">
            <h3 className="m-section-title">Account & workspace</h3>
            <div className="m-flat-list">
              <button type="button" className="m-flat-row" onClick={onOpenWorkspaces}>
                <div className="m-row-main">
                  <div className="m-row-title">Switch workspace</div>
                  <div className="m-row-sub">Current: {workspaceName}</div>
                </div>
                <ChevronRight size={15} color="var(--fg-muted)" />
              </button>
              <button type="button" className="m-flat-row" onClick={() => switchToDesktop()}>
                <div className="m-row-main">
                  <div className="m-row-title">Open desktop platform</div>
                  <div className="m-row-sub">Switch to full desktop layout</div>
                </div>
                <Monitor size={15} color="var(--fg-muted)" />
              </button>
              <div className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{userEmail || 'Signed in'}</div>
                  <div className="m-row-sub">Data mode: {environment}</div>
                </div>
                <button
                  type="button"
                  className="m-btn m-btn-secondary m-btn-sm"
                  onClick={() =>
                    onEnvironmentChange(environment === 'sandbox' ? 'production' : 'sandbox')
                  }
                >
                  Switch mode
                </button>
              </div>
              <button type="button" className="m-flat-row" onClick={onSignOut}>
                <div className="m-row-main">
                  <div className="m-row-title" style={{ color: 'var(--danger)' }}>
                    Sign out
                  </div>
                </div>
                <LogOut size={15} color="var(--danger)" />
              </button>
            </div>
          </section>
        </div>
      ) : loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : module === 'expenses' ? (
        <div className="m-flat-list">
          {(data?.data || []).length === 0 ? (
            <div className="m-empty">
              <p className="m-empty-title">No expenses recorded</p>
              <span>Tap Add above to log your first expense.</span>
            </div>
          ) : (
            (data?.data || []).map((ex: any) => (
              <div key={ex.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{ex.description}</div>
                  <div className="m-row-sub">
                    {ex.category || 'Expense'} · {formatShortDate(ex.occurred_on || ex.created_at)}
                  </div>
                </div>
                <span className="m-row-amount">
                  {formatMoney(ex.amount_minor, ex.currency || currency)}
                </span>
              </div>
            ))
          )}
        </div>
      ) : module === 'automations' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="m-section">
            <h3 className="m-section-title">Pending approvals</h3>
            {(data?.approvals || []).length === 0 ? (
              <div className="m-empty">
                <p className="m-empty-title">All caught up</p>
                <span>No workspace approvals waiting for review.</span>
              </div>
            ) : (
              <div className="m-flat-list">
                {(data?.approvals || []).map((ap: any) => (
                  <div
                    key={ap.id}
                    className="m-flat-row"
                    style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{ap.title || ap.kind || 'Approval Request'}</strong>
                      <StatusPill status={ap.status} />
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--fg-secondary)' }}>
                      {ap.summary || ap.reason || 'Requires review'}
                    </div>
                    {ap.status === 'pending' && (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className="m-btn m-btn-accent m-btn-sm"
                          style={{ flex: 1 }}
                          disabled={busy}
                          onClick={() => decideWorkspaceApproval(ap.id, 'approved')}
                        >
                          <Check size={14} /> Approve
                        </button>
                        <button
                          type="button"
                          className="m-btn m-btn-danger m-btn-sm"
                          style={{ flex: 1 }}
                          disabled={busy}
                          onClick={() => decideWorkspaceApproval(ap.id, 'rejected')}
                        >
                          <X size={14} /> Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="m-section">
            <h3 className="m-section-title">Automation rules · {(data?.rules || []).length}</h3>
            <div className="m-flat-list">
              {(data?.rules || []).map((r: any) => (
                <div key={r.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{r.name || r.trigger || 'Rule'}</div>
                    <div className="m-row-sub">{r.description || r.event_type || 'Active workflow'}</div>
                  </div>
                  <StatusPill status={r.enabled === false ? 'paused' : 'active'} />
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : module === 'notifications' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button
            type="button"
            className="m-action-pill"
            style={{ alignSelf: 'flex-start' }}
            onClick={async () => {
              await api('/notifications/read-all', 'POST', {});
              setRevision((n) => n + 1);
            }}
          >
            Mark all as read
          </button>
          <div className="m-flat-list">
            {(data?.data || data?.notifications || []).length === 0 ? (
              <div className="m-empty">
                <p className="m-empty-title">No notifications</p>
              </div>
            ) : (
              (data?.data || data?.notifications || []).map((n: any) => (
                <div key={n.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{n.title || n.subject || 'Alert'}</div>
                    <div className="m-row-sub" style={{ whiteSpace: 'normal' }}>
                      {n.body || n.message || formatShortDate(n.created_at)}
                    </div>
                  </div>
                  {!n.read_at && <StatusPill status="new" label="Unread" />}
                </div>
              ))
            )}
          </div>
        </div>
      ) : module === 'services' ? (
        <div className="m-flat-list">
          {(data?.services || data?.data || []).map((svc: any) => {
            const active =
              svc.selection?.status === 'active' ||
              svc.status === 'active' ||
              svc.active === true;
            return (
              <div key={svc.id || svc.service_id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{svc.name || svc.id}</div>
                  <div className="m-row-sub">{svc.category || svc.description || 'Modular service'}</div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  className={`m-btn m-btn-sm ${active ? 'm-btn-secondary' : 'm-btn-accent'}`}
                  onClick={() => toggleService(svc.id || svc.service_id, active)}
                >
                  {active ? 'Active' : 'Enable'}
                </button>
              </div>
            );
          })}
        </div>
      ) : module === 'team' ? (
        <div className="m-flat-list">
          {(data?.members || data?.data || []).map((m: any) => (
            <div key={m.user_id || m.id} className="m-flat-row">
              <div className="m-row-main">
                <div className="m-row-title">{m.name || m.email || m.username || 'Member'}</div>
                <div className="m-row-sub">{m.email || `@${m.username || 'staff'}`}</div>
              </div>
              <StatusPill status="active" label={m.role || 'member'} />
            </div>
          ))}
        </div>
      ) : (
        <GenericModuleList data={data} module={module} currency={currency} />
      )}

      {/* Module Create Sheets */}
      <BottomSheet
        open={createOpen}
        title={
          module === 'expenses'
            ? 'Record Expense'
            : module === 'calendar'
              ? 'New Calendar Event'
              : 'Invite Team Member'
        }
        onClose={() => setCreateOpen(false)}
      >
        {module === 'expenses' && (
          <form onSubmit={submitExpense} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <label className="m-field">
              <span className="m-field-label">Description</span>
              <input className="m-input" name="description" placeholder="e.g. Delivery fuel" required />
            </label>
            <div className="m-form-row">
              <label className="m-field">
                <span className="m-field-label">Amount</span>
                <input className="m-input tabular" name="amount" type="number" step="0.01" required />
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
            <div className="m-form-row">
              <label className="m-field">
                <span className="m-field-label">Category</span>
                <input className="m-input" name="category" defaultValue="operations" />
              </label>
              <label className="m-field">
                <span className="m-field-label">Date</span>
                <input className="m-input" name="occurred_on" type="date" defaultValue={todayISO()} />
              </label>
            </div>
            <button type="submit" className="m-btn m-btn-accent m-btn-block" disabled={busy}>
              {busy ? 'Saving…' : 'Save Expense'}
            </button>
          </form>
        )}

        {module === 'calendar' && (
          <form onSubmit={submitCalendarEvent} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <label className="m-field">
              <span className="m-field-label">Event title</span>
              <input className="m-input" name="title" placeholder="e.g. Supplier review call" required />
            </label>
            <label className="m-field">
              <span className="m-field-label">Date</span>
              <input className="m-input" name="date" type="date" defaultValue={todayISO()} required />
            </label>
            <div className="m-form-row">
              <label className="m-field">
                <span className="m-field-label">Start</span>
                <input className="m-input" name="start_time" type="time" defaultValue="09:00" />
              </label>
              <label className="m-field">
                <span className="m-field-label">End</span>
                <input className="m-input" name="end_time" type="time" defaultValue="10:00" />
              </label>
            </div>
            <button type="submit" className="m-btn m-btn-accent m-btn-block" disabled={busy}>
              {busy ? 'Scheduling…' : 'Schedule Event'}
            </button>
          </form>
        )}

        {module === 'team' && (
          <form onSubmit={submitTeamInvite} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <label className="m-field">
              <span className="m-field-label">Email address</span>
              <input className="m-input" name="email" type="email" placeholder="staff@business.co.ke" required />
            </label>
            <label className="m-field">
              <span className="m-field-label">Role</span>
              <select className="m-select" name="role" defaultValue="operations">
                <option value="admin">Admin</option>
                <option value="finance">Finance</option>
                <option value="sales">Sales</option>
                <option value="operations">Operations</option>
                <option value="inventory_manager">Inventory Manager</option>
                <option value="hr">HR</option>
                <option value="viewer">Viewer</option>
              </select>
            </label>
            <button type="submit" className="m-btn m-btn-accent m-btn-block" disabled={busy}>
              {busy ? 'Sending…' : 'Send Invite'}
            </button>
          </form>
        )}
      </BottomSheet>
    </>
  );
}

function GenericModuleList({
  data,
  module,
  currency,
}: {
  data: any;
  module: string;
  currency: string;
}) {
  const rows: any[] = Array.isArray(data)
    ? data
    : data?.data ||
      data?.entries ||
      data?.accounts ||
      data?.projects ||
      data?.tasks ||
      data?.employees ||
      data?.events ||
      data?.stores ||
      data?.documents ||
      data?.orders ||
      data?.tickets ||
      data?.campaigns ||
      data?.shipments ||
      data?.units ||
      data?.articles ||
      data?.apps ||
      [];

  if (!data || rows.length === 0) {
    return (
      <div className="m-empty">
        <p className="m-empty-title">
          {data?.profile?.legal_name || `No ${module.replaceAll('_', ' ')} records yet`}
        </p>
        <span>Records created on mobile or desktop sync here automatically.</span>
      </div>
    );
  }

  return (
    <div className="m-flat-list">
      {rows.slice(0, 50).map((row: any, idx: number) => (
        <div key={row.id || idx} className="m-flat-row">
          <div className="m-row-main">
            <div className="m-row-title">
              {row.name ||
                row.title ||
                row.number ||
                row.subject ||
                row.code ||
                row.filename ||
                row.slug ||
                `Record #${idx + 1}`}
            </div>
            <div className="m-row-sub">
              {row.description ||
                row.email ||
                row.department ||
                row.starts_at ||
                formatShortDate(row.created_at)}
            </div>
          </div>
          <div className="m-row-end">
            {typeof (row.total_minor ?? row.amount_minor ?? row.balance_minor) === 'number' && (
              <span className="m-row-amount">
                {formatMoney(
                  row.total_minor ?? row.amount_minor ?? row.balance_minor,
                  row.currency || currency,
                )}
              </span>
            )}
            {(row.status || row.stage || row.type) && (
              <StatusPill status={row.status || row.stage || row.type} />
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
