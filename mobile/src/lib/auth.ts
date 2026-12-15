import { isDemo, exitDemo } from '../../../website/src/demo/transport';

type AuthConfig = {
  provider: 'neon' | 'legacy';
  auth_url?: string;
};

let configPromise: Promise<AuthConfig> | null = null;
let clientPromise: Promise<any | null> | null = null;
let identityFlight: Promise<Record<string, string>> | undefined;
let cachedIdentity: { headers: Record<string, string>; until: number; epoch: number } | undefined;
let identityEpoch = 0;

function currentJWT(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => !part)) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now() + 10_000;
  } catch {
    return false;
  }
}

export async function loadAuthConfiguration(): Promise<AuthConfig> {
  if (!configPromise) {
    configPromise = (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch('/api/auth/config', {
            credentials: 'same-origin',
            signal: AbortSignal.timeout(15_000),
          });
          if (res.ok) {
            const json = await res.json();
            if (json?.provider === 'neon' && typeof json.auth_url === 'string') {
              return { provider: 'neon', auth_url: json.auth_url };
            }
            if (json?.provider === 'legacy') {
              return { provider: 'legacy' };
            }
          }
          if (res.status >= 500 && attempt < 2) {
            await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
            continue;
          }
          return { provider: 'legacy' };
        } catch {
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
            continue;
          }
          return { provider: 'legacy' };
        }
      }
      return { provider: 'legacy' };
    })();
  }
  return configPromise;
}

export async function managedClient(): Promise<any | null> {
  if (!clientPromise) {
    clientPromise = (async () => {
      const config = await loadAuthConfiguration();
      if (config.provider === 'legacy') return null;
      if (config.provider !== 'neon' || typeof config.auth_url !== 'string') {
        throw new Error('Authentication is not configured correctly.');
      }
      if (!window.isSecureContext) {
        throw new Error(
          'Secure sign-in requires HTTPS on this address. Use localhost or trusted local HTTPS.',
        );
      }
      const [{ createAuthClient }, { BetterAuthVanillaAdapter }] = await Promise.all([
        import('@neondatabase/auth'),
        import('@neondatabase/auth/vanilla'),
      ]);
      return createAuthClient(config.auth_url, {
        adapter: BetterAuthVanillaAdapter({
          fetchOptions: { credentials: 'include' },
        }),
      });
    })().catch((err) => {
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
}

// Mirrors website/src/accounts/session-identity.ts:
// The Neon Auth SDK injects set-auth-jwt into session.token. Never call the cached /token endpoint
// or send an opaque cookie token.
async function resolveNeonIdentity(client: any): Promise<Record<string, string>> {
  let result = await client.getSession({ fetchOptions: { credentials: 'include' } });
  if (result?.error) {
    throw new Error('Unable to restore your sign-in session. Please retry.');
  }
  if (!result?.data?.user) {
    return {};
  }
  if (!currentJWT(result.data.session?.token)) {
    result = await client.getSession({
      fetchOptions: { credentials: 'include', headers: { 'X-Force-Fetch': 'true' } },
    });
    if (result?.error || !result?.data?.user || !currentJWT(result.data.session?.token)) {
      throw new Error('Your sign-in session could not be restored. Please sign in again.');
    }
  }
  return { Authorization: 'Bearer ' + result.data.session.token };
}

export async function identityHeaders(): Promise<Record<string, string>> {
  if (isDemo()) return {};
  if (cachedIdentity && cachedIdentity.epoch === identityEpoch && cachedIdentity.until > Date.now()) {
    return cachedIdentity.headers;
  }
  if (identityFlight) return identityFlight;
  const epoch = identityEpoch;
  const pending = (async () => {
    const client = await managedClient();
    if (!client) {
      cachedIdentity = { headers: {}, until: Date.now() + 20_000, epoch };
      return {};
    }
    const headers = await resolveNeonIdentity(client);
    if (epoch !== identityEpoch) throw new Error('Your session changed. Please sign in again.');
    cachedIdentity = { headers, until: Date.now() + 20_000, epoch };
    return headers;
  })();
  identityFlight = pending;
  try {
    return await pending;
  } finally {
    if (identityFlight === pending) identityFlight = undefined;
  }
}

export function invalidateIdentity(): void {
  identityEpoch++;
  identityFlight = undefined;
  cachedIdentity = undefined;
}

export async function managedSignOut(all = false): Promise<void> {
  invalidateIdentity();
  if (isDemo()) {
    exitDemo();
    return;
  }
  const client = await managedClient();
  if (client) {
    if (all) {
      const result = await client.revokeSessions();
      if (result?.error) throw new Error(result.error.message || 'Session revocation failed.');
    } else {
      await fetch('/api/auth/signout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(await identityHeaders()),
        },
        body: '{}',
      });
    }
    const res = await client.signOut();
    if (res?.error) throw new Error(res.error.message || 'Sign out failed.');
  } else {
    await fetch('/api/auth/signout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  }
}
