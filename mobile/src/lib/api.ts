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
    this.name = 'MobileApiError';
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
    /^\/api\/public\//.test(path) ||
    path === '/v1/health' ||
    path === '/v1/readiness'
  );
}

function isAbortLikeError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'AbortError' ||
    error.name === 'TimeoutError' ||
    /fetch is aborted|the operation was aborted|signal timed out/i.test(error.message)
  );
}

function isTransientError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (isAbortLikeError(error)) return false;
  return (
    error.name === 'TypeError' ||
    /failed to fetch|networkerror|load failed|network request failed/i.test(error.message)
  );
}

function createTimedController(timeoutMs: number, externalSignal?: AbortSignal) {
  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

function waitWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason || new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function retryAccountBootstrap<T>(
  read: (signal?: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
  onRetry?: (attempt: number) => void,
): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (signal?.aborted) {
      throw signal.reason || new DOMException('Aborted', 'AbortError');
    }
    try {
      return await read(signal);
    } catch (err) {
      if (signal?.aborted) {
        throw err;
      }
      const e = err as Partial<MobileApiError>;
      const isRetryable =
        e?.retryable === true || isAbortLikeError(err) || isTransientError(err);
      if (attempt === 3 || !isRetryable || (e.retryAfterMs || 0) > 25_000) {
        if (isAbortLikeError(err)) {
          throw new MobileApiError(
            504,
            'request_timeout',
            'AfriCore took too long to respond (the server may still be waking up). Tap Retry to reconnect.',
            true,
          );
        }
        throw err;
      }
      onRetry?.(attempt + 1);
      const delay = Math.max([1200, 3000, 6000][attempt], e.retryAfterMs || 0);
      await waitWithSignal(delay, signal);
    }
  }
  throw new MobileApiError(
    503,
    'backend_unavailable',
    'Could not reach AfriCore. Please tap Retry.',
    true,
  );
}

export async function api(
  path: string,
  method = 'GET',
  body?: unknown,
  environment = 'sandbox',
  extraHeaders: Record<string, string> = {},
  externalSignal?: AbortSignal,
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

  const isRead = ['GET', 'HEAD'].includes(method.toUpperCase());
  const timeoutMs = isRead ? 75_000 : 60_000;

  const perform = async () => {
    const timed = createTimedController(timeoutMs, externalSignal);
    try {
      return await transport(path, {
        method,
        credentials: 'same-origin',
        headers,
        signal: timed.signal,
        body: isRead ? undefined : JSON.stringify(body ?? {}),
      });
    } catch (err) {
      if (externalSignal?.aborted) throw err;
      if (timed.didTimeout() || isAbortLikeError(err)) {
        throw new MobileApiError(
          504,
          'request_timeout',
          'AfriCore took too long to respond (the server may still be waking up). Please retry.',
          true,
        );
      }
      throw err;
    } finally {
      timed.cleanup();
    }
  };

  let response: Response;
  try {
    response = await perform();
  } catch (err) {
    if (externalSignal?.aborted) throw err;
    if (err instanceof MobileApiError && err.code === 'request_timeout') {
      throw err;
    }
    if (isRead && isTransientError(err)) {
      await waitWithSignal(650, externalSignal);
      try {
        response = await perform();
      } catch (retryErr) {
        if (externalSignal?.aborted) throw retryErr;
        if (retryErr instanceof MobileApiError) throw retryErr;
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
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504 ||
      response.status === 408 ||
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
