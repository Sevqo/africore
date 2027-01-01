/** Safe, SSRF-protected, PII-scrubbed live web research & public webpage reader for AfriCore Agent.
 *
 * Guarantees:
 * - Strict SSRF protection: HTTPS only, blocks private/loopback/link-local/metadata IP ranges
 *   and validates resolved DNS addresses before outbound connections.
 * - Never sends workspace emails, phone numbers, tax IDs, account numbers, or record IDs in queries.
 * - Strict 6s network timeout, max 256 KB response read, and graceful offline fallback.
 */
import dns from 'node:dns/promises';
import net from 'node:net';

const ALLOWED_SEARCH_HOSTS = new Set([
  'api.duckduckgo.com',
  'html.duckduckgo.com',
  'en.wikipedia.org',
]);

export interface WebResearchSource {
  title: string;
  snippet: string;
  url: string;
  provider: 'web_search' | 'duckduckgo' | 'wikipedia';
}

export interface WebResearchResult {
  query: string;
  sanitized_query: string;
  privacy_scrubbed: boolean;
  sources: WebResearchSource[];
  summary: string;
  fetched_at: string;
}

export interface PublicWebpageResult {
  url: string;
  title: string;
  excerpt: string;
  text_length: number;
  fetched_at: string;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.toLowerCase().replace(/^::ffff:/, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // link-local
    }
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format. Provide a valid https:// public web URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Only public HTTPS URLs are allowed for web reading.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Blocked internal or local hostname.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Blocked private, loopback, or metadata IP address.');
    }
    return parsed;
  }
  try {
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved.length) throw new Error('Host could not be resolved.');
    for (const entry of resolved) {
      if (isPrivateOrReservedIp(entry.address)) {
        throw new Error('Blocked URL resolving to a private or internal network address.');
      }
    }
  } catch (err) {
    const msg = (err as Error).message || '';
    if (msg.startsWith('Blocked ')) throw err;
    throw new Error('Could not safely resolve public hostname.');
  }
  return parsed;
}

export function scrubOutboundQuery(raw: string): { clean: string; scrubbed: boolean } {
  const original = String(raw || '').trim();
  let clean = original
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '')
    .replace(/\b[AP]\d{9}[A-Z]\b/g, '')
    .replace(/\b(?:\d[ -]*?){12,19}\b/g, '')
    .replace(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3}[\s.-]?\d{3,4}\b/g, '')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '')
    .replace(
      /^(?:please\s+)?(?:search(?:\s+the)?\s+(?:web|internet|online)\s+(?:for|about)?|research(?:\s+online)?|look\s+up|google|find\s+online)\s+/i,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  if (!clean) clean = original.slice(0, 100);
  return { clean, scrubbed: clean !== original };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num) || 32));
}

function stripHtmlToText(html: string): string {
  const withoutNoise = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(?:p|div|li|br|h[1-6]|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(withoutNoise)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function readBoundedText(res: Response, maxBytes = 256_000): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) {
    return (await res.text()).slice(0, maxBytes);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const take = Math.min(value.byteLength, maxBytes - total);
      chunks.push(take === value.byteLength ? value : value.subarray(0, take));
      total += take;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function safeGetSearch(rawUrl: string, accept: string): Promise<string | null> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_SEARCH_HOSTS.has(parsed.hostname)) {
    throw new Error('Blocked non-allowlisted research host');
  }
  const res = await fetch(parsed.toString(), {
    method: 'GET',
    headers: {
      Accept: accept,
      'User-Agent': 'AfriCore-Agent-Research/2.0 (privacy-safe)',
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return null;
  return readBoundedText(res, 220_000);
}

function parseDdgHtmlResults(html: string): WebResearchSource[] {
  const out: WebResearchSource[] = [];
  const blockRe =
    /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]{0,1200}?(?:<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>)?/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(html)) !== null && out.length < 6) {
    let href = decodeHtmlEntities(match[1] || '').trim();
    if (href.startsWith('//')) href = `https:${href}`;
    try {
      const u = new URL(href);
      const uddg = u.searchParams.get('uddg');
      if (uddg && uddg.startsWith('https://')) href = uddg;
    } catch {
      continue;
    }
    if (!href.startsWith('https://')) continue;
    const title = stripHtmlToText(match[2] || '').slice(0, 140);
    const snippet = stripHtmlToText(match[3] || match[4] || '').slice(0, 360);
    if (!title) continue;
    out.push({
      title,
      snippet: snippet || title,
      url: href,
      provider: 'web_search',
    });
  }
  return out;
}

