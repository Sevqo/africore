import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isMobileClient,
  isPlatformMobileRoute,
  mobileRedirectTarget,
} from '../src/lib/mobile-redirect.ts';

test('recognizes authenticated workspace routes eligible for mobile app routing while keeping canonical auth pages', () => {
  for (const path of [
    '/app',
    '/app/business/org_123',
    '/app/personal',
    '/app/developer',
    '/app/workspaces',
    '/demo',
  ]) {
    assert.equal(isPlatformMobileRoute(path), true, `Expected ${path} to be mobile-routed`);
  }

  for (const path of [
    '/',
    '/pricing',
    '/apps',
    '/docs',
    '/login',
    '/signup',
    '/get-started',
    '/sign-up/business',
    '/forgot-password',
    '/auth/callback',
    '/mobile',
    '/mobile/app',
    '/s/sandbox/my-shop',
    '/checkout/tok_123',
  ]) {
    assert.equal(isPlatformMobileRoute(path), false, `Expected ${path} NOT to redirect`);
  }
});

test('redirects mobile phones to /mobile while preserving path, query, and hash', () => {
  const iphone = {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    innerWidth: 390,
    coarsePointer: true,
  };
  assert.equal(
    mobileRedirectTarget('/app/business/org_1', '?app=pos', '#Orders', iphone),
    '/mobile/app/business/org_1?app=pos#Orders',
  );
  assert.equal(mobileRedirectTarget('/app', '', '', iphone), '/mobile/app');
  assert.equal(mobileRedirectTarget('/demo', '', '', iphone), '/mobile/demo');
  assert.equal(mobileRedirectTarget('/login', '', '', iphone), null);
});

test('respects explicit desktop override and keeps desktop browsers on desktop app', () => {
  const desktop = {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
    innerWidth: 1440,
    coarsePointer: false,
  };
  const android = {
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
    innerWidth: 412,
    coarsePointer: true,
  };

  assert.equal(isMobileClient(desktop), false);
  assert.equal(isMobileClient(android), true);
  assert.equal(mobileRedirectTarget('/app', '', '', desktop), null);
  assert.equal(mobileRedirectTarget('/app', '?desktop=1', '', android), null);
  assert.equal(
    mobileRedirectTarget('/app', '', '', { ...android, storedPreference: 'desktop' }),
    null,
  );
  assert.equal(
    mobileRedirectTarget('/app', '?mobile=1', '', { ...desktop, storedPreference: 'desktop' }),
    '/mobile/app',
  );
});
