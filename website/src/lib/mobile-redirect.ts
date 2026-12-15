const VIEW_MODE_KEY = 'africore:view-mode';

const PLATFORM_MOBILE_EXACT = new Set(['/app', '/demo']);

export function isPlatformMobileRoute(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/mobile' || normalized.startsWith('/mobile/')) return false;
  if (PLATFORM_MOBILE_EXACT.has(normalized)) return true;
  // Keep /login, /signup, /get-started, /sign-up/*, /forgot-password, /auth/callback
  // on the canonical sign-in & onboarding pages; once signed in, /app and /app/*
  // automatically open in the dedicated mobile app.
  if (normalized.startsWith('/app/')) return true;
  return false;
}

export type MobileDetectionEnv = {
  userAgent?: string;
  innerWidth?: number;
  coarsePointer?: boolean;
  storedPreference?: string | null;
};

export function isMobileClient(env?: MobileDetectionEnv): boolean {
  const ua =
    env?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  const width =
    env?.innerWidth ??
    (typeof window !== 'undefined' ? window.innerWidth : 1280);
  const coarse =
    env?.coarsePointer ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false);

  if (
    /Android.*Mobile|iPhone|iPod|Windows Phone|IEMobile|Opera Mini|BlackBerry|Mobile Safari/i.test(
      ua,
    )
  ) {
    return true;
  }
  if (coarse && width <= 820) return true;
  if (width > 0 && width <= 768) return true;
  return false;
}

export function mobileRedirectTarget(
  pathname: string,
  search = '',
  hash = '',
  env?: MobileDetectionEnv,
): string | null {
  if (!isPlatformMobileRoute(pathname)) return null;

  const params = new URLSearchParams(search);
  const desktopOverride = params.get('desktop') === '1';
  const mobileOverride = params.get('mobile') === '1';

  if (desktopOverride) {
    if (!env && typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.setItem(VIEW_MODE_KEY, 'desktop');
      } catch {
        // ignore storage errors
      }
    }
    return null;
  }

  let stored = env?.storedPreference ?? null;
  if (!env && typeof sessionStorage !== 'undefined') {
    try {
      stored = sessionStorage.getItem(VIEW_MODE_KEY);
    } catch {
      stored = null;
    }
  }

  if (mobileOverride && !env && typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(VIEW_MODE_KEY, 'mobile');
    } catch {
      // ignore
    }
  }

  if (stored === 'desktop' && !mobileOverride) return null;
  if (!mobileOverride && !isMobileClient(env)) return null;

  params.delete('mobile');
  const nextQuery = params.toString();
  const normalizedPath = pathname.startsWith('/') ? pathname : '/' + pathname;
  return `/mobile${normalizedPath}${nextQuery ? '?' + nextQuery : ''}${hash || ''}`;
}