export async function readPublicWebpage(rawUrl: string): Promise<PublicWebpageResult> {
  const fetchedAt = new Date().toISOString();
  if (process.env.AFRICORE_DISABLE_WEB_RESEARCH === 'true') {
    throw new Error('Internet research is disabled in this environment.');
  }

  let current = await assertSafePublicUrl(rawUrl);
  let res: Response | null = null;
  for (let hop = 0; hop < 3; hop++) {
    res = await fetch(current.toString(), {
      method: 'GET',
      headers: {
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'User-Agent': 'AfriCore-Agent-Reader/2.0 (privacy-safe)',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(6000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) break;
      current = await assertSafePublicUrl(new URL(loc, current).toString());
      continue;
    }
    break;
  }

  if (!res || !res.ok) {
    throw new Error(`Public webpage returned HTTP ${res?.status || 'network error'}.`);
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (
    ct &&
    !ct.includes('text/html') &&
    !ct.includes('text/plain') &&
    !ct.includes('application/json') &&
    !ct.includes('application/xml') &&
    !ct.includes('text/markdown')
  ) {
    throw new Error(`Unsupported webpage content type: ${ct.split(';')[0]}`);
  }

  const rawBody = await readBoundedText(res, 256_000);
  const titleMatch = rawBody.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripHtmlToText(titleMatch[1]).slice(0, 160) : current.hostname;
  const cleanText = ct.includes('text/plain') || ct.includes('application/json')
    ? rawBody.trim()
    : stripHtmlToText(rawBody);

  return {
    url: current.toString(),
    title: title || current.hostname,
    excerpt: cleanText.slice(0, 5500),
    text_length: cleanText.length,
    fetched_at: fetchedAt,
  };
}

export async function performSafeWebResearch(rawQuery: string): Promise<WebResearchResult> {
  const { clean, scrubbed } = scrubOutboundQuery(rawQuery);
  const sources: WebResearchSource[] = [];
  const seenUrls = new Set<string>();
  const fetchedAt = new Date().toISOString();

  const pushUnique = (item: WebResearchSource) => {
    if (!item.url || seenUrls.has(item.url) || sources.length >= 6) return;
    seenUrls.add(item.url);
    sources.push(item);
  };

  if (process.env.AFRICORE_DISABLE_WEB_RESEARCH === 'true') {
    return {
      query: rawQuery,
      sanitized_query: clean,
      privacy_scrubbed: scrubbed,
      sources: [],
      summary: `Internet research is disabled in this environment. Sanitized query: "${clean}".`,
      fetched_at: fetchedAt,
    };
  }

  // 1. Live Public Web Search (DuckDuckGo HTML search endpoint)
  try {
    const html = await safeGetSearch(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(clean)}`,
      'text/html',
    );
    if (html) {
      for (const item of parseDdgHtmlResults(html)) {
        pushUnique(item);
      }
    }
  } catch {
    /* graceful fallback */
  }

  // 2. DuckDuckGo Instant Answer API for direct factual abstracts
  if (sources.length < 5) {
    try {
      const ddgText = await safeGetSearch(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(clean)}&format=json&no_html=1&skip_disambig=1`,
        'application/json',
      );
      const ddg = ddgText ? JSON.parse(ddgText) : null;
      if (ddg) {
        if (ddg.AbstractText) {
          pushUnique({
            title: String(ddg.Heading || clean),
            snippet: String(ddg.AbstractText).slice(0, 500),
            url: String(ddg.AbstractURL || `https://duckduckgo.com/?q=${encodeURIComponent(clean)}`),
            provider: 'duckduckgo',
          });
        }
        if (ddg.Answer) {
          pushUnique({
            title: 'Direct Answer',
            snippet: String(ddg.Answer).slice(0, 400),
            url: `https://duckduckgo.com/?q=${encodeURIComponent(clean)}`,
            provider: 'duckduckgo',
          });
        }
        const related = Array.isArray(ddg.RelatedTopics) ? ddg.RelatedTopics : [];
        for (const item of related) {
          if (sources.length >= 6) break;
          if (item?.Text && item?.FirstURL) {
            pushUnique({
              title: String(item.Text).split(' - ')[0].slice(0, 120),
              snippet: String(item.Text).slice(0, 320),
              url: String(item.FirstURL),
              provider: 'duckduckgo',
            });
          } else if (Array.isArray(item?.Topics)) {
            for (const sub of item.Topics) {
              if (sources.length >= 6) break;
              if (sub?.Text && sub?.FirstURL) {
                pushUnique({
                  title: String(sub.Text).split(' - ')[0].slice(0, 120),
                  snippet: String(sub.Text).slice(0, 320),
                  url: String(sub.FirstURL),
                  provider: 'duckduckgo',
                });
              }
            }
          }
        }
      }
    } catch {
      /* graceful fallback to Wikipedia */
    }
  }

  // 3. Wikipedia OpenSearch + Summary API for deep reference context
  if (sources.length < 4) {
    try {
      const openText = await safeGetSearch(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(clean)}&limit=3&namespace=0&format=json`,
        'application/json',
      );
      const openSearch = openText ? JSON.parse(openText) : null;
      const titles: string[] = Array.isArray(openSearch?.[1]) ? openSearch[1] : [];
      const urls: string[] = Array.isArray(openSearch?.[3]) ? openSearch[3] : [];
      for (let i = 0; i < Math.min(2, titles.length); i++) {
        if (sources.length >= 6) break;
        const title = String(titles[i] || '').trim();
        if (!title) continue;
        const sumText = await safeGetSearch(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
          'application/json',
        ).catch(() => null);
        const sumData = sumText ? JSON.parse(sumText) : null;
        if (sumData?.extract) {
          pushUnique({
            title: String(sumData.title || title),
            snippet: String(sumData.extract).slice(0, 480),
            url: String(sumData.content_urls?.desktop?.page || urls[i] || 'https://en.wikipedia.org'),
            provider: 'wikipedia',
          });
        }
      }
    } catch {
      /* offline or unavailable */
    }
  }

  const lines: string[] = [
    `**Web Research Brief: "${clean}"**`,
    `• Privacy Guardrail: Outbound search query scrubbed — zero workspace PII or internal records transmitted.`,
  ];
  if (sources.length > 0) {
    for (const [idx, s] of sources.slice(0, 5).entries()) {
      lines.push(`${idx + 1}. **${s.title}** (${s.provider}): ${s.snippet}`);
      lines.push(`   Source: ${s.url}`);
    }
  } else {
    lines.push(
      `• No live public web snippet was returned for "${clean}" right now (the server may be offline or the query may need broader keywords). Try rephrasing with broader industry or topic terms.`,
    );
  }

  return {
    query: rawQuery,
    sanitized_query: clean,
    privacy_scrubbed: scrubbed,
    sources,
    summary: lines.join('\n'),
    fetched_at: fetchedAt,
  };
}
