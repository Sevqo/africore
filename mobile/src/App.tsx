import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Bot,
  ChevronDown,
  Grid2x2,
  Home,
  Moon,
  Package,
  Search,
  ShoppingBag,
  Sun,
} from 'lucide-react';
import { appCatalog } from '../../src/apps/catalog';
import { isDemo, startDemo } from '../../website/src/demo/transport';
import { api, createOrgApi, retryAccountBootstrap } from './lib/api';
import { managedSignOut } from './lib/auth';
import { navigateMobile, useMobileRoute } from './lib/router';
import { useTheme } from './lib/theme';
import { AuthScreen } from './auth/AuthScreen';
import { WorkspaceHub } from './auth/WorkspaceHub';
import { BrandLogo, BrandMark } from './components/BrandLogo';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import { HomeTab, type QuickActionTarget } from './tabs/HomeTab';
import { OrdersTab, type OrdersSegment } from './tabs/OrdersTab';
import { CatalogTab, type CatalogSegment } from './tabs/CatalogTab';
import { AgentTab } from './tabs/AgentTab';
import { AppsTab, type ModuleView } from './tabs/AppsTab';
import { FocusedMobileWorkspace } from './tabs/FocusedMobileWorkspace';

type BusinessTab = 'home' | 'orders' | 'catalog' | 'agent' | 'apps';

export function App() {
  const route = useMobileRoute();
  const theme = useTheme();
  const path = route.path;

  // Handle /demo shortcut cleanly
  useEffect(() => {
    if (path === '/demo') {
      startDemo();
      navigateMobile('/app', true);
    }
  }, [path]);

  if (path === '/demo') {
    return (
      <main className="m-auth-page" role="status">
        <p style={{ color: 'var(--fg-secondary)' }}>Launching sandbox demo…</p>
      </main>
    );
  }

  if (path === '/login' || path === '/signin') {
    window.location.replace('/login' + route.search);
    return (
      <main className="m-auth-page" role="status">
        <BrandLogo />
        <p style={{ color: 'var(--fg-secondary)' }}>Opening sign-in…</p>
      </main>
    );
  }
  if (path === '/get-started' || path === '/signup') {
    window.location.replace('/get-started' + route.search);
    return (
      <main className="m-auth-page" role="status">
        <BrandLogo />
        <p style={{ color: 'var(--fg-secondary)' }}>Opening account setup…</p>
      </main>
    );
  }
  if (path.startsWith('/sign-up/')) {
    window.location.replace(path + route.search);
    return null;
  }
  if (path === '/forgot-password' || path === '/recover') {
    return <AuthScreen mode="recover" />;
  }
  if (path === '/verify') {
    return <AuthScreen mode="verify" />;
  }
  if (path === '/reset') {
    return <AuthScreen mode="reset" />;
  }

  return <AuthenticatedMobileApp routePath={path === '/' ? '/app' : path} theme={theme} />;
}

