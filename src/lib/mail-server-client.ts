import https from 'https';

/**
 * Shared Stalwart JMAP server client with fail-closed credential loading,
 * resilient TLS handling, and domain-qualified account resolution.
 */

export async function stalwartFetch(
  urlStr: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Buffer;
    timeoutMs?: number;
  } = {}
): Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  headers: Record<string, string | string[] | undefined>;
  text: () => Promise<string>;
  json: () => Promise<any>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}> {
  const method = options.method || 'GET';
  const headers = options.headers || {};
  const timeoutMs = options.timeoutMs || 7000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(urlStr, {
      method,
      headers,
      body: options.body ? (options.body as any) : undefined,
      cache: 'no-store',
      signal: controller.signal,
    });
    const outHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      outHeaders[k.toLowerCase()] = v;
    });
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      headers: outHeaders,
      text: () => res.text(),
      json: () => res.json(),
      arrayBuffer: () => res.arrayBuffer(),
    };
  } catch (err: any) {
    const causeCode = err?.cause?.code || err?.code || '';
    if (
      causeCode === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
      causeCode === 'SELF_SIGNED_CERT_IN_CHAIN' ||
      causeCode === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
    ) {
      return new Promise((resolve, reject) => {
        const parsed = new URL(urlStr);
        const bodyBuf = options.body
          ? typeof options.body === 'string'
            ? Buffer.from(options.body, 'utf8')
            : options.body
          : undefined;
        const req = https.request(
          {
            hostname: parsed.hostname,
            port: parsed.port || 443,
            path: parsed.pathname + parsed.search,
            method,
            headers: {
              ...headers,
              ...(bodyBuf ? { 'Content-Length': String(bodyBuf.byteLength) } : {}),
            },
            rejectUnauthorized: false,
            timeout: timeoutMs,
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c) => chunks.push(Buffer.from(c)));
            res.on('end', () => {
              const fullBuf = Buffer.concat(chunks);
              const status = res.statusCode || 500;
              resolve({
                ok: status >= 200 && status < 300,
                status,
                statusText: res.statusMessage || '',
                headers: res.headers,
                text: async () => fullBuf.toString('utf8'),
                json: async () => JSON.parse(fullBuf.toString('utf8')),
                arrayBuffer: async () =>
                  fullBuf.buffer.slice(fullBuf.byteOffset, fullBuf.byteOffset + fullBuf.byteLength),
              });
            });
          }
        );
        req.on('error', reject);
        req.on('timeout', () => {
          req.destroy(new Error('Stalwart HTTPS request timed out'));
        });
        if (bodyBuf) req.write(bodyBuf);
        req.end();
      });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function getStalwartConfig() {
  const baseUrl = (process.env.STALWART_BASE_URL || 'https://mx.revlet.me').replace(/\/+$/, '');
  const user = (process.env.STALWART_ADMIN_USER || '').trim();
  const pass = (process.env.STALWART_ADMIN_TOKEN || '').trim();

  if (!user || !pass) {
    throw new Error(
      'Stalwart admin credentials (STALWART_ADMIN_USER / STALWART_ADMIN_TOKEN) are not configured.'
    );
  }

  const authHeader = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
  return { baseUrl, user, pass, authHeader };
}

export async function callStalwartJmap(
  methodCalls: any[],
  using = ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission', 'urn:stalwart:jmap']
) {
  const { baseUrl, authHeader } = getStalwartConfig();
  const res = await stalwartFetch(`${baseUrl}/jmap/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader,
    },
    body: JSON.stringify({ using, methodCalls }),
    timeoutMs: 7000,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Stalwart JMAP HTTP ${res.status}: ${errText || res.statusText}`);
  }

  return res.json();
}

export async function getJmapSessionMetadata() {
  const { baseUrl, authHeader } = getStalwartConfig();
  const res = await stalwartFetch(`${baseUrl}/.well-known/jmap`, {
    method: 'GET',
    headers: { Authorization: authHeader },
    timeoutMs: 5000,
  });
  if (!res.ok) {
    throw new Error(`JMAP session HTTP ${res.status}`);
  }
  return res.json();
}

export function buildJmapBlobUrl(
  template: string | undefined,
  fallbackPath: string,
  params: { accountId: string; blobId?: string; name?: string; type?: string }
): string {
  const { baseUrl } = getStalwartConfig();
  if (template) {
    let url = template
      .replace('{accountId}', encodeURIComponent(params.accountId))
      .replace('{blobId}', encodeURIComponent(params.blobId || ''))
      .replace('{name}', encodeURIComponent(params.name || 'file'))
      .replace('{type}', encodeURIComponent(params.type || 'application/octet-stream'));
    if (url.startsWith('/')) {
      url = `${baseUrl}${url}`;
    }
    return url;
  }
  return `${baseUrl}${fallbackPath}`;
}

export function matchStalwartAccountByEmail(
  accList: any[],
  domList: any[],
  email: string
): any | undefined {
  const cleanEmail = email.toLowerCase().trim();
  const [, domain] = cleanEmail.split('@');
  if (!domain) return undefined;

  const domMap = new Map<string, string>();
  for (const d of domList) {
    if (d.id && d.name) {
      domMap.set(String(d.id), String(d.name).toLowerCase());
    }
  }

  // 1. Exact primary email match
  const exact = accList.find(
    (a: any) => (a.emailAddress || '').toLowerCase().trim() === cleanEmail
  );
  if (exact) return exact;

  // 2. Domain-qualified alias match (no domainless fallback)
  return accList.find((a: any) => {
    const aliasesObj = a.aliases;
    if (!aliasesObj || typeof aliasesObj !== 'object') return false;
    return Object.values(aliasesObj).some((al: any) => {
      if (!al || typeof al !== 'object') return false;
      const aliasName = (al.name || '').toLowerCase().trim();
      const aliasDom = al.domainId ? domMap.get(String(al.domainId)) : undefined;
      if (!aliasName || !aliasDom) return false;
      return `${aliasName}@${aliasDom}` === cleanEmail;
    });
  });
}

const accountIdCache = new Map<string, { id: string; cachedAt: number }>();
const CACHE_TTL_MS = 60 * 1000;

export async function resolveStalwartAccountId(email: string): Promise<string | null> {
  const cleanEmail = email.toLowerCase().trim();
  const cached = accountIdCache.get(cleanEmail);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.id;
  }

  try {
    const data = await callStalwartJmap([
      ['x:Account/get', { accountId: 'b', ids: null }, 'accList'],
      ['x:Domain/get', { accountId: 'b', ids: null }, 'domList'],
    ]);
    const responses = data.methodResponses || [];
    const accList: any[] = responses.find((r: any) => r[0] === 'x:Account/get')?.[1]?.list || [];
    const domList: any[] = responses.find((r: any) => r[0] === 'x:Domain/get')?.[1]?.list || [];

    const match = matchStalwartAccountByEmail(accList, domList, cleanEmail);
    if (match && match.id) {
      accountIdCache.set(cleanEmail, { id: match.id, cachedAt: Date.now() });
      return match.id;
    }
    return null;
  } catch (err) {
    console.warn('[JMAP resolveStalwartAccountId] Error:', err);
    return null;
  }
}
