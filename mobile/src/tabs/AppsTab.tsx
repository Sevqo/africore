import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Database,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sun,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  Webhook,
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
import type { FontSizeMode } from '../lib/font-size';
import { switchToDesktop } from '../lib/router';
import { AppIcon } from '../components/AppIcon';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';
import {
  APP_CATEGORIES,
  APP_GROUP_MAP,
  APP_TONE_MAP,
  renderAppIcon,
  type LauncherCategory,
} from '../components/AppLauncherSheet';
import type { PlatformServiceModule } from '../modules/ServicesMobileHub';

const AccountingMobileView = lazy(() =>
  import('../modules/CoreAppWorkspaces').then((m) => ({ default: m.AccountingMobileView })),
);
const CalendarMobileView = lazy(() =>
  import('../modules/CoreAppWorkspaces').then((m) => ({ default: m.CalendarMobileView })),
);
const DocumentsMobileView = lazy(() =>
  import('../modules/CoreAppWorkspaces').then((m) => ({ default: m.DocumentsMobileView })),
);
const PeopleMobileView = lazy(() =>
  import('../modules/CoreAppWorkspaces').then((m) => ({ default: m.PeopleMobileView })),
);
const WorkMobileView = lazy(() =>
  import('../modules/CoreAppWorkspaces').then((m) => ({ default: m.WorkMobileView })),
);
const CommerceMobileView = lazy(() =>
  import('../modules/ExtendedAppWorkspaces').then((m) => ({ default: m.CommerceMobileView })),
);
const PassportMobileView = lazy(() =>
  import('../modules/ExtendedAppWorkspaces').then((m) => ({ default: m.PassportMobileView })),
);
const ProcurementMobileView = lazy(() =>
  import('../modules/ExtendedAppWorkspaces').then((m) => ({ default: m.ProcurementMobileView })),
);
const SmartExtendedAppView = lazy(() =>
  import('../modules/ExtendedAppWorkspaces').then((m) => ({ default: m.SmartExtendedAppView })),
);
const WebsiteMobileView = lazy(() =>
  import('../modules/ExtendedAppWorkspaces').then((m) => ({ default: m.WebsiteMobileView })),
);
const PlatformServiceMobileView = lazy(() =>
  import('../modules/ServicesMobileHub').then((m) => ({ default: m.PlatformServiceMobileView })),
);
const moduleSuspenseFallback = (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <div className="m-skeleton" />
    <div className="m-skeleton" />
  </div>
);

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
  | 'database'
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
  | 'analytics'
  | PlatformServiceModule;

const PLATFORM_SERVICE_MODULES = new Set<string>([
  'reconciliation',
  'intelligence',
  'forecasts',
  'cash_flow',
  'data_connect',
  'fulfillment',
  'protected_payments',
  'webhooks_verify',
]);

const DEDICATED_MODULES = new Set<string>([
  'calendar',
  'accounting',
  'work',
  'people',
  'documents',
  'commerce',
  'procurement',
  'website',
  'business_id',
  'marketing',
  'support',
  'subscriptions',
  'manufacturing',
  'field_operations',
  'logistics',
  'property_hospitality',
  'knowledge_learning',
  'studio',
  'integrations_hub',
  'analytics',
  'reconciliation',
  'intelligence',
  'forecasts',
  'cash_flow',
  'data_connect',
  'fulfillment',
  'protected_payments',
  'webhooks_verify',
]);

const MODULE_TITLES: Record<string, string> = {
  expenses: 'Expenses',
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
  services: 'Services & Usage',
  team: 'Team & Roles',
  database: 'Database Manager',
  settings: 'Settings',
  marketing: 'Marketing',
  support: 'Support & Helpdesk',
  subscriptions: 'Subscriptions',
  manufacturing: 'Manufacturing',
  field_operations: 'Field Operations',
  logistics: 'Logistics',
  property_hospitality: 'Property & Hospitality',
  knowledge_learning: 'Knowledge & Learning',
  studio: 'AfriCore Studio',
  integrations_hub: 'Integrations Hub',
  website: 'Website',
  analytics: 'Analytics',
  reconciliation: 'Smart Reconciliation',
  intelligence: 'Financial Intelligence',
  forecasts: 'Multi-Scenario Forecasts',
  cash_flow: 'Cash Flow & Obligations',
  data_connect: 'AfriCore Data & Connect',
  fulfillment: 'Fulfillment & Delivery',
  protected_payments: 'Protected Payments',
  webhooks_verify: 'Webhooks & Verification',
};

