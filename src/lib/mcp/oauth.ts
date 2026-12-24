import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { cache, isUpstashConfigured } from '@/lib/cache/upstash';
import { AccessError, digest, limit, origin, owner, control } from './access';
import { defaults, scopes } from './scopes';

const opaque = () => randomBytes(32).toString('base64url');
const key = z.string().regex(/^[\w-]{43}$/);
export const resource = () => origin() + '/api/mcp';
export const redirect = z.string().max(2048).url().refine(raw => {
  const url = new URL(raw);
  return !url.username && !url.password && !raw.includes('#') && !/[\s\\]/.test(raw)
    && !['code', 'state', 'error', 'iss'].some(s => url.searchParams.has(s))
    && (url.protocol === 'https:' || url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname));
});

export const registration = z.object({
  client_name: z.string().trim().min(1).max(64).regex(/^[^\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+$/).default('MCP client'),
  redirect_uris: z.array(redirect).min(1).max(10),
  token_endpoint_auth_method: z.literal('none').default('none'),
});
export const requestSchema = z.object({
  client_id: key, response_type: z.literal('code'), redirect_uri: redirect,
  code_challenge_method: z.literal('S256'), code_challenge: key, state: z.string().max(1024).optional(),
  resource: z.string().refine(value => value === resource()),
  scope: z.string().max(256).optional().transform(value => value?.trim() ? value.trim().split(/\s+/) : defaults)
    .pipe(z.array(z.enum(scopes)).min(1).max(6)),
});
const exchangeSchema = z.object({
  grant_type: z.literal('authorization_code'), code: key, redirect_uri: redirect, client_id: key,
  code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/), resource: z.string().refine(value => value === resource()),
});
type Client = z.infer<typeof registration>;
type Grant = z.infer<typeof requestSchema> & { identity: ReturnType<typeof owner>; name: string };

export function parameters(query: URLSearchParams) {
  const values = Object.fromEntries(query);
  if (Object.keys(values).length !== query.size) throw new AccessError(400);
  return values;
}
export function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } });
}
export function failure(error: unknown, code: string) {
  const status = error instanceof AccessError ? error.status : error instanceof z.ZodError || error instanceof SyntaxError ? 400 : 503;
  return json({ error: status >= 500 || status === 429 ? 'temporarily_unavailable' : code }, status);
}
export async function throttle(req: Request) {
  if (!isUpstashConfigured) throw new AccessError(503);
  const clientIp = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local';
  await limit('oauth:' + new URL(req.url).pathname + ':' + clientIp, 20);
}
export async function register(data: unknown) {
  const client = registration.parse(data);
  const client_id = opaque();
  await cache.set('mcp:client:' + client_id, client, { ex: 365 * 86400 });
  return { ...client, client_id, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
}

export async function consent(query: URLSearchParams, identity: ReturnType<typeof owner>, decision?: { accept: boolean; allowSend: boolean }) {
  const request = requestSchema.parse(parameters(query));
  const client = await cache.get<Client>('mcp:client:' + request.client_id);
  if (!client?.redirect_uris.includes(request.redirect_uri)) throw new AccessError(400);
  const callback = new URL(request.redirect_uri);
  if (request.state !== undefined) callback.searchParams.set('state', request.state);
  callback.searchParams.set('iss', origin());
  if (decision && !decision.accept) {
    callback.searchParams.set('error', 'access_denied');
    return { location: callback.href };
  }
  const { policy } = await control('mcp', { action: 'list', ...identity });
  if (policy === 'disabled' || (policy !== 'allow' && request.scope.some(s => s === 'mail:write' || s === 'mail:send'))) {
    throw new AccessError(403);
  }
  if (!decision) return { name: client.client_name, destination: callback.origin, email: identity.email, scopes: request.scope };
  if (request.scope.includes('mail:send') && !decision.allowSend) throw new AccessError(403);
  const code = opaque();
  await cache.set('mcp:code:' + digest(code), { ...request, identity, name: client.client_name }, { ex: 120 });
  callback.searchParams.set('code', code);
  return { location: callback.href };
}

export async function exchange(query: URLSearchParams) {
  const values = parameters(query);
  const access_token = 'rv_mcp_' + opaque();
  const refresh_token = 'rv_mcr_' + opaque();
  const hash = digest(access_token);
  const refreshHash = digest(refresh_token);
  const result = { access_token, refresh_token, token_type: 'Bearer' };
  if (values.grant_type === 'refresh_token') {
    const input = z.strictObject({
      grant_type: z.literal('refresh_token'), client_id: key,
      resource: z.literal(resource()).optional(), refresh_token: z.string().regex(/^rv_mcr_[\w-]{43}$/),
    }).parse(values);
    const renewed = await control('mcp', { action: 'refresh', hash, previous: digest(input.refresh_token),
      oauth: { clientId: input.client_id, resource: resource(), refreshHash } });
    return { ...result, expires_in: renewed.expiresIn, scope: renewed.scopes.join(' ') };
  }
  const input = exchangeSchema.parse(values);
  const grant = await cache.getdel<Grant>('mcp:code:' + digest(input.code));
  if (!grant || grant.client_id !== input.client_id || grant.redirect_uri !== input.redirect_uri ||
      grant.resource !== input.resource || grant.code_challenge !== createHash('sha256').update(input.code_verifier).digest('base64url')) {
    throw new AccessError(400);
  }
  await control('mcp', { action: 'create', ...grant.identity, hash, name: 'OAuth · ' + grant.name,
    scopes: grant.scope, days: 'oauth', allowSend: grant.scope.includes('mail:send'),
    oauth: { clientId: grant.client_id, resource: grant.resource, refreshHash } });
  return { ...result, expires_in: 3600, scope: grant.scope.join(' ') };
}
