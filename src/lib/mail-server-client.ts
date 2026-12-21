/**
 * Shared Stalwart JMAP server client with fail-closed credential loading,
 * strict TLS verification, and domain-qualified account resolution.
 */

async function fetchStalwart(
  urlStr: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Buffer | ReadableStream<Uint8Array>;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {},
  redirect: 'error' | 'manual' = 'error',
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
  const timeout = AbortSignal.timeout(timeoutMs);

  {
    const res = await fetch(urlStr, {
      method,
      headers,
      body: options.body ? (options.body as any) : undefined,
      cache: 'no-store',
      redirect,
      signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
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
  }
}

export function stalwartFetch(url: string, options?: Parameters<typeof fetchStalwart>[1]) {
  return fetchStalwart(url, options);
}

export function getStalwartConfig() {
  const baseUrl = (process.env.STALWART_BASE_URL || 'https://mx.revlet.me').replace(/\/+$/, '');
  if (new URL(baseUrl).protocol !== 'https:') {
    throw new Error('Stalwart requires HTTPS.');
  }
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

export type JmapMethodCall = [string, Record<string, unknown>, string];
export type JmapMethodResponse<T = Record<string, any>> = [string, T, string];

const READ_ONLY_JMAP_METHODS = new Set([
  'Email/get',
  'Email/query',
  'Email/changes',
  'Mailbox/get',
  'Thread/get',
  'Identity/get',
  'SieveScript/get',
]);

const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_OPEN_MS = 30_000;
const circuitState = {
  consecutiveFailures: 0,
  openUntilMs: 0,
};

function recordStalwartSuccess() {
  circuitState.consecutiveFailures = 0;
  circuitState.openUntilMs = 0;
}

function recordStalwartFailure() {
  circuitState.consecutiveFailures += 1;
  if (circuitState.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
    circuitState.openUntilMs = Date.now() + CIRCUIT_OPEN_MS;
  }
}

export async function callStalwartJmap(
  methodCalls: JmapMethodCall[],
  using = ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission', 'urn:stalwart:jmap']
): Promise<{ methodResponses?: JmapMethodResponse[]; [key: string]: unknown }> {
  if (Date.now() < circuitState.openUntilMs) {
    throw new Error('Stalwart JMAP circuit breaker is open; retrying shortly.');
  }

  const { baseUrl, authHeader } = getStalwartConfig();
  const isReadOnlyBatch =
    Array.isArray(methodCalls) &&
    methodCalls.length > 0 &&
    methodCalls.every((call) => Array.isArray(call) && typeof call[0] === 'string' && READ_ONLY_JMAP_METHODS.has(call[0]));

  const maxAttempts = isReadOnlyBatch ? 3 : 1;
  let lastError: unknown;
  let res: Awaited<ReturnType<typeof stalwartFetch>> | null = null;

  for (let attemptIdx = 0; attemptIdx < maxAttempts; attemptIdx++) {
    try {
      res = await stalwartFetch(`${baseUrl}/jmap/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authHeader,
        },
        body: JSON.stringify({ using, methodCalls }),
        timeoutMs: 7000,
      });

      if (res.status >= 500) {
        recordStalwartFailure();
        if (isReadOnlyBatch && [502, 503, 504].includes(res.status) && attemptIdx < maxAttempts - 1) {
          const backoffMs = 100 * Math.pow(2, attemptIdx) + Math.floor(Math.random() * 60);
          await new Promise((resolve) => setTimeout(resolve, backoffMs));
          continue;
        }
      } else {
        recordStalwartSuccess();
      }
      break;
    } catch (err) {
      lastError = err;
      recordStalwartFailure();
      if (attemptIdx < maxAttempts - 1) {
        const backoffMs = 100 * Math.pow(2, attemptIdx) + Math.floor(Math.random() * 60);
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        continue;
      }
      throw err;
    }
  }

  if (!res) {
    throw lastError instanceof Error ? lastError : new Error('Stalwart JMAP request failed.');
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Stalwart JMAP HTTP ${res.status}: ${errText || res.statusText}`);
  }

  return res.json();
}

export async function getJmapSessionMetadata() {
  const { baseUrl, authHeader } = getStalwartConfig();
  const discoveryOptions = {
    method: 'GET',
    headers: { Authorization: authHeader },
    timeoutMs: 5000,
  };
  let res = await fetchStalwart(`${baseUrl}/.well-known/jmap`, discoveryOptions, 'manual');
  // Stalwart can redirect discovery to this exact local endpoint. Never follow
  // a provider-supplied URL or retry a second redirect with privileged credentials.
  if ([307, 308].includes(res.status) && res.headers.location === '/jmap/session') {
    res = await stalwartFetch(`${baseUrl}/jmap/session`, discoveryOptions);
  }
  if (!res.ok) {
    throw new Error(`JMAP session HTTP ${res.status}`);
  }
  return res.json();
}

export async function getMailboxMessageBlob(
  accountId: string, messageId: string, blobId: string, kind: 'message' | 'attachment' | 'either',
) {
  if (!/^[A-Za-z0-9_-]{1,255}$/.test(messageId)) return null;
  const response = await callStalwartJmap([['Email/get', {
    accountId, ids: [messageId], properties: ['id', 'blobId', 'size', 'attachments'],
  }, 'blobOwner']]);
  const result = response.methodResponses?.find(([method, , tag]: [string, unknown, string]) =>
    method === 'Email/get' && tag === 'blobOwner')?.[1];
  if (result?.accountId !== accountId || !Array.isArray(result.list)) {
    throw new Error('Could not verify blob ownership');
  }
  const message = result.list.find((item: { id: string }) => item.id === messageId);
  if (kind !== 'attachment' && message?.blobId === blobId) {
    return { original: true, size: message.size, name: null, type: 'message/rfc822' };
  }
  if (kind === 'message' || !Array.isArray(message?.attachments)) return null;
  const part = message.attachments.find((item: { blobId: string }) => item.blobId === blobId);
  return part ? { original: false, size: part.size, name: part.name, type: part.type } : null;
}

export function buildJmapBlobUrl(
  template: string | undefined,
  fallbackPath: string,
  params: { accountId: string; blobId?: string; name?: string; type?: string }
): string {
  const { baseUrl } = getStalwartConfig();
  const path = (template || fallbackPath)
    .replace('{accountId}', encodeURIComponent(params.accountId))
    .replace('{blobId}', encodeURIComponent(params.blobId || ''))
    .replace('{name}', encodeURIComponent(params.name || 'file'))
    .replace('{type}', encodeURIComponent(params.type || 'application/octet-stream'));
  const url = new URL(path, baseUrl);
  if (url.origin !== new URL(baseUrl).origin || url.username || url.password) {
    throw new Error('Untrusted mail blob URL.');
  }
  return url.href;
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

  // 1. Exact primary email match (via emailAddress, emails[], full name, or canonical name + domainId)
  const exact = accList.find((a: any) => {
    if ((a.emailAddress || '').toLowerCase().trim() === cleanEmail) return true;
    if (Array.isArray(a.emails) && a.emails.some((e: any) => String(e || '').toLowerCase().trim() === cleanEmail)) return true;
    const accName = (a.name || '').toLowerCase().trim();
    if (accName === cleanEmail) return true;
    const accDom = a.domainId ? domMap.get(String(a.domainId)) : undefined;
    return Boolean(accName && accDom && `${accName}@${accDom}` === cleanEmail);
  });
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
const CACHE_TTL_MS = 15_000;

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
      cache: 'no-store', signal: AbortSignal.timeout(5000),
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
      ? `${session.orgId}::${session.userId}::${cleanEmail}::${session.stalwartAccountId || ''}`
      : '';

  if (accountIdCache.size >= 2048) accountIdCache.clear();

  const cached = accountIdCache.get(scopedKey);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.id;
  }

  try {
    // Fast targeted lookup via x:Account/query before falling back to full scan
    let resolvedId: string | null = null;
    const authoritativeId = session.stalwartAccountId;
    if (authoritativeId) {
      const result = await callStalwartJmap([
        ['x:Account/get', { accountId: 'b', ids: [authoritativeId] }, 'boundAccount'],
      ]);
      const resps = result.methodResponses || [];
      const accList: any[] = resps.find(([name, , tag]: any) => name === 'x:Account/get' && tag === 'boundAccount')?.[1]?.list || [];
      const directMatch = accList.find(
        (acc: any) =>
          String(acc?.id) === String(authoritativeId) &&
          (acc?.emailAddress || '').toLowerCase().trim() === cleanEmail
      );
      if (directMatch) {
        if (scopedKey) accountIdCache.set(scopedKey, { id: authoritativeId, cachedAt: Date.now() });
        return authoritativeId;
      }

      if (accList.length > 0) {
        const domResult = await callStalwartJmap([
          ['x:Domain/get', { accountId: 'b', ids: null }, 'domList'],
        ]);
        const domList: any[] = (domResult.methodResponses || []).find(([name, , tag]: any) => name === 'x:Domain/get' && tag === 'domList')?.[1]?.list || [];
        const matched = matchStalwartAccountByEmail(accList, domList, cleanEmail);
        if (matched && String(matched.id) === String(authoritativeId)) {
          if (scopedKey) accountIdCache.set(scopedKey, { id: authoritativeId, cachedAt: Date.now() });
          return authoritativeId;
        }
        console.error('[JMAP resolveStalwartAccountIdForSession] Stale or mismatched authoritativeId; falling back to email lookup', {
          authoritativeId,
          accId: accList[0]?.id,
          accType: accList[0]?.['@type'],
          accKeys: Object.keys(accList[0] || {}),
          hasEmailAddress: Boolean(accList[0]?.emailAddress),
          hasName: Boolean(accList[0]?.name),
          hasDomainId: Boolean(accList[0]?.domainId),
          domCount: domList.length,
        });
      }
    }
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
      if (match?.id) {
        resolvedId = String(match.id);
      }
    }

    if (resolvedId) {
      if (scopedKey) accountIdCache.set(scopedKey, { id: resolvedId, cachedAt: Date.now() });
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
