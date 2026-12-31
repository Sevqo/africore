// Only the gateway credential belongs at the edge. Database/provider secrets stay in Node.
import publicPaths from './public-paths.json' with { type: 'json' };
const publicPages = new Set(publicPaths);
function origin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value || url.username || url.password)
    throw new Error('Expected an exact HTTPS origin');
  return url;
}
function secured(response, { privateResponse = false, html = false, authOrigin = '' } = {}) {
  const result = new Response(response.body, response);
  result.headers.set('X-Content-Type-Options', 'nosniff');
  result.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  result.headers.set('X-Frame-Options', 'DENY');
  result.headers.set('Strict-Transport-Security', 'max-age=31536000');
  result.headers.set('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  if (privateResponse || html) result.headers.set('Cache-Control', 'no-store');
  if (privateResponse) {
    result.headers.delete('Access-Control-Allow-Origin');
    result.headers.delete('Access-Control-Allow-Credentials');
  }
  if (html)
    result.headers.set(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' ${authOrigin}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`,
    );
  return result;
}
function unavailable() {
  return secured(
    Response.json(
      {
        error: 'backend_unavailable',
        message: 'The service is temporarily unavailable. Please retry shortly.',
      },
      { status: 503 },
    ),
    { privateResponse: true },
  );
}
export async function handle(request, env, upstreamFetch = fetch) {
  const url = new URL(request.url);
  if (url.protocol !== 'https:') {
    url.protocol = 'https:';
    return Response.redirect(url.href, 308);
  }
  const api = /^\/(?:api|v1)(?:\/|$)/.test(url.pathname);
  const websitePath = /^\/sites\/[a-z0-9]+(?:-[a-z0-9]+)*(\/home)?\/?$/.exec(url.pathname);
  const publicWebsite = !!websitePath;
  if (api) {
    // Deny encoded separators, dot segments, repeated slashes and unknown API
    // roots before forwarding. Legacy/admin routes require a separate channel.
    const path = url.pathname;
    const publicWebsitePath =
      /^\/api\/public\/sites\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/media\/[0-9a-f-]{36}|\/forms|\/sitemap\.xml)?$/.test(
        path,
      );
    const publicCalendarPath = /^\/api\/public\/calendar\/(?:manage\/)?[A-Za-z0-9_-]{40,60}(?:\/(?:availability|bookings))?$/.test(path);
    const publicCalendarMethodAllowed = path.endsWith('/bookings') && !path.includes('/manage/')
      ? request.method === 'POST'
      : path.includes('/manage/')
        ? ['GET', 'POST'].includes(request.method)
        : request.method === 'GET';
    if (publicCalendarPath && !publicCalendarMethodAllowed)
      return secured(new Response('Method not allowed', { status: 405, headers: { Allow: path.endsWith('/bookings') ? 'POST' : path.includes('/manage/') ? 'GET, POST' : 'GET' } }), { privateResponse: true });
    const publicWebsiteMethodAllowed = path.endsWith('/forms')
      ? request.method === 'POST'
      : ['GET', 'HEAD'].includes(request.method);
    if (publicWebsitePath && !publicWebsiteMethodAllowed)
      return secured(
        new Response('Method not allowed', {
          status: 405,
          headers: { Allow: path.endsWith('/forms') ? 'POST' : 'GET, HEAD' },
        }),
        { privateResponse: true },
      );
    const publicPayPath = /^\/api\/public\/pay\/[a-z0-9][a-z0-9_-]{3,63}(?:\/checkout)?$/.test(path);
    const publicPayMethodAllowed = path.endsWith('/checkout')
      ? request.method === 'POST'
      : request.method === 'GET';
    if (publicPayPath && !publicPayMethodAllowed)
      return secured(
        new Response('Method not allowed', {
          status: 405,
          headers: { Allow: path.endsWith('/checkout') ? 'POST' : 'GET' },
        }),
        { privateResponse: true },
      );
    const publicRoot =
      /^\/api\/(?:auth(?:\/|$)|openapi\.json$|v1\/(?:organizations(?:\/|$)|workspaces(?:\/|$)|invitations\/accept$|checkout\/|storefronts\/|callbacks\/|buyer\/|trust\/|\.well-known\/))/.test(
        path,
      ) ||
      (publicWebsitePath && publicWebsiteMethodAllowed) ||
      (publicCalendarPath && publicCalendarMethodAllowed) ||
      (publicPayPath && publicPayMethodAllowed);
    if (/%|\\|\/\//.test(path) || (!publicRoot && !['/v1/health', '/v1/readiness'].includes(path)))
      return secured(Response.json({ error: 'not_found' }, { status: 404 }), {
        privateResponse: true,
      });
    if (path.split('/').some((part) => part.toLowerCase() === 'internal'))
      return secured(Response.json({ error: 'not_found' }, { status: 404 }), {
        privateResponse: true,
      });
    if (path === '/api/auth/config' && request.method === 'GET' && env.NEON_AUTH_BASE_URL) {
      try {
        const base = new URL(env.NEON_AUTH_BASE_URL),
          configured = origin(env.NEON_AUTH_ORIGIN);
        if (
          base.origin !== configured.origin ||
          base.protocol !== 'https:' ||
          !base.hostname.includes('.neonauth.') ||
          !/\.(?:neon\.tech|neon\.build)$/.test(base.hostname) ||
          base.username ||
          base.password ||
          base.search ||
          base.hash ||
          !base.pathname.endsWith('/auth')
        )
          return unavailable();
        return secured(
          Response.json({ provider: 'neon', auth_url: base.href.replace(/\/$/, '') }),
          { privateResponse: true },
        );
      } catch {
        return unavailable();
      }
    }
  }
  if (publicWebsite && !['GET', 'HEAD'].includes(request.method))
    return secured(new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } }), { privateResponse: true });
  if (api || publicWebsite) {
    if (
      !env.BACKEND_ORIGIN ||
      !env.AFRICORE_GATEWAY_SECRET ||
      env.AFRICORE_GATEWAY_SECRET.length < 32
    )
      return unavailable();
    try {
      const upstream = origin(env.BACKEND_ORIGIN);
      upstream.pathname = url.pathname;
      upstream.search = url.search;
      const headers = new Headers(request.headers);
      for (const name of [
        'host',
        'x-africore-gateway-secret',
        'x-africore-client-ip',
        'x-forwarded-host',
        'x-forwarded-proto',
        'x-forwarded-for',
        'forwarded',
        'x-real-ip',
      ])
        headers.delete(name);
      if (publicWebsite) {
        headers.delete('cookie');
        headers.delete('authorization');
        headers.delete('if-none-match');
        headers.delete('if-modified-since');
      }
      headers.set('x-africore-gateway-secret', env.AFRICORE_GATEWAY_SECRET);
      headers.set('x-forwarded-proto', 'https');
      headers.set('x-forwarded-host', url.host);
      // One canonical client address, never a caller-supplied proxy chain.
      const client = request.headers.get('CF-Connecting-IP');
      if (client) {
        headers.set('x-forwarded-for', client);
        headers.set('x-africore-client-ip', client);
      }
      const response = await upstreamFetch(
        new Request(upstream, {
          method: request.method,
          headers,
          body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
          redirect: 'manual',
          signal: AbortSignal.timeout(90000),
          duplex: 'half',
        }),
        { cf: { cacheTtl: 0, cacheEverything: false } },
      );
      // Render's wake-up router emits a plain 429 before Express can answer.
      // It is infrastructure availability, not an application abuse-limit decision.
      if (
        response.status === 429 &&
        response.headers.get('x-render-routing') === 'hibernate-rate-limited'
      )
        return secured(
          Response.json(
            {
              error: 'backend_starting',
              message: 'The service is starting. Please retry shortly.',
            },
            { status: 503, headers: { 'Retry-After': '20' } },
          ),
          { privateResponse: true },
        );
      const html = (response.headers.get('Content-Type') || '').includes('text/html');
      if (publicWebsite) {
        if (response.headers.get('X-AfriCore-Website-Response') !== '1') return unavailable();
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('Location') || '';
          const expectedStatus = websitePath?.[1] ? 307 : 308;
          if (response.status !== expectedStatus || !/^\/sites\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(location) || location === url.pathname.replace(/\/$/, ''))
            return unavailable();
        }
        const result = secured(response, { privateResponse: true, html });
        result.headers.delete('X-AfriCore-Website-Response');
        result.headers.delete('Set-Cookie');
        return result;
      }
      if (response.status >= 300 && response.status < 400) return unavailable();
      // Never turn a sleeping backend's HTML loading page into an API success.
      if (html) return unavailable();
      return secured(response, { privateResponse: true });
    } catch {
      return unavailable();
    }
  }
  if (url.pathname === '/internal' || url.pathname.startsWith('/internal/'))
    return new Response('Not found', { status: 404 });
  if (!['GET', 'HEAD'].includes(request.method))
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  const normalized = url.pathname.replace(/\/+$/, '') || '/';
  const mobileRoute = normalized === '/mobile' || normalized.startsWith('/mobile/');
  const storefront = /^\/s\/(?:sandbox|production)\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized);
  const publicAppointment = /^\/calendar\/(?:book|manage)\/[A-Za-z0-9_-]{40,60}$/.test(normalized);
  const publicPayPage = /^\/pay\/[a-z0-9][a-z0-9_-]{3,63}$/.test(normalized);
  const application =
    mobileRoute ||
    storefront ||
    publicAppointment ||
    publicPayPage ||
    /^(?:\/app(?:\/|$)|\/checkout\/|\/buyer\/|\/trust\/share\/|\/passport\/|\/sign-up\/)/.test(
      normalized,
    ) ||
    [
      '/get-started',
      '/signup',
      '/login',
      '/signin',
      '/forgot-password',
      '/auth/callback',
      '/recover',
      '/verify',
      '/reset',
      '/demo',
      '/verify-credential',
    ].includes(normalized);
  const asset = /\.[a-z0-9]+$/i.test(normalized);
  if (!publicPages.has(normalized) && !application && !asset)
    return secured(new Response('Page not found', { status: 404 }));
  let authOrigin = '';
  if (env.NEON_AUTH_ORIGIN) {
    try {
      authOrigin = origin(env.NEON_AUTH_ORIGIN).origin;
    } catch {
      return unavailable();
    }
  }
  // Cloudflare Static Assets canonicalizes `/mobile/index.html` with a 307 redirect
  // to `/mobile/`, which would trigger a redirect loop if rewritten to `.html`.
  // Always resolve mobile SPA routes against `/mobile/` and follow any internal
  // asset canonicalization redirect within `env.ASSETS` instead of leaking it.
  const assetRequest =
    mobileRoute && !asset
      ? new Request(new URL('/mobile/', url.origin), {
          method: request.method,
          headers: request.headers,
        })
      : request;
  let response = await env.ASSETS.fetch(assetRequest);
  if (mobileRoute && !asset && response.status >= 300 && response.status < 400) {
    const location = response.headers.get('Location');
    if (location) {
      response = await env.ASSETS.fetch(
        new Request(new URL(location, url.origin), {
          method: request.method,
          headers: request.headers,
        }),
      );
    }
  }
  if (asset && (response.headers.get('Content-Type') || '').includes('text/html'))
    return secured(new Response('Asset not found', { status: 404 }));
  return secured(response, {
    html: (response.headers.get('Content-Type') || '').includes('text/html'),
    authOrigin,
  });
}
export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