const WORKSPACE_ESSENTIALS = [
  {
    id: 'pay' as const,
    label: 'AfriCore Pay',
    sub: 'Stripe, Paystack, M-Pesa, routing, links & refunds',
    IconComp: CreditCard,
    tone: 'tone-green',
  },
  {
    id: 'reconciliation' as const,
    label: 'Smart Reconciliation',
    sub: 'Auto-match Pay, M-Pesa & bank inflows',
    IconComp: RefreshCw,
    tone: 'tone-green',
  },
  {
    id: 'intelligence' as const,
    label: 'Financial Intelligence',
    sub: 'CFO health score, DSO, burn & anomalies',
    IconComp: Activity,
    tone: 'tone-blue',
  },
  {
    id: 'forecasts' as const,
    label: 'Forecasts & Runway',
    sub: 'Conservative, expected & optimistic scenarios',
    IconComp: TrendingUp,
    tone: 'tone-blue',
  },
  {
    id: 'cash_flow' as const,
    label: 'Cash Flow & Bills',
    sub: 'O/I/F statement & recurring obligations',
    IconComp: Wallet,
    tone: 'tone-green',
  },
  {
    id: 'data_connect' as const,
    label: 'Data & Connect',
    sub: 'M-Pesa/Bank CSV import & connectors',
    IconComp: Database,
    tone: 'tone-purple',
  },
  {
    id: 'fulfillment' as const,
    label: 'Fulfillment & POD',
    sub: 'Shipments, transitions & recipient OTP',
    IconComp: Truck,
    tone: 'tone-amber',
  },
  {
    id: 'protected_payments' as const,
    label: 'Protected Payments',
    sub: 'Escrow agreements & dispute resolution',
    IconComp: Lock,
    tone: 'tone-amber',
  },
  {
    id: 'webhooks_verify' as const,
    label: 'Webhooks & Verify API',
    sub: 'Signed event pings & W3C VC verification',
    IconComp: Webhook,
    tone: 'tone-purple',
  },
  {
    id: 'expenses' as const,
    label: 'Expenses',
    sub: 'Log costs and inspect outflows',
    IconComp: Wallet,
    tone: 'tone-amber',
  },
  {
    id: 'notifications' as const,
    label: 'Notifications',
    sub: 'Workspace alerts & activity',
    IconComp: Bell,
    tone: 'tone-blue',
  },
  {
    id: 'automations' as const,
    label: 'Approvals & Automations',
    sub: 'Pending reviews and workflow runs',
    IconComp: Shield,
    tone: 'tone-purple',
  },
  {
    id: 'team' as const,
    label: 'Team & Roles',
    sub: 'Members, usernames, and RBAC invites',
    IconComp: Users,
    tone: 'tone-blue',
  },
  {
    id: 'database' as const,
    label: 'Database Manager',
    sub: 'Neon isolation, backups, clone & sandbox reset',
    IconComp: Database,
    tone: 'tone-purple',
  },
  {
    id: 'services' as const,
    label: 'Services & Usage',
    sub: 'Manage modular services & limits',
    IconComp: Plus,
    tone: 'tone-green',
  },
  {
    id: 'settings' as const,
    label: 'Settings & Appearance',
    sub: 'Theme, text size & desktop view',
    IconComp: Moon,
    tone: '',
  },
];

