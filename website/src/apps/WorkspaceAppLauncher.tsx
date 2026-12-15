import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Overlay } from '../components/Overlay';
import { Icon } from '../components/Icon';
import { peekQuery } from '../lib/query-cache';
import { isDemo } from '../demo/transport';
import type { API } from '../operations/UI';
import { appNavigationEvent } from './AppNavigation';
import { appIcons } from './appIcons';

type AppCategory = 'all' | 'sales' | 'finance' | 'operations' | 'team';

const APP_CATEGORIES: { id: AppCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'sales', label: 'Sales & POS' },
  { id: 'finance', label: 'Finance' },
  { id: 'operations', label: 'Operations' },
  { id: 'team', label: 'Team & Platform' },
];

const APP_GROUP_MAP: Record<string, AppCategory> = {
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

const APP_TONE_MAP: Record<string, string> = {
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

const launcherCache = new Map<
  string,
  { apps: any[]; meta: { role?: string; restrictedCount?: number; kind?: string } }
>();

function readCachedApps(scope: string) {
  const mem = launcherCache.get(scope);
  if (mem) return mem;
  const [orgId = '', env = 'sandbox'] = scope.split('\0');
  if (!orgId) return null;
  const warm = peekQuery<any>('/api/v1/organizations/' + orgId + '/apps', env, isDemo());
  if (!warm?.apps) return null;
  return {
    apps: warm.apps,
    meta: {
      role: warm.role,
      kind: warm.kind,
      restrictedCount: warm.restricted_apps?.length || 0,
    },
  };
}

export function WorkspaceAppLauncher({
  api,
  scope,
  navigate,
}: {
  api: API;
  scope: string;
  navigate: (tab: string) => void;
}) {
  const initial = readCachedApps(scope);
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(''),
    [category, setCategory] = useState<AppCategory>('all'),
    [apps, setApps] = useState<any[] | null>(initial?.apps || null),
    [meta, setMeta] = useState<{ role?: string; restrictedCount?: number; kind?: string }>(
      initial?.meta || {},
    ),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  const inflight = useRef<string | null>(null);

  const loadApps = useCallback(
    (force = false) => {
      if (!scope) return;
      if (!force && inflight.current === scope) return;
      inflight.current = scope;
      const targetScope = scope;
      api('/apps')
        .then((result) => {
          const entry = {
            apps: result.apps || [],
            meta: {
              role: result.role,
              kind: result.kind,
              restrictedCount: result.restricted_apps?.length || 0,
            },
          };
          launcherCache.set(targetScope, entry);
          if (inflight.current === targetScope) {
            setApps(entry.apps);
            setMeta(entry.meta);
            setError('');
          }
        })
        .catch((e) => {
          if (inflight.current === targetScope && !launcherCache.has(targetScope)) {
            setError(e.message);
          }
        })
        .finally(() => {
          if (inflight.current === targetScope) inflight.current = null;
        });
    },
    [api, scope],
  );

  useEffect(() => {
    setOpen(false);
    setQuery('');
    setCategory('all');
    const cached = readCachedApps(scope);
    setApps(cached?.apps || null);
    setMeta(cached?.meta || {});
    setError('');
    // Silently pre-warm so clicking Switch App opens in 0ms
    loadApps(false);
  }, [scope, loadApps]);

  useEffect(() => {
    if (!open) return;
    const cached = readCachedApps(scope);
    if (cached) {
      setApps(cached.apps);
      setMeta(cached.meta);
    }
    loadApps(true);
  }, [open, scope, revision, loadApps]);

  const currentAppId = useMemo(
    () => (open ? new URLSearchParams(location.search).get('app') || '' : ''),
    [open],
  );

  function select(id?: string) {
    const url = new URL(location.href);
    if (id) url.searchParams.set('app', id);
    else url.searchParams.delete('app');
    url.searchParams.delete('section');
    url.hash = 'Apps';
    history.pushState(null, '', url.pathname + url.search + url.hash);
    dispatchEvent(new Event(appNavigationEvent));
    setOpen(false);
    navigate('Apps');
  }

  const installedApps = useMemo(
    () => (apps || []).filter((app) => app.installation?.status === 'installed'),
    [apps],
  );

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return installedApps.filter((app) => {
      if (category !== 'all' && APP_GROUP_MAP[app.id] !== category) return false;
      if (!q) return true;
      return (app.name + ' ' + app.description + ' ' + app.id).toLowerCase().includes(q);
    });
  }, [installedApps, category, query]);

  return (
    <>
      <button
        className="icon-button workspace-launcher-trigger"
        type="button"
        aria-label="Switch app"
        aria-haspopup="dialog"
        onMouseEnter={() => {
          if (!launcherCache.has(scope)) loadApps(false);
        }}
        onFocus={() => {
          if (!launcherCache.has(scope)) loadApps(false);
        }}
        onClick={() => {
          setQuery('');
          setCategory('all');
          const cached = readCachedApps(scope);
          if (cached) {
            setApps(cached.apps);
            setMeta(cached.meta);
          }
          setOpen(true);
        }}
      >
        <Icon name="grid" />
      </button>
      {open && (
        <Overlay portal onClose={() => setOpen(false)}>
          <section
            className="panel workspace-launcher"
            role="dialog"
            aria-modal="true"
            aria-labelledby="workspace-launcher-title"
          >
            <header className="wlaunch-header">
              <div>
                <span className="wlaunch-eyebrow">
                  {meta.restrictedCount
                    ? `Permitted for your ${meta.role || 'workspace'} role`
                    : meta.kind === 'personal'
                      ? 'Personal workspace'
                      : meta.kind === 'developer'
                        ? 'Developer console'
                        : 'Your workspace'}
                </span>
                <div className="wlaunch-title-row">
                  <h2 id="workspace-launcher-title">Switch app</h2>
                  {apps && (
                    <span className="wlaunch-count">
                      {installedApps.length} ready
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="wlaunch-close"
                aria-label="Close app launcher"
                onClick={() => setOpen(false)}
              >
                <Icon name="close" />
              </button>
            </header>

            <div className="wlaunch-controls">
              <div className="wlaunch-search">
                <Icon name="search" />
                <input
                  data-autofocus
                  type="search"
                  placeholder="Jump to an app (e.g. POS, Accounting, CRM…)"
                  aria-label="Find an app"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && matches.length > 0) {
                      e.preventDefault();
                      select(matches[0].id);
                    }
                  }}
                />
                {query && (
                  <button
                    type="button"
                    className="wlaunch-clear"
                    aria-label="Clear search"
                    onClick={() => setQuery('')}
                  >
                    <Icon name="close" />
                  </button>
                )}
              </div>

              {installedApps.length > 6 && (
                <div className="wlaunch-cats" role="tablist" aria-label="App categories">
                  {APP_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={category === cat.id}
                      className={`wlaunch-cat${category === cat.id ? ' is-active' : ''}`}
                      onClick={() => setCategory(cat.id)}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="wlaunch-body">
              {!apps && !error && (
                <div className="wlaunch-skeleton-grid" role="status" aria-label="Loading authorized apps">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="wlaunch-skeleton" />
                  ))}
                </div>
              )}

              {error && (
                <div className="wlaunch-error" role="alert">
                  <p>{error}</p>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setRevision((v) => v + 1)}
                  >
                    Try again
                  </button>
                </div>
              )}

              {apps && matches.length > 0 && (
                <div className="workspace-launcher-grid">
                  {matches.map((app) => {
                    const active = currentAppId === app.id;
                    const tone = APP_TONE_MAP[app.id] || 'green';
                    return (
                      <button
                        type="button"
                        className={`workspace-launcher-app${active ? ' is-current' : ''}`}
                        key={app.id}
                        onClick={() => select(app.id)}
                      >
                        <span className={`wlaunch-icon tone-${tone}`}>
                          <Icon name={appIcons[app.id] || 'grid'} />
                        </span>
                        <span className="wlaunch-app-name">
                          {app.name.replace('AfriCore ', '')}
                        </span>
                        {active && <span className="wlaunch-active-dot" aria-label="Current app" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {apps && matches.length === 0 && (
                <div className="wlaunch-empty" role="status">
                  <strong>
                    {installedApps.length > 0
                      ? 'No apps match that filter'
                      : 'No apps installed yet'}
                  </strong>
                  <span>
                    {installedApps.length > 0
                      ? 'Try another keyword or switch category.'
                      : 'Open Browse all apps below to enable apps for this workspace.'}
                  </span>
                </div>
              )}
            </div>

            <footer className="wlaunch-footer">
              <span className="wlaunch-hint">Press Enter to open first match</span>
              <button type="button" className="wlaunch-browse" onClick={() => select()}>
                Browse all apps <Icon name="right" />
              </button>
            </footer>
          </section>
        </Overlay>
      )}
    </>
  );
}
