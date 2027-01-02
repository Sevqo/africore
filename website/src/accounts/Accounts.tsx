import { appCatalog } from '../../../src/apps/catalog';
import { retryAccountRead } from './account-read';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api-client';
import { Logo } from '../components/Logo';
import { isDemo } from '../demo/transport';
import { types, Alert } from './AccountUI';
import './accounts.css';
import { navigate, usePathname } from '../lib/navigation';
import { serviceCatalog } from '../../../src/marketplace/catalog';
import { appIntentDestination } from './app-intent';

const BusinessApp = lazy(() => import('../BusinessApp').then((m) => ({ default: m.BusinessApp })));
const Workspaces = lazy(() => import('./WorkspaceSetup').then((m) => ({ default: m.Workspaces })));
const AccountSettings = lazy(() =>
  import('./AccountSettings').then((m) => ({ default: m.AccountSettings })),
);
const FocusedWorkspace = lazy(() =>
  import('./FocusedWorkspace').then((m) => ({ default: m.FocusedWorkspace })),
);
const ServiceAdmin = lazy(() =>
  import('../marketplace/ServiceAdmin').then((m) => ({ default: m.ServiceAdmin })),
);
const accountFallback = (
  <main data-platform-density className="account-entry" role="status">
    Opening your workspace…
  </main>
);
export function AccountApp() {
  const path = usePathname();
  const [account, setAccount] = useState<any>(null),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    if (isDemo()) return;
    let live = true;
    setError('');
    const controller = new AbortController();
    retryAccountRead(() => api('/api/auth/account'), { signal: controller.signal })
      .then((a) => {
        if (live) setAccount(a);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [retry]);
  useEffect(() => {
    const changed = () => {
      setAccount(null);
      setError('Your session or workspace permissions changed. Sign in to resolve current access.');
    };
    window.addEventListener('africore:access-changed', changed);
    const profileUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (detail?.profile) {
        setAccount((prev: any) => (prev ? { ...prev, ...detail } : prev));
      }
    };
    window.addEventListener('africore:profile-updated', profileUpdated);
    return () => {
      window.removeEventListener('africore:access-changed', changed);
      window.removeEventListener('africore:profile-updated', profileUpdated);
    };
  }, []);
  useEffect(() => {
    if (!account || !['/app', '/auth/callback'].includes(path)) return;
    const create = new URLSearchParams(location.search).get('create');
    const destination = types.some((t) => t.kind === create)
      ? '/app/workspaces?create=' + create
      : account.destination;
    const service = new URLSearchParams(location.search).get('service');
    if (typeof destination === 'string' && destination.startsWith('/app'))
      navigate(
        serviceCatalog.some((s) => s.id === service)
          ? destination +
              (destination.includes('?') ? '&' : '?') +
              'service=' +
              encodeURIComponent(service!) +
              '#Explore%20Services'
          : appIntentDestination(destination, location.search, appCatalog),
        true,
      );
  }, [account, path]);
  if (isDemo())
    return (
      <Suspense fallback={accountFallback}>
        <BusinessApp />
      </Suspense>
    );
  if (error)
    return (
      <main data-platform-density className="account-entry">
        <Logo />
        <h1>Workspace unavailable</h1>
        <Alert error={error} />
        <button className="button" onClick={() => setRetry((value) => value + 1)}>
          Retry loading account
        </button>
        <a className="secondary-button" href={'/login' + location.search}>
          Sign in
        </a>
      </main>
    );
  if (!account)
    return (
      <main data-platform-density className="account-entry" role="status">
        Loading your account…
      </main>
    );
  if (path === '/app' || path === '/auth/callback') {
    return <p role="status">Opening your workspace…</p>;
  }
  if (path === '/app/account')
    return (
      <Suspense fallback={accountFallback}>
        <AccountSettings account={account} />
      </Suspense>
    );
  if (path === '/app/service-admin')
    return (
      <Suspense fallback={accountFallback}>
        <ServiceAdmin />
      </Suspense>
    );
  if (path === '/app/workspaces')
    return (
      <Suspense fallback={accountFallback}>
        <Workspaces account={account} />
      </Suspense>
    );
  const target = path.startsWith('/app/business/')
    ? account.workspaces.find((w: any) => w.kind === 'business' && w.id === path.split('/')[3])
    : account.workspaces.find((w: any) => '/app/' + w.kind === path);
  if (!target)
    return (
      <main data-platform-density className="account-entry">
        <h1>Workspace access required</h1>
        <p>This address is not one of your current memberships.</p>
        <a href="/app/workspaces">View authorized workspaces</a>
      </main>
    );
  return (
    <ActiveWorkspace key={target.id} id={target.id} selected={account.workspace?.id === target.id}>
      <Suspense fallback={accountFallback}>
        {target.kind === 'business' ? (
          <BusinessApp initialOrg={target.id} account={account} />
        ) : (
          <FocusedWorkspace key={target.id} workspace={target} account={account} />
        )}
      </Suspense>
    </ActiveWorkspace>
  );
}
function ActiveWorkspace({
  id,
  selected,
  children,
}: {
  id: string;
  selected: boolean;
  children: ReactNode;
}) {
  const [error, setError] = useState(''),
    [ready, setReady] = useState(selected);
  const visit = useRef<Promise<any> | null>(null);
  useEffect(() => {
    let live = true;
    if (selected) {
      setReady(true);
      return;
    }
    visit.current ||= api('/api/auth/account/workspace', 'POST', {
      workspace_id: id,
    });
    visit.current
      .then(() => {
        if (live) setReady(true);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [id, selected]);
  return error ? (
    <main data-platform-density className="account-entry">
      <h1>Workspace access changed</h1>
      <Alert error={error} />
      <a href="/app/workspaces">Resolve current access</a>
    </main>
  ) : !ready ? (
    <main data-platform-density className="account-entry" role="status">
      Opening your authorized workspace…
    </main>
  ) : (
    children
  );
}