export function AppsTab({
  api,
  scope,
  currency,
  environment,
  onEnvironmentChange,
  themeMode,
  onThemeChange,
  fontSize,
  onFontSizeChange,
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
  fontSize: FontSizeMode;
  onFontSizeChange: (s: FontSizeMode) => void;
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
  const [category, setCategory] = useState<LauncherCategory>('all');
  const [installingId, setInstallingId] = useState('');
  const [installNotice, setInstallNotice] = useState('');
  const [installError, setInstallError] = useState('');

  async function installApp(app: AppDefinition) {
    setInstallingId(app.id);
    setInstallError('');
    setInstallNotice('');
    try {
      const preview = await api(`/apps/${app.id}/installation-preview`);
      const reviewHash = String(preview?.review_hash || preview?.reviewHash || '');
      if (!reviewHash) {
        throw new Error('Could not obtain installation verification hash.');
      }
      await api(`/apps/${app.id}/install`, 'POST', {
        optional_services: [],
        review_hash: reviewHash,
      });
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

  const { installedApps, availableApps, filteredEssentials } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const source = workspaceApps || [];
    const matches = (a: any) => {
      if (category !== 'all' && (APP_GROUP_MAP[a.id] || 'team') !== category) return false;
      if (!q) return true;
      return (
        String(a.name || '').toLowerCase().includes(q) ||
        String(a.description || '').toLowerCase().includes(q) ||
        String(a.id || '').toLowerCase().includes(q)
      );
    };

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
    const essentials = WORKSPACE_ESSENTIALS.filter(
      (item) =>
        !q ||
        item.label.toLowerCase().includes(q) ||
        item.sub.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q),
    );
    return { installedApps: installed, availableApps: available, filteredEssentials: essentials };
  }, [workspaceApps, query, category]);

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
        fontSize={fontSize}
        onFontSizeChange={onFontSizeChange}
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
      <div className="m-ws-heading">
        <div>
          <span className="m-eyebrow">{workspaceName} · APPS</span>
          <h1 className="m-page-title">Applications</h1>
          <p className="m-page-sub">
            Open installed business apps or install modules synced across desktop and mobile.
          </p>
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

      <div className="m-search-row">
        <div className="m-search-box">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search apps, pay, database, tools…"
          />
        </div>
      </div>

      <div className="m-chips" aria-label="App categories">
        {APP_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`m-chip${category === c.id ? ' is-active' : ''}`}
            onClick={() => setCategory(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>

      {installNotice && <div className="m-alert is-success">{installNotice}</div>}
      {(installError || appsError) && (
        <div className="m-alert is-error">{installError || appsError}</div>
      )}

      {/* Desktop-Parity Installed Apps Color-Coded Tile Grid */}
      {(!query || installedApps.length > 0) && (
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
              <p className="m-empty-title">No installed apps in this category</p>
              <span>Install apps below — they sync across desktop and mobile.</span>
            </div>
          ) : (
            <div className="m-app-grid">
              {installedApps.map((app) => {
                const tone = APP_TONE_MAP[app.id] || 'green';
                return (
                  <button
                    key={app.id}
                    type="button"
                    className="m-app-tile"
                    onClick={() => openApp(app.id)}
                  >
                    <span className={`m-app-tile-icon tone-${tone}`}>
                      {renderAppIcon(app.id, 19)}
                    </span>
                    <span className="m-app-tile-name">
                      {String(app.name).replace(/^AfriCore\s+/, '')}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Workspace Essentials — Searchable & Toned */}
      {filteredEssentials.length > 0 && (
        <section className="m-section">
          <div className="m-section-head">
            <h3 className="m-section-title">Workspace tools</h3>
          </div>
          <div className="m-flat-list">
            {filteredEssentials.map(({ id, label, sub, IconComp, tone }) => (
              <button
                key={id}
                type="button"
                className="m-flat-row"
                onClick={() => {
                  if (id === 'pay') {
                    onOpenCoreTab('orders', 'payments');
                  } else {
                    onSelectModule(id);
                  }
                }}
              >
                <span className={`m-row-icon${tone ? ' ' + tone : ''}`}>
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

      {/* Uninstalled Apps Available to Add */}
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

      {query && installedApps.length === 0 && availableApps.length === 0 && filteredEssentials.length === 0 && (
        <div className="m-empty">
          <p className="m-empty-title">No matching apps or tools</p>
          <span>Try searching for pay, invoices, chat, database, or expenses.</span>
        </div>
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
  fontSize,
  onFontSizeChange,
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
  fontSize: FontSizeMode;
  onFontSizeChange: (s: FontSizeMode) => void;
  onBack: () => void;
  onSignOut: () => void;
  onOpenWorkspaces: () => void;
  workspaceName: string;
  userEmail: string;
}) {
  const isDedicated = DEDICATED_MODULES.has(module);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(module !== 'settings' && !isDedicated);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (module === 'settings' || isDedicated) return;
    let alive = true;
    setLoading(true);
    setError('');

    const fetchModule = async () => {
      try {
        if (module === 'expenses') return await api('/expenses');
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
        if (module === 'database') return await api('/database/overview');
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
  }, [module, isDedicated, scope, revision]);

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

  async function toggleService(svc: any, active: boolean) {
    const serviceId = svc.id || svc.service_id;
    setBusy(true);
    setError('');
    try {
      if (active) {
        await api(`/services/${serviceId}/deactivate`, 'POST', { confirm: true });
        setNotice('Service deactivated.');
      } else {
        const body = svc.price?.version ? { confirm_price_version: svc.price.version } : {};
        await api(`/services/${serviceId}/activate`, 'POST', body);
        setNotice('Service activated.');
      }
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createDbSnapshot() {
    setBusy(true);
    setError('');
    try {
      await api('/database/snapshots', 'POST', { label: `Mobile snapshot ${todayISO()}` });
      setNotice('Workspace database snapshot saved.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function downloadDbBackup() {
    setBusy(true);
    setError('');
    try {
      const bundle = await api('/database/export');
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${workspaceName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'workspace'}-backup-${todayISO()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Portable JSON backup exported.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resetSandboxDb() {
    if (!window.confirm('Reset all sandbox workspace data? Production records are never touched.')) return;
    setBusy(true);
    setError('');
    try {
      await api('/database/sandbox-reset', 'POST', {
        confirm_phrase: 'RESET SANDBOX',
        keep_catalog: true,
      });
      setNotice('Sandbox workspace cleared.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const headerTitle = MODULE_TITLES[module] || module;

  return (
    <>
      <div className="m-subbar">
        <button type="button" className="m-back-btn" aria-label="Back" onClick={onBack}>
          <ChevronLeft size={18} />
        </button>
        <h2 className="m-subbar-title">{headerTitle}</h2>
        {['expenses', 'team'].includes(module) && (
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
            <h3 className="m-section-title" style={{ marginBottom: 6 }}>
              Text size
            </h3>
            <div className="m-pill-row" role="radiogroup" aria-label="Text size">
              {(
                [
                  ['compact', 'Compact'],
                  ['default', 'Default'],
                  ['large', 'Large'],
                ] as const
              ).map(([sizeId, label]) => (
                <button
                  key={sizeId}
                  type="button"
                  role="radio"
                  aria-checked={fontSize === sizeId}
                  className={`m-action-pill${fontSize === sizeId ? ' is-active' : ''}`}
                  onClick={() => onFontSizeChange(sizeId)}
                >
                  {label}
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
      ) : module === 'calendar' ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <CalendarMobileView api={api} scope={scope} />
        </Suspense>
      ) : module === 'accounting' ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <AccountingMobileView api={api} scope={scope} currency={currency} />
        </Suspense>
      ) : module === 'work' ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <WorkMobileView api={api} scope={scope} />
        </Suspense>
      ) : module === 'people' ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <PeopleMobileView api={api} scope={scope} />
        </Suspense>
      ) : module === 'documents' ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <DocumentsMobileView api={api} scope={scope} />
        </Suspense>
      ) : module === 'commerce' ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <CommerceMobileView api={api} scope={scope} currency={currency} environment={environment} />
        </Suspense>
      ) : module === 'procurement' ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <ProcurementMobileView api={api} scope={scope} currency={currency} />
        </Suspense>
      ) : module === 'website' ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <WebsiteMobileView api={api} scope={scope} />
        </Suspense>
      ) : module === 'business_id' ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <PassportMobileView api={api} scope={scope} />
        </Suspense>
      ) : PLATFORM_SERVICE_MODULES.has(module) ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <PlatformServiceMobileView
            service={module as PlatformServiceModule}
            api={api}
            scope={scope}
            currency={currency}
          />
        </Suspense>
      ) : isDedicated ? (
        <Suspense fallback={moduleSuspenseFallback}>
          <SmartExtendedAppView module={module} api={api} scope={scope} currency={currency} />
        </Suspense>
      ) : loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : module === 'database' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="m-kpi-grid">
            <div className="m-kpi-tile">
              <span className="m-kpi-label">Isolation mode</span>
              <span className="m-kpi-val" style={{ fontSize: 14 }}>
                {data?.isolation_mode === 'dedicated_postgres'
                  ? 'Dedicated Neon'
                  : data?.isolation_mode === 'shared_neon_rls'
                    ? 'Neon RLS'
                    : 'Local SQLite'}
              </span>
            </div>
            <div className="m-kpi-tile">
              <span className="m-kpi-label">DB Alias</span>
              <span className="m-kpi-val mono" style={{ fontSize: 13 }}>
                {data?.db_alias || 'workspace'}
              </span>
            </div>
            <div className="m-kpi-tile">
              <span className="m-kpi-label">Total records</span>
              <span className="m-kpi-val">
                {data?.counts
                  ? Object.values(data.counts).reduce<number>((sum, n) => sum + Number(n || 0), 0)
                  : 0}
              </span>
            </div>
            <div className="m-kpi-tile">
              <span className="m-kpi-label">Snapshots</span>
              <span className="m-kpi-val">{(data?.snapshots || []).length}</span>
            </div>
          </div>

          <div className="m-btn-row">
            <button
              type="button"
              className="m-btn m-btn-primary m-btn-sm"
              disabled={busy}
              onClick={() => void createDbSnapshot()}
            >
              Create Snapshot
            </button>
            <button
              type="button"
              className="m-btn m-btn-secondary m-btn-sm"
              disabled={busy}
              onClick={() => void downloadDbBackup()}
            >
              Export JSON Backup
            </button>
            {environment === 'sandbox' && (
              <button
                type="button"
                className="m-btn m-btn-danger m-btn-sm"
                disabled={busy}
                onClick={() => void resetSandboxDb()}
              >
                Reset Sandbox
              </button>
            )}
          </div>

          {data?.counts && (
            <section className="m-section">
              <h3 className="m-section-title">Workspace storage telemetry</h3>
              <div className="m-kv-list">
                {Object.entries(data.counts).map(([tbl, count]) => (
                  <div key={tbl} className="m-kv-row">
                    <span className="m-kv-label">{tbl.replaceAll('_', ' ')}</span>
                    <span className="m-kv-value">{String(count)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="m-section">
            <h3 className="m-section-title">Snapshots</h3>
            {(data?.snapshots || []).length === 0 ? (
              <div className="m-empty">No snapshots taken yet.</div>
            ) : (
              <div className="m-flat-list">
                {(data?.snapshots || []).map((snap: any) => (
                  <div key={snap.id} className="m-flat-row">
                    <div className="m-row-main">
                      <div className="m-row-title">{snap.label || 'Snapshot'}</div>
                      <div className="m-row-sub">
                        {snap.record_count ?? snap.total_rows ?? 0} rows · {formatShortDate(snap.created_at)}
                      </div>
                    </div>
                    <StatusPill status="active" label="Saved" />
                  </div>
                ))}
              </div>
            )}
          </section>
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
                    <div className="m-row-sub">{r.description || r.template || r.event_type || 'Workflow rule'}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="m-btn m-btn-ghost m-btn-sm"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setError('');
                        try {
                          await api(`/automations/${r.id}`, 'PATCH', {
                            enabled: r.enabled === false,
                          });
                          setNotice(r.enabled === false ? 'Rule enabled.' : 'Rule paused.');
                          setRevision((n) => n + 1);
                        } catch (err) {
                          setError((err as Error).message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {r.enabled === false ? 'Resume' : 'Pause'}
                    </button>
                    <StatusPill status={r.enabled === false ? 'paused' : 'active'} />
                  </div>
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
                <button
                  key={n.id}
                  type="button"
                  className="m-flat-row"
                  onClick={async () => {
                    if (!n.read_at) {
                      await api(`/notifications/${n.id}/read`, 'POST', {}).catch(() => {});
                      setRevision((r) => r + 1);
                    }
                  }}
                >
                  <div className="m-row-main">
                    <div className="m-row-title">{n.title || n.subject || 'Alert'}</div>
                    <div className="m-row-sub" style={{ whiteSpace: 'normal' }}>
                      {n.body || n.message || formatShortDate(n.created_at)}
                    </div>
                  </div>
                  {!n.read_at && <StatusPill status="new" label="Unread" />}
                </button>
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
                  onClick={() => void toggleService(svc, active)}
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
                <div className="m-row-title">
                  {m.display_name || m.name || m.email || m.username || 'Member'}
                </div>
                <div className="m-row-sub">
                  {m.username ? `@${m.username}` : ''}{m.username && m.email ? ' · ' : ''}{m.email || ''}
                </div>
              </div>
              <StatusPill status="active" label={m.role || 'member'} />
            </div>
          ))}
        </div>
      ) : null}

      {/* Module Create Sheets */}
      <BottomSheet
        open={createOpen}
        title={module === 'expenses' ? 'Record Expense' : 'Invite Team Member'}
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
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              {busy ? 'Saving…' : 'Save Expense'}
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
            <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
              {busy ? 'Sending…' : 'Send Invite'}
            </button>
          </form>
        )}
      </BottomSheet>
    </>
  );
}
