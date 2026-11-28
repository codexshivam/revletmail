/**
 * Shared Stalwart JMAP server client with fail-closed credential loading,
 * strict TLS verification, and domain-qualified account resolution.
 */

export async function stalwartFetch(
  urlStr: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Buffer | ReadableStream<Uint8Array>;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {}
): Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  headers: Record<string, string | string[] | undefined>;
  body: ReadableStream<Uint8Array> | null;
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
      signal: options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal,
      ...(options.body instanceof ReadableStream ? { duplex: 'half' } : {}),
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
      body: res.body,
      text: () => res.text(),
      json: () => res.json(),
      arrayBuffer: () => res.arrayBuffer(),
    };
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
const CACHE_TTL_MS = 5 * 60 * 1000;

export class StalwartResolutionError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(message: string, status = 503, retryable = true) {
    super(message);
    this.name = 'StalwartResolutionError';
    this.status = status;
    this.retryable = retryable;
  }
}

export function invalidateStalwartAccountCache(email: string, orgId?: string, userId?: string): void {
  const cleanEmail = email.toLowerCase().trim();
  accountIdCache.delete(cleanEmail);
  if (orgId && userId) {
    accountIdCache.delete(`${orgId}::${userId}::${cleanEmail}`);
  }
}

async function backfillStalwartAccountId(
  orgId: string,
  userId: string,
  stalwartAccountId: string
): Promise<void> {
  const controlPlaneUrl = (
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  ).replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  if (!internalSecret || !orgId || !userId || !stalwartAccountId) return;
  try {
    await fetch(`${controlPlaneUrl}/api/mail/v1/session`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internalSecret}`,
      },
      body: JSON.stringify({ orgId, userId, stalwartAccountId }),
      cache: 'no-store',
    });
  } catch {
    // Non-fatal backfill failure; next request will retry if needed
  }
}

/**
 * Resolves the immutable Stalwart account ID for a verified session.
 * 1. Uses session.stalwartAccountId directly (0 Stalwart calls on cold start).
 * 2. Falls back to process-local cache keyed by tenant + user + email.
 * 3. On miss, queries Stalwart and backfills the mapping to the control plane.
 * 4. Throws StalwartResolutionError (retryable 503) on upstream failures so outages
 *    never render as an empty inbox.
 */
export async function resolveStalwartAccountIdForSession(session: {
  orgId?: string;
  userId?: string;
  email: string;
  stalwartAccountId?: string;
}): Promise<string> {
  const cleanEmail = session.email.toLowerCase().trim();
  const scopedKey =
    session.orgId && session.userId
      ? `${session.orgId}::${session.userId}::${cleanEmail}`
      : cleanEmail;

  if (session.stalwartAccountId && session.stalwartAccountId.trim()) {
    const id = session.stalwartAccountId.trim();
    accountIdCache.set(scopedKey, { id, cachedAt: Date.now() });
    accountIdCache.set(cleanEmail, { id, cachedAt: Date.now() });
    return id;
  }

  const cached = accountIdCache.get(scopedKey) || accountIdCache.get(cleanEmail);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.id;
  }

  try {
    // Fast targeted lookup via x:Account/query before falling back to full scan
    let resolvedId: string | null = null;
    try {
      const qData = await callStalwartJmap([
        ['x:Account/query', { accountId: 'b', filter: { text: cleanEmail }, limit: 10 }, 'accQ'],
      ]);
      const qIds: string[] =
        qData.methodResponses?.find((r: any) => r[0] === 'x:Account/query')?.[1]?.ids || [];
      if (qIds.length > 0) {
        const gData = await callStalwartJmap([
          ['x:Account/get', { accountId: 'b', ids: qIds }, 'accG'],
          ['x:Domain/get', { accountId: 'b', ids: null }, 'domList'],
        ]);
        const gRes = gData.methodResponses || [];
        const qAccList: any[] = gRes.find((r: any) => r[0] === 'x:Account/get')?.[1]?.list || [];
        const qDomList: any[] = gRes.find((r: any) => r[0] === 'x:Domain/get')?.[1]?.list || [];
        const qMatch = matchStalwartAccountByEmail(qAccList, qDomList, cleanEmail);
        if (qMatch?.id) resolvedId = String(qMatch.id);
      }
    } catch {
      // Fallback to full list below if x:Account/query is unavailable
    }

    if (!resolvedId) {
      const data = await callStalwartJmap([
        ['x:Account/get', { accountId: 'b', ids: null }, 'accList'],
        ['x:Domain/get', { accountId: 'b', ids: null }, 'domList'],
      ]);
      const responses = data.methodResponses || [];
      const accList: any[] = responses.find((r: any) => r[0] === 'x:Account/get')?.[1]?.list || [];
      const domList: any[] = responses.find((r: any) => r[0] === 'x:Domain/get')?.[1]?.list || [];

      const match = matchStalwartAccountByEmail(accList, domList, cleanEmail);
      if (match && match.id) {
        resolvedId = String(match.id);
      }
    }

    if (resolvedId) {
      accountIdCache.set(scopedKey, { id: resolvedId, cachedAt: Date.now() });
      accountIdCache.set(cleanEmail, { id: resolvedId, cachedAt: Date.now() });
      if (session.orgId && session.userId) {
        void backfillStalwartAccountId(session.orgId, session.userId, resolvedId);
      }
      return resolvedId;
    }
    throw new StalwartResolutionError('Mailbox account not found on mail server.', 503, true);
  } catch (err: any) {
    if (err instanceof StalwartResolutionError) throw err;
    console.warn('[JMAP resolveStalwartAccountIdForSession] Error:', err);
    throw new StalwartResolutionError(
      'Mail server temporarily unavailable. Please retry.',
      503,
      true
    );
  }
}

export async function resolveStalwartAccountId(email: string): Promise<string | null> {
  try {
    return await resolveStalwartAccountIdForSession({ email });
  } catch {
    return null;
  }
}
