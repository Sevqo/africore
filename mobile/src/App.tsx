import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Bot,
  ChevronDown,
  Grid2x2,
  Home,
  MessageSquare,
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
import { useFontSize } from './lib/font-size';
import { AuthScreen } from './auth/AuthScreen';
import { WorkspaceHub } from './auth/WorkspaceHub';
import { BrandLogo, BrandMark } from './components/BrandLogo';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import { HomeTab, type QuickActionTarget } from './tabs/HomeTab';
import { ChatTab } from './tabs/ChatTab';
import { OrdersTab, type OrdersSegment } from './tabs/OrdersTab';
import { CatalogTab, type CatalogSegment } from './tabs/CatalogTab';
import { AgentTab } from './tabs/AgentTab';
import { AppsTab, type ModuleView } from './tabs/AppsTab';
import { FocusedMobileWorkspace } from './tabs/FocusedMobileWorkspace';

type BusinessTab = 'home' | 'chat' | 'orders' | 'catalog' | 'agent' | 'apps';

export function App() {
  const route = useMobileRoute();
  const theme = useTheme();
  const fontSize = useFontSize();
  const path = route.path;

  useEffect(() => {
    if (path === '/demo') {
      startDemo();
      navigateMobile('/app', true);
    }
  }, [path]);

  if (path === '/demo') {
    return (
      <main className="m-auth-page" role="status">
        <BrandLogo />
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

  return (
    <AuthenticatedMobileApp
      routePath={path === '/' ? '/app' : path}
      theme={theme}
      fontSize={fontSize}
    />
  );
}

function AuthenticatedMobileApp({
  routePath,
  theme,
  fontSize,
}: {
  routePath: string;
  theme: ReturnType<typeof useTheme>;
  fontSize: ReturnType<typeof useFontSize>;
}) {
  const [account, setAccount] = useState<any>(null);
  const [demoOrg, setDemoOrg] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const [environment, setEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [currency, setCurrency] = useState('KES');
  const [tab, setTab] = useState<BusinessTab>('home');
  const [prevTab, setPrevTab] = useState<Exclude<BusinessTab, 'agent'>>('home');
  const [ordersSegment, setOrdersSegment] = useState<OrdersSegment>('orders');
  const [ordersStatusFilter, setOrdersStatusFilter] = useState<string>('all');
  const [catalogSegment, setCatalogSegment] = useState<CatalogSegment>('products');
  const [activeModule, setActiveModule] = useState<ModuleView>(null);
  const [inChatChannel, setInChatChannel] = useState(false);
  const [autoCreateOrder, setAutoCreateOrder] = useState<'order' | 'invoice' | null>(null);
  const [autoCreateCustomer, setAutoCreateCustomer] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [focusedNotifTick, setFocusedNotifTick] = useState(0);

  // Account-synced workspace apps preloaded at the shell level
  const [workspaceApps, setWorkspaceApps] = useState<any[] | null>(null);
  const [appsError, setAppsError] = useState('');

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
            workspace: org ? { ...org, kind: 'business', role: 'owner' } : null,
            workspaces: org ? [{ ...org, kind: 'business', role: 'owner' }] : [],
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

  // Support browser Back button inside mobile tabs/modules
  useEffect(() => {
    const onPopState = (ev: PopStateEvent) => {
      const state = ev.state as { mobileTab?: BusinessTab; mobileModule?: ModuleView } | null;
      if (state && state.mobileTab) {
        setTab(state.mobileTab);
        setActiveModule(state.mobileModule ?? null);
      } else if (activeModule) {
        setActiveModule(null);
      } else if (tab !== 'home') {
        setTab('home');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [activeModule, tab]);

  const workspace = useMemo(() => {
    if (demo) return demoOrg ? { ...demoOrg, kind: 'business', role: 'owner' } : account?.workspace;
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

  // Preload account-synced apps immediately so Apps tab opens in 0ms with real install status
  const refreshApps = useCallback(() => {
    if (!orgApi || workspace?.kind !== 'business') return;
    setAppsError('');
    if (demo) {
      setWorkspaceApps(
        appCatalog
          .filter((a) => a.kinds.includes('business'))
          .map((a) => ({ ...a, installation: { status: 'installed' } })),
      );
      return;
    }
    orgApi('/apps')
      .then((res) => {
        setWorkspaceApps(Array.isArray(res?.apps) ? res.apps : []);
      })
      .catch((err) => {
        setAppsError((err as Error).message || 'Unable to sync installed apps.');
      });
  }, [orgApi, workspace?.kind, demo]);

  useEffect(() => {
    setWorkspaceApps(null);
    refreshApps();
  }, [scope, refreshApps]);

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

  const pushNavState = useCallback((nextTab: BusinessTab, nextModule: ModuleView) => {
    try {
      window.history.pushState(
        { mobileTab: nextTab, mobileModule: nextModule },
        '',
        window.location.pathname + window.location.search,
      );
    } catch {
      // ignore restricted history environments
    }
  }, []);

  function openTab(next: BusinessTab) {
    if (next !== 'agent') setPrevTab(next);
    const nextMod = next !== 'apps' ? null : activeModule;
    if (next !== 'apps') setActiveModule(null);
    if (next !== tab) pushNavState(next, nextMod);
    setTab(next);
  }

  function selectModule(mod: ModuleView) {
    if (mod !== activeModule) pushNavState('apps', mod);
    setActiveModule(mod);
  }

  const commandItems = useMemo<CommandItem[]>(() => {
    const quick: CommandItem[] = [
      {
        id: 'act-invoice',
        label: 'New Invoice',
        sub: 'Create and issue a customer invoice',
        category: 'Action',
        icon: 'invoicing',
        action: () => {
          openTab('orders');
          setOrdersSegment('invoices');
          setOrdersStatusFilter('all');
          setAutoCreateOrder('invoice');
        },
      },
      {
        id: 'act-pay',
        label: 'AfriCore Pay Orchestrator',
        sub: 'Stripe, Paystack, M-Pesa, links, routing & refunds',
        category: 'Action',
        icon: 'finance',
        action: () => {
          openTab('orders');
          setOrdersSegment('payments');
        },
      },
      {
        id: 'act-pos',
        label: 'Open POS Counter',
        sub: 'Fast touch counter sales & receipts',
        category: 'Action',
        icon: 'pos',
        action: () => {
          openTab('orders');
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
          openTab('orders');
          setOrdersSegment('orders');
          setOrdersStatusFilter('all');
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
          openTab('catalog');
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
          openTab('apps');
          selectModule('expenses');
        },
      },
      {
        id: 'act-chat',
        label: 'Team Chat & Channels',
        sub: 'Message teammates, DMs, or tag @agent',
        category: 'Action',
        icon: 'work',
        action: () => openTab('chat'),
      },
      {
        id: 'act-database',
        label: 'Database Manager',
        sub: 'Neon isolation, backups, clone & sandbox reset',
        category: 'System',
        icon: 'settings',
        action: () => {
          openTab('apps');
          selectModule('database');
        },
      },
      {
        id: 'act-agent',
        label: 'Ask AfriCore AI Agent',
        sub: 'Query financials, stock, or approve tasks',
        category: 'AI',
        icon: 'agent',
        action: () => openTab('agent'),
      },
      {
        id: 'act-settings',
        label: 'Settings & Desktop View',
        sub: 'Theme, account, or switch to desktop',
        category: 'System',
        icon: 'settings',
        action: () => {
          openTab('apps');
          selectModule('settings');
        },
      },
    ];

    const sourceApps = workspaceApps || appCatalog;
    const appEntries: CommandItem[] = sourceApps.map((app: any) => ({
      id: 'app-' + app.id,
      label: String(app.name || app.id).replace(/^AfriCore\s+/, ''),
      sub: app.description || '',
      category: app.installation?.status === 'installed' ? 'Installed' : 'App',
      icon: app.id,
      action: () => {
        if (app.id === 'pos') {
          openTab('orders');
          setOrdersSegment('pos');
        } else if (app.id === 'sales') {
          openTab('orders');
          setOrdersSegment('orders');
        } else if (app.id === 'finance') {
          openTab('orders');
          setOrdersSegment('invoices');
        } else if (app.id === 'crm') {
          openTab('catalog');
          setCatalogSegment('crm');
        } else if (app.id === 'inventory') {
          openTab('catalog');
          setCatalogSegment('inventory');
        } else {
          openTab('apps');
          selectModule(app.id as ModuleView);
        }
      },
    }));

    return [...quick, ...appEntries];
  }, [workspaceApps]);

  async function handleSignOut() {
    await managedSignOut();
    window.location.replace('/login');
  }

  function handleQuickAction(target: QuickActionTarget) {
    if (target === 'new-invoice') {
      openTab('orders');
      setOrdersSegment('invoices');
      setOrdersStatusFilter('all');
      setAutoCreateOrder('invoice');
    } else if (target === 'new-order') {
      openTab('orders');
      setOrdersSegment('orders');
      setOrdersStatusFilter('all');
      setAutoCreateOrder('order');
    } else if (target === 'pos') {
      openTab('orders');
      setOrdersSegment('pos');
    } else if (target === 'payments') {
      openTab('orders');
      setOrdersSegment('payments');
    } else if (target === 'orders') {
      openTab('orders');
      setOrdersSegment('orders');
      setOrdersStatusFilter('all');
    } else if (target === 'invoices') {
      openTab('orders');
      setOrdersSegment('invoices');
      setOrdersStatusFilter('all');
    } else if (target === 'overdue') {
      openTab('orders');
      setOrdersSegment('invoices');
      setOrdersStatusFilter('overdue');
    } else if (target === 'new-customer') {
      openTab('catalog');
      setCatalogSegment('customers');
      setAutoCreateCustomer(true);
    } else if (target === 'inventory') {
      openTab('catalog');
      setCatalogSegment('inventory');
    } else if (target === 'agent') {
      openTab('agent');
    } else if (target === 'new-expense') {
      openTab('apps');
      selectModule('expenses');
    } else if (target === 'approvals') {
      openTab('apps');
      selectModule('automations');
    } else if (target === 'notifications') {
      openTab('apps');
      selectModule('notifications');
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
  const wsRole = workspace.role
    ? String(workspace.role)[0].toUpperCase() + String(workspace.role).slice(1).replaceAll('_', ' ')
    : workspace.kind === 'personal'
      ? 'Personal'
      : 'Business';
  const userEmail = account?.user?.email || '';

  return (
    <div className="m-shell">
      {/* Top Bar: Clean Workspace Pill + Unified Glass Action Capsule */}
      <header className="m-topbar">
        <button
          type="button"
          className="m-ws-pill"
          onClick={() => navigateMobile('/app/workspaces')}
          aria-label="Switch workspace"
        >
          <BrandMark size={24} />
          <span className="m-ws-meta">
            <span className="m-ws-name">{wsName}</span>
            <span className="m-ws-sub">
              {demo ? 'Interactive Demo' : `${wsRole} · ${environment}`}
            </span>
          </span>
          <ChevronDown size={13} color="var(--fg-muted)" />
        </button>

        <div className="m-glass-cluster" role="group" aria-label="Workspace tools">
          {workspace.kind === 'business' && (
            <button
              type="button"
              className="m-cluster-btn"
              aria-label="Quick search"
              onClick={() => setCommandOpen(true)}
            >
              <Search size={16} />
            </button>
          )}
          <button
            type="button"
            className="m-cluster-btn"
            aria-label="Notifications"
            onClick={() => {
              if (workspace.kind === 'business') {
                openTab('apps');
                selectModule('notifications');
              } else {
                setFocusedNotifTick((n) => n + 1);
              }
            }}
          >
            <Bell size={16} />
            {unreadCount > 0 && (
              <span className="m-badge-dot">{unreadCount > 9 ? '9+' : unreadCount}</span>
            )}
          </button>
          <button
            type="button"
            className="m-cluster-btn"
            aria-label="Toggle dark or light mode"
            onClick={theme.toggle}
          >
            {theme.resolved === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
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
          fontSize={fontSize.size}
          onFontSizeChange={fontSize.setSize}
          onSignOut={handleSignOut}
          onOpenWorkspaces={() => navigateMobile('/app/workspaces')}
          userEmail={userEmail}
          openNotificationsTick={focusedNotifTick}
        />
      ) : (
        orgApi && (
          <>
            <main className={`m-main${tab === 'agent' || (tab === 'chat' && inChatChannel) ? ' is-agent' : ''}`}>
              {tab === 'home' && (
                <HomeTab
                  api={orgApi}
                  scope={scope}
                  currency={currency}
                  onCurrencyChange={setCurrency}
                  onNavigateAction={handleQuickAction}
                />
              )}

              {tab === 'chat' && (
                <ChatTab
                  api={orgApi}
                  scope={scope}
                  currency={currency}
                  onChannelModeChange={setInChatChannel}
                />
              )}

              {tab === 'orders' && (
                <OrdersTab
                  api={orgApi}
                  scope={scope}
                  currency={currency}
                  initialSegment={ordersSegment}
                  initialStatusFilter={ordersStatusFilter}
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
                  workspaceName={wsName}
                  onBack={() => openTab(prevTab)}
                  onOpenChat={() => openTab('chat')}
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
                  fontSize={fontSize.size}
                  onFontSizeChange={fontSize.setSize}
                  workspaceApps={workspaceApps}
                  appsError={appsError}
                  onRefreshApps={refreshApps}
                  activeModule={activeModule}
                  onSelectModule={selectModule}
                  onOpenCoreTab={(targetTab, sub) => {
                    setActiveModule(null);
                    openTab(targetTab);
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

            {/* Labeled Floating Glass Dock: Home · Chat · Orders · Catalog · Apps + Detached AI FAB */}
            {tab !== 'agent' && !(tab === 'chat' && inChatChannel) && (
              <>
                <div className="m-dock-fade" aria-hidden="true" />
                <div className="m-dock-wrap">
                  <nav className="m-dock-pill cols-5" aria-label="Primary navigation">
                    {(
                      [
                        ['home', 'Home', Home],
                        ['chat', 'Chat', MessageSquare],
                        ['orders', 'Orders', ShoppingBag],
                        ['catalog', 'Catalog', Package],
                        ['apps', 'Apps', Grid2x2],
                      ] as [Exclude<BusinessTab, 'agent'>, string, typeof Home][]
                    ).map(([id, label, IconComp]) => {
                      const isActive = tab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`m-dock-btn${isActive ? ' is-active' : ''}`}
                          aria-label={label}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => openTab(id)}
                        >
                          <IconComp size={17} strokeWidth={isActive ? 2.2 : 1.75} />
                          <span className="m-dock-label">{label}</span>
                        </button>
                      );
                    })}
                  </nav>

                  <button
                    type="button"
                    className="m-dock-fab"
                    aria-label="Open AfriCore AI Agent"
                    onClick={() => openTab('agent')}
                  >
                    <Bot size={18} strokeWidth={1.9} />
                    <span className="m-dock-label">AI</span>
                  </button>
                </div>
              </>
            )}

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
