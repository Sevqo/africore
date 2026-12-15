import { transport, isDemo } from '../../../website/src/demo/transport';
import { identityHeaders } from './auth';

export class MobileApiError extends Error {
  status: number;
  code: string;
  retryable: boolean;
  retryAfterMs?: number;
  constructor(
    status: number,
    code: string,
    message: string,
    retryable = false,
    retryAfterMs?: number,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

function isAnonymousPath(path: string): boolean {
  return (
    /^\/api\/auth\/(?:config|signin|signup|recover|verify|reset)/.test(path) ||
    /^\/api\/v1\/(?:checkout|storefronts|buyer|trust)\//.test(path) ||
    path === '/v1/health' ||
    path === '/v1/readiness'
  );
}

function isTransientError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'AbortError' || error.name === 'TimeoutError') return false;
  return (
    error.name === 'TypeError' ||
    /failed to fetch|networkerror|load failed|network request failed/i.test(error.message)
  );
}

export async function retryAccountBootstrap<T>(
  read: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    signal?.throwIfAborted();
    try {
      return await read();
    } catch (err) {
      signal?.throwIfAborted();
      const e = err as Partial<MobileApiError>;
      if (attempt === 3 || e?.retryable !== true || (e.retryAfterMs || 0) > 20_000) {
        throw err;
      }
      const delay = Math.max([1000, 3000, 6000][attempt], e.retryAfterMs || 0);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw new Error('Could not reach AfriCore. Please retry.');
}

export async function api(
  path: string,
  method = 'GET',
  body?: unknown,
  environment = 'sandbox',
  extraHeaders: Record<string, string> = {},
): Promise<any> {
  const anonymous = isAnonymousPath(path);
  const identity = isDemo() || anonymous ? {} : await identityHeaders();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Environment': environment,
    ...extraHeaders,
    ...(!extraHeaders.Authorization && !extraHeaders.authorization ? identity : {}),
  };

  if (
    ['POST', 'PUT', 'PATCH'].includes(method.toUpperCase()) &&
    !headers['Idempotency-Key'] &&
    !headers['idempotency-key']
  ) {
    headers['Idempotency-Key'] =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? 'mob-' + crypto.randomUUID()
        : 'mob-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  }

  const perform = () =>
    transport(path, {
      method,
      credentials: 'same-origin',
      headers,
      signal: AbortSignal.timeout(45_000),
      body: ['GET', 'HEAD'].includes(method.toUpperCase()) ? undefined : JSON.stringify(body ?? {}),
    });

  let response: Response;
  try {
    response = await perform();
  } catch (err) {
    if (['GET', 'HEAD'].includes(method.toUpperCase()) && isTransientError(err)) {
      await new Promise((r) => setTimeout(r, 650));
      try {
        response = await perform();
      } catch {
        throw new MobileApiError(
          0,
          'network_error',
          'Could not reach AfriCore. Check your connection and retry.',
          true,
        );
      }
    } else if (isTransientError(err)) {
      throw new MobileApiError(
        0,
        'network_error',
        'Could not reach AfriCore. Check your connection and retry.',
        true,
      );
    } else {
      throw err;
    }
  }

  const contentType = response.headers.get('Content-Type') || '';
  let data: any = null;
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => null);
  } else {
    const text = await response.text().catch(() => '');
    data = text ? { message: text } : {};
  }

  if (!response.ok) {
    if (response.status === 401 && !anonymous && !extraHeaders.Authorization) {
      window.dispatchEvent(new CustomEvent('africore:access-changed'));
    }
    const retryAfterSec = Number(response.headers.get('Retry-After') || 0);
    const retryable =
      response.status === 503 ||
      data?.error === 'backend_starting' ||
      data?.error === 'backend_unavailable';
    const msg =
      data?.message ||
      (Array.isArray(data?.issues) && data.issues[0]?.message) ||
      data?.error ||
      `Request failed (${response.status})`;
    throw new MobileApiError(
      response.status,
      data?.error || 'request_failed',
      msg,
      retryable,
      Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : undefined,
    );
  }

  return data;
}

export type OrgApi = (
  suffix: string,
  method?: string,
  body?: unknown,
  headers?: Record<string, string>,
) => Promise<any>;

export function createOrgApi(orgId: string, environment: string): OrgApi {
  const prefix = `/api/v1/organizations/${encodeURIComponent(orgId)}`;
  return (suffix, method = 'GET', body, headers) =>
    api(prefix + (suffix.startsWith('/') ? suffix : '/' + suffix), method, body, environment, headers);
}
