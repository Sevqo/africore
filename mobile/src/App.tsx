import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Bot,
  Briefcase,
  Check,
  ChevronDown,
  Code2,
  Grid2x2,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  Moon,
  Search,
  ShoppingBag,
  Sun,
  User,
} from 'lucide-react';
import { appCatalog } from '../../src/apps/catalog';
import { isDemo, startDemo } from '../../website/src/demo/transport';
import { api, clearMobileQueryCache, createOrgApi, retryAccountBootstrap } from './lib/api';
import { managedSignOut } from './lib/auth';
import { navigateMobile, useMobileRoute } from './lib/router';
import { useTheme } from './lib/theme';
import { useFontSize } from './lib/font-size';
import { AuthScreen } from './auth/AuthScreen';
import { WorkspaceHub } from './auth/WorkspaceHub';
import { BrandLogo } from './components/BrandLogo';
import { BottomSheet } from './components/BottomSheet';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import { AppLauncherSheet } from './components/AppLauncherSheet';
import {
  DesktopSidebarDrawer,
  type SidebarDestination,
} from './components/DesktopSidebarDrawer';
import { HomeTab, type QuickActionTarget } from './tabs/HomeTab';
import type { OrdersSegment } from './tabs/OrdersTab';
import type { CatalogSegment } from './tabs/CatalogTab';
import type { ModuleView } from './tabs/AppsTab';

const ChatTab = lazy(() => import('./tabs/ChatTab').then((m) => ({ default: m.ChatTab })));
const OrdersTab = lazy(() => import('./tabs/OrdersTab').then((m) => ({ default: m.OrdersTab })));
const CatalogTab = lazy(() => import('./tabs/CatalogTab').then((m) => ({ default: m.CatalogTab })));
const AgentTab = lazy(() => import('./tabs/AgentTab').then((m) => ({ default: m.AgentTab })));
const AppsTab = lazy(() => import('./tabs/AppsTab').then((m) => ({ default: m.AppsTab })));
const FocusedMobileWorkspace = lazy(() =>
  import('./tabs/FocusedMobileWorkspace').then((m) => ({ default: m.FocusedMobileWorkspace })),
);

