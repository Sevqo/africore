import { useEffect, useState } from 'react';

export const MOBILE_BASE = '/mobile';

export function stripMobileBase(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === MOBILE_BASE) return '/';
  if (clean.startsWith(MOBILE_BASE + '/')) {
    return clean.slice(MOBILE_BASE.length) || '/';
  }
  return clean;
}

export function toMobilePath(path: string): string {
  if (!path) return MOBILE_BASE + '/app';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  if (path === MOBILE_BASE || path.startsWith(MOBILE_BASE + '/')) return path;
  return MOBILE_BASE + (path.startsWith('/') ? path : '/' + path);
}

export function navigateMobile(path: string, replace = false): void {
  const target = toMobilePath(path);
  history[replace ? 'replaceState' : 'pushState'](null, '', target);
  window.dispatchEvent(new Event('africore:mobile-nav'));
}

export function useMobileRoute() {
  const [route, setRoute] = useState(() => ({
    path: stripMobileBase(window.location.pathname),
    search: window.location.search,
    hash: window.location.hash,
  }));

  useEffect(() => {
    const sync = () =>
      setRoute({
        path: stripMobileBase(window.location.pathname),
        search: window.location.search,
        hash: window.location.hash,
      });
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    window.addEventListener('africore:mobile-nav', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('africore:mobile-nav', sync);
    };
  }, []);

  return route;
}

export function switchToDesktop(currentPath?: string): void {
  try {
    sessionStorage.setItem('africore:view-mode', 'desktop');
  } catch {
    // ignore
  }
  const stripped = stripMobileBase(currentPath || window.location.pathname);
  const desktopPath = stripped === '/' ? '/app' : stripped;
  const params = new URLSearchParams(window.location.search);
  params.set('desktop', '1');
  params.delete('mobile');
  const query = params.toString();
  window.location.assign(desktopPath + (query ? '?' + query : '') + window.location.hash);
}
