/**
 * Shared Stalwart JMAP server client with fail-closed credential loading,
 * strict TLS verification, and domain-qualified account resolution.
 */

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
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(`${baseUrl}/jmap/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({ using, methodCalls }),
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Stalwart JMAP HTTP ${res.status}: ${errText || res.statusText}`);
    }

    return res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function getJmapSessionMetadata() {
  const { baseUrl, authHeader } = getStalwartConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${baseUrl}/.well-known/jmap`, {
      method: 'GET',
      headers: { Authorization: authHeader },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`JMAP session HTTP ${res.status}`);
    }
    return res.json();
  } finally {
    clearTimeout(timer);
  }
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