const mobileTabFallback = (
  <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
    <div className="m-skeleton" />
    <div className="m-skeleton" />
  </div>
);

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
        <div className="m-auth-card">
          <BrandLogo />
          <p style={{ color: 'var(--fg-secondary)', margin: 0 }}>Launching sandbox demo…</p>
        </div>
      </main>
    );
  }

  if (path === '/login' || path === '/signin') {
    window.location.replace('/login' + route.search);
    return (
      <main className="m-auth-page" role="status">
        <div className="m-auth-card">
          <BrandLogo />
          <p style={{ color: 'var(--fg-secondary)', margin: 0 }}>Opening sign-in…</p>
        </div>
      </main>
    );
  }
  if (path === '/get-started' || path === '/signup') {
    window.location.replace('/get-started' + route.search);
    return (
      <main className="m-auth-page" role="status">
        <div className="m-auth-card">
          <BrandLogo />
          <p style={{ color: 'var(--fg-secondary)', margin: 0 }}>Opening account setup…</p>
        </div>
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
  const [loadingNote, setLoadingNote] = useState('Loading your workspace…');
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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [switchingWs, setSwitchingWs] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [focusedNotifTick, setFocusedNotifTick] = useState(0);

  // Account-synced workspace apps preloaded at the shell level
  const [workspaceApps, setWorkspaceApps] = useState<any[] | null>(null);
  const [appsError, setAppsError] = useState('');

  const demo = isDemo();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadingNote('Loading your workspace…');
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
    retryAccountBootstrap(
      (sig) => api('/api/auth/account', 'GET', undefined, 'sandbox', {}, sig),
      controller.signal,
      (attempt) => {
        if (alive) {
          setLoadingNote(
            `Waking up AfriCore server (attempt ${attempt + 1} of 4)…`,
          );
        }
      },
    )
      .then((acc) => {
        if (!alive) return;
        setAccount(acc);
        const ws = acc?.workspace || acc?.workspaces?.[0];
        if (ws?.currency) setCurrency(ws.currency);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive || controller.signal.aborted) return;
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

  // Preload account-synced apps immediately so Launcher & Apps tab open in 0ms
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
  const refreshUnread = useCallback(() => {
    if (!orgApi) return;
    orgApi('/notifications/summary')
      .then((r) => {
        setUnreadCount(Number(r?.unread || 0));
      })
      .catch(() => {
        // ignore
      });
  }, [orgApi]);

  useEffect(() => {
    if (!orgApi) return;
    refreshUnread();
    const id = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        refreshUnread();
      }
    }, 45_000);
    return () => {
      window.clearInterval(id);
    };
  }, [orgApi, scope, refreshUnread]);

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

  function openAppById(appId: string) {
    if (appId === 'pos') {
      openTab('orders');
      setOrdersSegment('pos');
    } else if (appId === 'sales') {
      openTab('orders');
      setOrdersSegment('orders');
    } else if (appId === 'finance') {
      openTab('orders');
      setOrdersSegment('invoices');
    } else if (appId === 'crm') {
      openTab('catalog');
      setCatalogSegment('crm');
    } else if (appId === 'inventory') {
      openTab('catalog');
      setCatalogSegment('inventory');
    } else {
      openTab('apps');
      selectModule(appId as ModuleView);
    }
  }

  function handleSidebarNavigate(dest: SidebarDestination) {
    switch (dest) {
      case 'home':
        openTab('home');
        break;
      case 'chat':
        openTab('chat');
        break;
      case 'apps':
        setActiveModule(null);
        openTab('apps');
        break;
      case 'services':
        openTab('apps');
        selectModule('services');
        break;
      case 'pay':
        openTab('orders');
        setOrdersSegment('payments');
        break;
      case 'analytics':
        openTab('apps');
        selectModule('analytics');
        break;
      case 'automations':
        openTab('apps');
        selectModule('automations');
        break;
      case 'notifications':
        openTab('apps');
        selectModule('notifications');
        break;
      case 'invoices':
        openTab('orders');
        setOrdersSegment('invoices');
        setOrdersStatusFilter('all');
        break;
      case 'orders':
        openTab('orders');
        setOrdersSegment('orders');
        setOrdersStatusFilter('all');
        break;
      case 'pos':
        openTab('orders');
        setOrdersSegment('pos');
        break;
      case 'customers':
        openTab('catalog');
        setCatalogSegment('customers');
        break;
      case 'products':
        openTab('catalog');
        setCatalogSegment('products');
        break;
      case 'expenses':
        openTab('apps');
        selectModule('expenses');
        break;
      case 'agent':
        openTab('agent');
        break;
      case 'database':
        openTab('apps');
        selectModule('database');
        break;
      case 'team':
        openTab('apps');
        selectModule('team');
        break;
      case 'settings':
        openTab('apps');
        selectModule('settings');
        break;
    }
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
        label: 'Workspace Settings & Desktop View',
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
      action: () => openAppById(app.id),
    }));

    return [...quick, ...appEntries];
  }, [workspaceApps]);

  async function handleSignOut() {
    clearMobileQueryCache();
    await managedSignOut();
    window.location.replace('/login');
  }

  async function handleSwitchWorkspaceInline(ws: any) {
    if (switchingWs) return;
    setSwitchingWs(true);
    try {
      await api('/api/auth/account/workspace', 'POST', { workspace_id: ws.id });
      setAccountMenuOpen(false);
      navigateMobile(ws.kind === 'business' ? `/app/business/${ws.id}` : `/app/${ws.kind}`);
      setReloadTick((n) => n + 1);
    } catch {
      setAccountMenuOpen(false);
      navigateMobile('/app/workspaces');
    } finally {
      setSwitchingWs(false);
    }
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
        <div className="m-auth-card">
          <BrandLogo />
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--fg-secondary)' }}>{loadingNote}</p>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="m-auth-page">
        <div className="m-auth-card">
          <BrandLogo />
          <div>
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Workspace unavailable</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--fg-muted)' }}>
              If the backend was asleep, tapping Retry usually reconnects within a few seconds.
            </p>
          </div>
          <div className="m-alert is-error" role="alert">
            {error}
          </div>
          <button
            type="button"
            className="m-btn m-btn-primary m-btn-block"
            onClick={() => setReloadTick((n) => n + 1)}
          >
            Retry loading account
          </button>
          <button
            type="button"
            className="m-btn m-btn-secondary m-btn-block"
            onClick={() => window.location.replace('/login')}
          >
            Sign in
          </button>
        </div>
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
  const displayName = account?.profile?.display_name || userEmail.split('@')[0] || 'Account';
  const initials = displayName
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p: string) => p[0]?.toUpperCase() || '')
    .join('') || 'AC';

  const activeHeaderTitle = (() => {
    if (workspace.kind !== 'business') {
      return workspace.kind === 'personal' ? 'Personal Workspace' : 'Developer Workspace';
    }
    if (tab === 'home') return 'Home';
    if (tab === 'chat') return 'Team Chat';
    if (tab === 'agent') return 'AI Assistant';
    if (tab === 'orders') {
      if (ordersSegment === 'invoices') return 'Invoices';
      if (ordersSegment === 'payments') return 'AfriCore Pay';
      if (ordersSegment === 'pos') return 'Point of Sale';
      if (ordersSegment === 'quotations') return 'Quotations';
      return 'Orders';
    }
    if (tab === 'catalog') {
      if (catalogSegment === 'customers') return 'Customers';
      if (catalogSegment === 'inventory') return 'Inventory';
      if (catalogSegment === 'crm') return 'CRM Pipeline';
      return 'Products';
    }
    if (tab === 'apps' && activeModule) {
      const found = (workspaceApps || appCatalog).find((a: any) => a.id === activeModule);
      if (found) return String(found.name).replace(/^AfriCore\s+/, '');
      return activeModule
        .replaceAll('_', ' ')
        .replace(/\b\w/g, (m) => m.toUpperCase());
    }
    return 'Apps';
  })();

  const activeSidebarDest = (() => {
    if (tab === 'home') return 'home';
    if (tab === 'chat') return 'chat';
    if (tab === 'agent') return 'agent';
    if (tab === 'orders') {
      if (ordersSegment === 'invoices') return 'invoices';
      if (ordersSegment === 'payments') return 'pay';
      if (ordersSegment === 'pos') return 'pos';
      return 'orders';
    }
    if (tab === 'catalog') {
      if (catalogSegment === 'customers') return 'customers';
      return 'products';
    }
    if (tab === 'apps' && activeModule) return activeModule;
    return 'apps';
  })();

  const allWorkspaces: any[] = account?.workspaces || [];

  return (
    <div className="m-shell">
      {/* Desktop-Parity Sticky Flat White Top Header Bar: [☰] [⊞] Title/Workspace ... [🔍] [🔔] [Profile] */}
      <header className="m-topbar">
        <div className="m-topbar-left">
          {workspace.kind === 'business' && (
            <>
              <button
                type="button"
                className="m-header-icon-btn"
                aria-label="Open workspace navigation"
                onClick={() => setDrawerOpen(true)}
              >
                <Menu size={19} />
              </button>
              <button
                type="button"
                className="m-header-icon-btn"
                aria-label="Switch app"
                onClick={() => setLauncherOpen(true)}
              >
                <LayoutGrid size={18} />
              </button>
            </>
          )}
          <button
            type="button"
            className="m-header-context"
            onClick={() => setAccountMenuOpen(true)}
            aria-label="Workspace and account options"
          >
            <span className="m-header-title">{activeHeaderTitle}</span>
            <span className="m-header-sub">
              <span>{wsName}</span>
              <span>· {demo ? 'Demo' : environment}</span>
              <ChevronDown size={11} />
            </span>
          </button>
        </div>

        <div className="m-topbar-right">
          {workspace.kind === 'business' && (
            <button
              type="button"
              className="m-header-icon-btn"
              aria-label="Quick search"
              onClick={() => setCommandOpen(true)}
            >
              <Search size={17} />
            </button>
          )}
          <button
            type="button"
            className="m-header-icon-btn"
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
            <Bell size={17} />
            {unreadCount > 0 && (
              <span className="m-badge-dot">{unreadCount > 9 ? '9+' : unreadCount}</span>
            )}
          </button>
          <button
            type="button"
            className="m-account-btn"
            aria-label="Account menu"
            onClick={() => setAccountMenuOpen(true)}
          >
            <span className="m-avatar-circle">{initials}</span>
          </button>
        </div>
      </header>

      {workspace.kind !== 'business' && orgApi ? (
        <Suspense fallback={mobileTabFallback}>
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
        </Suspense>
      ) : (
        orgApi && (
          <>
            <main
              className={`m-main${tab === 'agent' || (tab === 'chat' && inChatChannel) ? ' is-agent' : ''}`}
            >
              {tab === 'home' && (
                <HomeTab
                  api={orgApi}
                  scope={scope}
                  currency={currency}
                  workspaceName={wsName}
                  environment={environment}
                  onCurrencyChange={setCurrency}
                  onNavigateAction={handleQuickAction}
                  onOpenLauncher={() => setLauncherOpen(true)}
                />
              )}

              <Suspense fallback={mobileTabFallback}>
                {tab === 'chat' && (
                  <ChatTab
                    api={orgApi}
                    scope={scope}
                    currency={currency}
                    onChannelModeChange={setInChatChannel}
                    onNotificationsChanged={refreshUnread}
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
              </Suspense>
            </main>

            {/* Flush White Desktop-Styled Bottom Tab Bar */}
            {tab !== 'agent' && !(tab === 'chat' && inChatChannel) && (
              <nav className="m-bottom-nav" aria-label="Primary navigation">
                {(
                  [
                    ['home', 'Home', Home],
                    ['apps', 'Apps', Grid2x2],
                    ['orders', 'Orders', ShoppingBag],
                    ['chat', 'Chat', MessageSquare],
                    ['agent', 'Assistant', Bot],
                  ] as [BusinessTab, string, typeof Home][]
                ).map(([id, label, IconComp]) => {
                  const isActive = tab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`m-bottom-btn${isActive ? ' is-active' : ''}`}
                      aria-label={label}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => {
                        if (id === 'apps') setActiveModule(null);
                        openTab(id);
                      }}
                    >
                      <IconComp size={18} strokeWidth={isActive ? 2.2 : 1.75} />
                      <span className="m-bottom-label">{label}</span>
                    </button>
                  );
                })}
              </nav>
            )}

            <DesktopSidebarDrawer
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              activeDestination={activeSidebarDest}
              workspaceName={wsName}
              environment={environment}
              unreadCount={unreadCount}
              demo={demo}
              onNavigate={handleSidebarNavigate}
              onOpenWorkspaces={() => navigateMobile('/app/workspaces')}
              onSignOut={handleSignOut}
            />

            <AppLauncherSheet
              open={launcherOpen}
              onClose={() => setLauncherOpen(false)}
              apps={workspaceApps || appCatalog.filter((a) => a.kinds.includes('business'))}
              onSelectApp={openAppById}
              onBrowseAllApps={() => {
                setActiveModule(null);
                openTab('apps');
              }}
            />

            <CommandPalette
              open={commandOpen}
              onClose={() => setCommandOpen(false)}
              items={commandItems}
            />
          </>
        )
      )}

      {/* Desktop-Parity Account & Workspace Switcher Sheet */}
      <BottomSheet
        open={accountMenuOpen}
        title="Workspace & Account"
        onClose={() => setAccountMenuOpen(false)}
      >
        <div className="m-flat-list">
          <div className="m-flat-row">
            <span className="m-avatar-circle" style={{ width: 36, height: 36, fontSize: 13 }}>
              {initials}
            </span>
            <div className="m-row-main">
              <div className="m-row-title">{displayName}</div>
              <div className="m-row-sub">
                {userEmail || wsRole} · {wsRole}
              </div>
            </div>
          </div>
        </div>

        {!demo && allWorkspaces.length > 0 && (
          <section className="m-section">
            <div className="m-section-head">
              <h3 className="m-section-title">Switch workspace</h3>
              <button
                type="button"
                className="m-section-link"
                onClick={() => {
                  setAccountMenuOpen(false);
                  navigateMobile('/app/workspaces');
                }}
              >
                Manage all
              </button>
            </div>
            <div className="m-flat-list">
              {allWorkspaces.map((ws: any) => {
                const IconComp =
                  ws.kind === 'business' ? Briefcase : ws.kind === 'developer' ? Code2 : User;
                const isCurrent = ws.id === workspace.id;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    className="m-flat-row"
                    disabled={switchingWs}
                    onClick={() => handleSwitchWorkspaceInline(ws)}
                  >
                    <span className="m-row-icon tone-green">
                      <IconComp size={16} />
                    </span>
                    <div className="m-row-main">
                      <div className="m-row-title">{ws.name || ws.kind}</div>
                      <div className="m-row-sub">
                        {ws.kind} · {ws.role || 'member'} · {ws.currency || 'KES'}
                      </div>
                    </div>
                    {isCurrent && <Check size={16} color="var(--accent-fg)" />}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className="m-section">
          <div className="m-section-head">
            <h3 className="m-section-title">Environment &amp; Appearance</h3>
          </div>
          <div className="m-btn-row">
            <button
              type="button"
              className={`m-chip${environment === 'sandbox' ? ' is-active' : ''}`}
              onClick={() => setEnvironment('sandbox')}
            >
              Sandbox
            </button>
            <button
              type="button"
              className={`m-chip${environment === 'production' ? ' is-active' : ''}`}
              onClick={() => setEnvironment('production')}
            >
              Production
            </button>
            <button
              type="button"
              className="m-chip"
              onClick={theme.toggle}
            >
              {theme.resolved === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
              {theme.resolved === 'dark' ? 'Light (Desktop)' : 'Dark mode'}
            </button>
          </div>
        </section>

        <div className="m-btn-row">
          <button
            type="button"
            className="m-btn m-btn-secondary"
            style={{ flex: 1 }}
            onClick={() => {
              window.location.href = '/app?desktop=1';
            }}
          >
            <Monitor size={15} /> Desktop view
          </button>
          <button
            type="button"
            className="m-btn m-btn-danger"
            style={{ flex: 1 }}
            onClick={() => {
              setAccountMenuOpen(false);
              void handleSignOut();
            }}
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
