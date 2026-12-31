import {
  BarChart3,
  Bell,
  Bot,
  ChevronRight,
  CreditCard,
  Database,
  FileText,
  Grid2x2,
  Home,
  Layers,
  LogOut,
  MessageSquare,
  Monitor,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Store,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';

export type SidebarDestination =
  | 'home'
  | 'chat'
  | 'apps'
  | 'services'
  | 'pay'
  | 'analytics'
  | 'automations'
  | 'notifications'
  | 'invoices'
  | 'orders'
  | 'pos'
  | 'customers'
  | 'products'
  | 'expenses'
  | 'agent'
  | 'database'
  | 'team'
  | 'settings';

export function DesktopSidebarDrawer({
  open,
  onClose,
  activeDestination,
  workspaceName,
  environment,
  unreadCount,
  demo,
  onNavigate,
  onOpenWorkspaces,
  onSignOut,
}: {
  open: boolean;
  onClose: () => void;
  activeDestination: string;
  workspaceName: string;
  environment: 'sandbox' | 'production';
  unreadCount: number;
  demo: boolean;
  onNavigate: (dest: SidebarDestination) => void;
  onOpenWorkspaces: () => void;
  onSignOut: () => void;
}) {
  if (!open) return null;

  const go = (dest: SidebarDestination) => {
    onClose();
    onNavigate(dest);
  };

  const primaryItems: { id: SidebarDestination; label: string; icon: typeof Home; badge?: string }[] =
    [
      { id: 'home', label: 'Home', icon: Home },
      { id: 'chat', label: 'Team Chat', icon: MessageSquare },
      { id: 'apps', label: 'Apps', icon: Grid2x2 },
      { id: 'services', label: 'Services', icon: Layers },
      { id: 'pay', label: 'AfriCore Pay', icon: CreditCard },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'automations', label: 'Automations', icon: Zap },
      {
        id: 'notifications',
        label: 'Notifications',
        icon: Bell,
        badge: unreadCount > 0 ? String(unreadCount) : undefined,
      },
    ];

  const operationsItems: { id: SidebarDestination; label: string; icon: typeof Home }[] = [
    { id: 'invoices', label: 'Invoices', icon: FileText },
    { id: 'orders', label: 'Orders & Quotations', icon: ShoppingBag },
    { id: 'pos', label: 'Point of Sale (POS)', icon: Store },
    { id: 'customers', label: 'Customers & CRM', icon: Users },
    { id: 'products', label: 'Products & Inventory', icon: Package },
    { id: 'expenses', label: 'Expenses', icon: Receipt },
    { id: 'agent', label: 'AI Assistant', icon: Bot },
  ];

  const adminItems: { id: SidebarDestination; label: string; icon: typeof Home }[] = [
    { id: 'database', label: 'Database Manager', icon: Database },
    { id: 'team', label: 'Team management', icon: Users },
    { id: 'settings', label: 'Workspace settings', icon: Settings },
  ];

  return (
    <div className="m-drawer-scrim" onClick={onClose} role="presentation">
      <aside
        className="m-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Workspace menu"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="m-drawer-header">
          <BrandLogo />
          <button
            type="button"
            className="m-header-icon-btn"
            aria-label="Close workspace navigation"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="m-drawer-scroll">
          <button
            type="button"
            className="m-drawer-item"
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              marginBottom: 2,
            }}
            onClick={() => {
              onClose();
              onOpenWorkspaces();
            }}
          >
            <Wallet size={16} color="var(--accent-fg)" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 650,
                  fontSize: 13,
                  color: 'var(--fg)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {workspaceName}
              </div>
              <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                Business · {demo ? 'Demo' : environment}
              </div>
            </div>
            <ChevronRight size={15} color="var(--fg-muted)" />
          </button>

          <div className="m-drawer-group">
            <p className="m-drawer-section-label">Business workspace</p>
            {primaryItems.map((item) => {
              const Icon = item.icon;
              const active = activeDestination === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`m-drawer-item${active ? ' is-active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => go(item.id)}
                >
                  <Icon size={17} />
                  <span>{item.label}</span>
                  {item.badge && <span className="m-unread-badge">{item.badge}</span>}
                </button>
              );
            })}
          </div>

          <div className="m-drawer-group">
            <p className="m-drawer-section-label">Operations &amp; Finance</p>
            {operationsItems.map((item) => {
              const Icon = item.icon;
              const active = activeDestination === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`m-drawer-item${active ? ' is-active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => go(item.id)}
                >
                  <Icon size={17} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="m-drawer-group">
            <p className="m-drawer-section-label">Workspace administration</p>
            {adminItems.map((item) => {
              const Icon = item.icon;
              const active = activeDestination === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`m-drawer-item${active ? ' is-active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => go(item.id)}
                >
                  <Icon size={17} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="m-drawer-footer">
          {!demo && (
            <button
              type="button"
              className="m-drawer-item"
              onClick={() => {
                onClose();
                onOpenWorkspaces();
              }}
            >
              <Grid2x2 size={16} />
              <span>Workspace management</span>
            </button>
          )}
          <button
            type="button"
            className="m-drawer-item"
            onClick={() => {
              window.location.href = '/app?desktop=1';
            }}
          >
            <Monitor size={16} />
            <span>Open desktop view</span>
          </button>
          <button
            type="button"
            className="m-drawer-item"
            style={{ color: 'var(--danger)' }}
            onClick={() => {
              onClose();
              onSignOut();
            }}
          >
            <LogOut size={16} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