function AuthenticatedMobileApp({
  routePath,
  theme,
}: {
  routePath: string;
  theme: ReturnType<typeof useTheme>;
}) {
  const [account, setAccount] = useState<any>(null);
  const [demoOrg, setDemoOrg] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const [environment, setEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [currency, setCurrency] = useState('KES');
  const [tab, setTab] = useState<BusinessTab>('home');
  const [ordersSegment, setOrdersSegment] = useState<OrdersSegment>('orders');
  const [catalogSegment, setCatalogSegment] = useState<CatalogSegment>('products');
  const [activeModule, setActiveModule] = useState<ModuleView>(null);
  const [autoCreateOrder, setAutoCreateOrder] = useState<'order' | 'invoice' | null>(null);
  const [autoCreateCustomer, setAutoCreateCustomer] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const demo = isDemo();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');

    if (demo) {
      Promise.all([api('/api/auth/me'), api('/api/v1/organizations')])
        .then(([me, orgs]) => {
          if (!alive) return;
          const org = orgs?.data?.[0];
          setDemoOrg(org);
          setAccount({
            user: me,
            workspace: org ? { ...org, kind: 'business' } : null,
            workspaces: org ? [{ ...org, kind: 'business' }] : [],
          });
          if (org?.currency) setCurrency(org.currency);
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
    }

    const controller = new AbortController();
    retryAccountBootstrap(() => api('/api/auth/account'), controller.signal)
      .then((acc) => {
        if (!alive) return;
        setAccount(acc);
        const ws = acc?.workspace || acc?.workspaces?.[0];
        if (ws?.currency) setCurrency(ws.currency);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        if (err?.status === 401) {
          window.location.replace('/login');
          return;
        }
        setError((err as Error).message || 'Could not load your account.');
        setLoading(false);
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [demo, reloadTick]);

  useEffect(() => {
    const onAccessChanged = () => {
      if (!isDemo()) window.location.replace('/login');
    };
    window.addEventListener('africore:access-changed', onAccessChanged);
    return () => window.removeEventListener('africore:access-changed', onAccessChanged);
  }, []);

  // Resolve target workspace from URL or account default
  const workspace = useMemo(() => {
    if (demo) return demoOrg ? { ...demoOrg, kind: 'business' } : account?.workspace;
    const list: any[] = account?.workspaces || [];
    if (routePath.startsWith('/app/business/')) {
      const id = routePath.split('/')[3];
      return list.find((w) => w.kind === 'business' && w.id === id) || account?.workspace || list[0];
    }
    if (routePath === '/app/personal') {
      return list.find((w) => w.kind === 'personal') || account?.workspace || list[0];
    }
    if (routePath === '/app/developer') {
      return list.find((w) => w.kind === 'developer') || account?.workspace || list[0];
    }
    return account?.workspace || list[0] || null;
  }, [account, demo, demoOrg, routePath]);

  const orgApi = useMemo(
    () => (workspace?.id ? createOrgApi(workspace.id, environment) : null),
    [workspace?.id, environment],
  );
  const scope = `${workspace?.id || ''}\0${environment}\0${demo ? 'demo' : 'live'}`;

  // Poll unread notifications lightly
  useEffect(() => {
    if (!orgApi) return;
    let alive = true;
    const loadUnread = () => {
      orgApi('/notifications/summary')
        .then((r) => {
          if (alive) setUnreadCount(Number(r?.unread || 0));
        })
        .catch(() => {
          // ignore
        });
    };
    loadUnread();
    const id = window.setInterval(loadUnread, 45_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [orgApi, scope]);

  const commandItems = useMemo<CommandItem[]>(() => {
    const quick: CommandItem[] = [
      {
        id: 'act-invoice',
        label: 'New Invoice',
        sub: 'Create and issue a customer invoice',
        category: 'Action',
        icon: 'invoicing',
        action: () => {
          setTab('orders');
          setOrdersSegment('invoices');
          setAutoCreateOrder('invoice');
        },
      },
      {
        id: 'act-pos',
        label: 'Open POS Counter',
        sub: 'Fast touch counter sales & receipts',
        category: 'Action',
        icon: 'pos',
        action: () => {
          setTab('orders');
          setOrdersSegment('pos');
        },
      },
      {
        id: 'act-order',
        label: 'New Customer Order',
        sub: 'Record a sales order',
        category: 'Action',
        icon: 'orders',
        action: () => {
          setTab('orders');
          setOrdersSegment('orders');
          setAutoCreateOrder('order');
        },
      },
      {
        id: 'act-customer',
        label: 'Add Customer',
        sub: 'Save a new contact or company',
        category: 'Action',
        icon: 'crm',
        action: () => {
          setTab('catalog');
          setCatalogSegment('customers');
          setAutoCreateCustomer(true);
        },
      },
      {
        id: 'act-expense',
        label: 'Log Expense',
        sub: 'Record a business cost',
        category: 'Action',
        icon: 'accounting',
        action: () => {
          setTab('apps');
          setActiveModule('expenses');
        },
      },
      {
        id: 'act-agent',
        label: 'Ask AfriCore AI Agent',
        sub: 'Query financials, stock, or approve tasks',
        category: 'AI',
        icon: 'agent',
        action: () => setTab('agent'),
      },
      {
        id: 'act-settings',
        label: 'Settings & Desktop View',
        sub: 'Theme, environment, or switch to desktop',
        category: 'System',
        icon: 'settings',
        action: () => {
          setTab('apps');
          setActiveModule('settings');
        },
      },
    ];

    const appEntries: CommandItem[] = appCatalog.map((app) => ({
      id: 'app-' + app.id,
      label: app.name.replace(/^AfriCore\s+/, ''),
      sub: app.description,
      category: 'App',
      icon: app.id,
      action: () => {
        if (app.id === 'pos') {
          setTab('orders');
          setOrdersSegment('pos');
        } else if (app.id === 'sales') {
          setTab('orders');
          setOrdersSegment('orders');
        } else if (app.id === 'finance') {
          setTab('orders');
          setOrdersSegment('invoices');
        } else if (app.id === 'crm') {
          setTab('catalog');
          setCatalogSegment('crm');
        } else if (app.id === 'inventory') {
          setTab('catalog');
          setCatalogSegment('inventory');
        } else {
          setTab('apps');
          setActiveModule(app.id as ModuleView);
        }
      },
    }));

    return [...quick, ...appEntries];
  }, []);

  async function handleSignOut() {
    await managedSignOut();
    window.location.replace('/login');
  }

  function handleQuickAction(target: QuickActionTarget) {
    if (target === 'new-invoice') {
      setTab('orders');
      setOrdersSegment('invoices');
      setAutoCreateOrder('invoice');
    } else if (target === 'new-order') {
      setTab('orders');
      setOrdersSegment('orders');
      setAutoCreateOrder('order');
    } else if (target === 'pos') {
      setTab('orders');
      setOrdersSegment('pos');
    } else if (target === 'orders') {
      setTab('orders');
      setOrdersSegment('orders');
    } else if (target === 'invoices' || target === 'overdue') {
      setTab('orders');
      setOrdersSegment('invoices');
    } else if (target === 'new-customer') {
      setTab('catalog');
      setCatalogSegment('customers');
      setAutoCreateCustomer(true);
    } else if (target === 'inventory') {
      setTab('catalog');
      setCatalogSegment('inventory');
    } else if (target === 'agent') {
      setTab('agent');
    } else if (target === 'new-expense') {
      setTab('apps');
      setActiveModule('expenses');
    } else if (target === 'approvals') {
      setTab('apps');
      setActiveModule('automations');
    } else if (target === 'notifications') {
      setTab('apps');
      setActiveModule('notifications');
    }
  }

  if (loading) {
    return (
      <main className="m-auth-page" role="status">
        <BrandLogo />
        <div className="m-skeleton" />
        <div className="m-skeleton" />
        <div className="m-skeleton" />
      </main>
    );
  }

  if (error) {
    return (
      <main className="m-auth-page">
        <BrandLogo />
        <div className="m-alert is-error" role="alert">
          {error}
        </div>
        <button
          type="button"
          className="m-btn m-btn-primary m-btn-block"
          onClick={() => setReloadTick((n) => n + 1)}
        >
          Retry
        </button>
        <button
          type="button"
          className="m-btn m-btn-secondary m-btn-block"
          onClick={() => window.location.replace('/login')}
        >
          Go to Sign in
        </button>
      </main>
    );
  }

  if (routePath === '/app/workspaces' || !workspace) {
    return (
      <WorkspaceHub
        account={account}
        onReloadAccount={() => setReloadTick((n) => n + 1)}
      />
    );
  }

  const wsName = workspace.name || (workspace.kind === 'personal' ? 'Personal' : 'Workspace');
  const userEmail = account?.user?.email || '';

  return (
    <div className="m-shell">
      {/* T3 Code Inspired Top Bar */}
      <header className="m-topbar">
        <button
          type="button"
          className="m-ws-pill"
          onClick={() => navigateMobile('/app/workspaces')}
          aria-label="Switch workspace"
        >
          <BrandMark size={26} />
          <span className="m-ws-meta">
            <span className="m-ws-name">{wsName}</span>
            <span className="m-ws-sub">
              <span className={`m-env-dot${environment === 'production' ? ' is-prod' : ''}`} />
              {demo ? 'Demo · Sandbox' : environment}
            </span>
          </span>
          <ChevronDown size={14} color="var(--fg-muted)" />
        </button>

        <div className="m-topbar-actions">
          {workspace.kind === 'business' && (
            <button
              type="button"
              className="m-icon-btn"
              aria-label="Quick search"
              onClick={() => setCommandOpen(true)}
            >
              <Search size={17} />
            </button>
          )}
          <button
            type="button"
            className="m-icon-btn"
            aria-label="Notifications"
            onClick={() => {
              setTab('apps');
              setActiveModule('notifications');
            }}
          >
            <Bell size={17} />
            {unreadCount > 0 && (
              <span className="m-badge-dot">{unreadCount > 9 ? '9+' : unreadCount}</span>
            )}
          </button>
          <button
            type="button"
            className="m-icon-btn"
            aria-label="Toggle dark or light mode"
            onClick={theme.toggle}
          >
            {theme.resolved === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </header>

      {workspace.kind !== 'business' && orgApi ? (
        <FocusedMobileWorkspace
          workspace={workspace}
          api={orgApi}
          scope={scope}
          currency={currency}
          environment={environment}
          onEnvironmentChange={setEnvironment}
          themeMode={theme.mode}
          onThemeChange={theme.setMode}
          onSignOut={handleSignOut}
          onOpenWorkspaces={() => navigateMobile('/app/workspaces')}
          userEmail={userEmail}
        />
      ) : (
        orgApi && (
          <>
            <main className={`m-main${tab === 'agent' ? ' is-agent' : ''}`}>
              {tab === 'home' && (
                <HomeTab
                  api={orgApi}
                  scope={scope}
                  currency={currency}
                  onCurrencyChange={setCurrency}
                  onNavigateAction={handleQuickAction}
                  unreadCount={unreadCount}
                />
              )}

              {tab === 'orders' && (
                <OrdersTab
                  api={orgApi}
                  scope={scope}
                  currency={currency}
                  initialSegment={ordersSegment}
                  autoOpenCreate={autoCreateOrder}
                  onClearAutoCreate={() => setAutoCreateOrder(null)}
                />
              )}

              {tab === 'catalog' && (
                <CatalogTab
                  api={orgApi}
                  scope={scope}
                  currency={currency}
                  initialSegment={catalogSegment}
                  autoOpenCustomer={autoCreateCustomer}
                  onClearAutoCustomer={() => setAutoCreateCustomer(false)}
                />
              )}

              {tab === 'agent' && (
                <AgentTab
                  api={orgApi}
                  scope={scope}
                  currency={currency}
                  workspaceKind="business"
                />
              )}

              {tab === 'apps' && (
                <AppsTab
                  api={orgApi}
                  scope={scope}
                  currency={currency}
                  environment={environment}
                  onEnvironmentChange={setEnvironment}
                  themeMode={theme.mode}
                  onThemeChange={theme.setMode}
                  activeModule={activeModule}
                  onSelectModule={setActiveModule}
                  onOpenCoreTab={(targetTab, sub) => {
                    setActiveModule(null);
                    setTab(targetTab);
                    if (targetTab === 'orders' && sub) setOrdersSegment(sub as OrdersSegment);
                    if (targetTab === 'catalog' && sub) setCatalogSegment(sub as CatalogSegment);
                  }}
                  onSignOut={handleSignOut}
                  onOpenWorkspaces={() => navigateMobile('/app/workspaces')}
                  workspaceName={wsName}
                  userEmail={userEmail}
                />
              )}
            </main>

            {/* Shopify × T3 Code Bottom Tab Bar */}
            <nav className="m-tabbar" aria-label="Primary mobile navigation">
              {(
                [
                  ['home', 'Home', Home],
                  ['orders', 'Orders', ShoppingBag],
                  ['catalog', 'Catalog', Package],
                  ['agent', 'Agent', Bot],
                  ['apps', 'Apps', Grid2x2],
                ] as [BusinessTab, string, typeof Home][]
              ).map(([id, label, IconComp]) => (
                <button
                  key={id}
                  type="button"
                  className={`m-tab-btn${tab === id ? ' is-active' : ''}${id === 'agent' ? ' is-agent' : ''}`}
                  aria-current={tab === id ? 'page' : undefined}
                  onClick={() => {
                    setTab(id);
                    if (id !== 'apps') setActiveModule(null);
                  }}
                >
                  <span className="m-tab-icon-wrap">
                    <IconComp size={19} />
                  </span>
                  <span>{label}</span>
                </button>
              ))}
            </nav>

            <CommandPalette
              open={commandOpen}
              onClose={() => setCommandOpen(false)}
              items={commandItems}
            />
          </>
        )
      )}
    </div>
  );
}
