import { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  CreditCard,
  Factory,
  FileText,
  Globe,
  Grid2x2,
  Layers,
  LifeBuoy,
  Megaphone,
  Package,
  Plug,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  Users,
  Wallet,
  Wrench,
  Zap,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';

export type LauncherCategory = 'all' | 'sales' | 'finance' | 'operations' | 'team';

export const APP_CATEGORIES: { id: LauncherCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'sales', label: 'Sales & POS' },
  { id: 'finance', label: 'Finance' },
  { id: 'operations', label: 'Operations' },
  { id: 'team', label: 'Team & Platform' },
];

export const APP_GROUP_MAP: Record<string, LauncherCategory> = {
  pos: 'sales',
  commerce: 'sales',
  sales: 'sales',
  crm: 'sales',
  website: 'sales',
  marketing: 'sales',
  subscriptions: 'sales',
  finance: 'finance',
  accounting: 'finance',
  analytics: 'finance',
  procurement: 'operations',
  inventory: 'operations',
  manufacturing: 'operations',
  field_operations: 'operations',
  logistics: 'operations',
  property_hospitality: 'operations',
  work: 'team',
  people: 'team',
  calendar: 'team',
  documents: 'team',
  support: 'team',
  knowledge_learning: 'team',
  business_id: 'team',
  automations: 'team',
  studio: 'team',
  integrations_hub: 'team',
};

export const APP_TONE_MAP: Record<string, string> = {
  pos: 'amber',
  commerce: 'emerald',
  sales: 'green',
  crm: 'indigo',
  website: 'sky',
  marketing: 'rose',
  subscriptions: 'violet',
  finance: 'green',
  accounting: 'emerald',
  analytics: 'indigo',
  procurement: 'amber',
  inventory: 'teal',
  manufacturing: 'slate',
  field_operations: 'amber',
  logistics: 'sky',
  property_hospitality: 'rose',
  work: 'sky',
  people: 'violet',
  calendar: 'indigo',
  documents: 'slate',
  support: 'rose',
  knowledge_learning: 'teal',
  business_id: 'emerald',
  automations: 'violet',
  studio: 'indigo',
  integrations_hub: 'teal',
};

export function renderAppIcon(appId: string, size = 19) {
  switch (appId) {
    case 'finance':
      return <Wallet size={size} />;
    case 'accounting':
      return <CreditCard size={size} />;
    case 'analytics':
      return <BarChart3 size={size} />;
    case 'sales':
      return <ShoppingBag size={size} />;
    case 'pos':
      return <Store size={size} />;
    case 'commerce':
      return <ShoppingBag size={size} />;
    case 'crm':
      return <Users size={size} />;
    case 'inventory':
      return <Package size={size} />;
    case 'procurement':
      return <Briefcase size={size} />;
    case 'work':
      return <Briefcase size={size} />;
    case 'people':
      return <Users size={size} />;
    case 'documents':
      return <FileText size={size} />;
    case 'calendar':
      return <Calendar size={size} />;
    case 'website':
      return <Globe size={size} />;
    case 'marketing':
      return <Megaphone size={size} />;
    case 'support':
      return <LifeBuoy size={size} />;
    case 'subscriptions':
      return <RefreshCw size={size} />;
    case 'manufacturing':
      return <Factory size={size} />;
    case 'field_operations':
      return <Wrench size={size} />;
    case 'logistics':
      return <Truck size={size} />;
    case 'property_hospitality':
      return <Building2 size={size} />;
    case 'knowledge_learning':
      return <BookOpen size={size} />;
    case 'business_id':
      return <ShieldCheck size={size} />;
    case 'automations':
      return <Zap size={size} />;
    case 'studio':
      return <Layers size={size} />;
    case 'integrations_hub':
      return <Plug size={size} />;
    default:
      return <Grid2x2 size={size} />;
  }
}

export function AppLauncherSheet({
  open,
  onClose,
  apps,
  onSelectApp,
  onBrowseAllApps,
}: {
  open: boolean;
  onClose: () => void;
  apps: any[];
  onSelectApp: (appId: string) => void;
  onBrowseAllApps: () => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<LauncherCategory>('all');

  const installedApps = useMemo(
    () => apps.filter((a) => a.installation?.status === 'installed'),
    [apps],
  );

  const visibleApps = useMemo(() => {
    const base = installedApps.length > 0 ? installedApps : apps;
    const q = query.trim().toLowerCase();
    return base.filter((a) => {
      if (category !== 'all' && (APP_GROUP_MAP[a.id] || 'team') !== category) return false;
      if (!q) return true;
      return `${a.name || ''} ${a.id || ''} ${a.description || ''}`.toLowerCase().includes(q);
    });
  }, [apps, installedApps, category, query]);

  return (
    <BottomSheet
      open={open}
      title="Switch app"
      onClose={onClose}
      footer={
        <button
          type="button"
          className="m-btn m-btn-secondary m-btn-block"
          onClick={() => {
            onClose();
            onBrowseAllApps();
          }}
        >
          <Grid2x2 size={15} /> Browse all {apps.length || 26} apps &amp; install
        </button>
      }
    >
      <div className="m-search-box">
        <Search size={15} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search installed apps…"
          aria-label="Search installed apps"
        />
      </div>

      <div className="m-chips" style={{ margin: '0 -16px', padding: '2px 16px' }}>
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

      {visibleApps.length === 0 ? (
        <div className="m-empty">
          <p className="m-empty-title">No matching apps</p>
          <span>Try another search or browse all apps below to install more.</span>
        </div>
      ) : (
        <div className="m-app-grid">
          {visibleApps.map((app) => {
            const tone = APP_TONE_MAP[app.id] || 'green';
            const cleanName = String(app.name || app.id).replace(/^AfriCore\s+/, '');
            return (
              <button
                key={app.id}
                type="button"
                className="m-app-tile"
                onClick={() => {
                  onClose();
                  onSelectApp(app.id);
                }}
              >
                <span className={`m-app-tile-icon tone-${tone}`}>
                  {renderAppIcon(app.id, 19)}
                </span>
                <span className="m-app-tile-name">{cleanName}</span>
              </button>
            );
          })}
        </div>
      )}
    </BottomSheet>
  );
}
