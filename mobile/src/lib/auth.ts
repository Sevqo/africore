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

export async function loadAuthConfiguration(): Promise<AuthConfig> {
  if (!configPromise) {
    configPromise = (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch('/api/auth/config', {
            credentials: 'same-origin',
            signal: AbortSignal.timeout(12000),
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
          if (res.status >= 500 && attempt === 0) {
            await new Promise((r) => setTimeout(r, 700));
            continue;
          }
          return { provider: 'legacy' };
        } catch {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 700));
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

async function resolveNeonToken(client: any): Promise<Record<string, string>> {
  const session = await client.getSession();
  const token = session?.data?.session?.token;
  if (!token) return {};
  if (typeof client.token === 'function') {
    const jwtRes = await client.token();
    if (jwtRes?.data?.token) {
      return { Authorization: 'Bearer ' + jwtRes.data.token };
    }
  }
  return {};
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
    const headers = await resolveNeonToken(client);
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
