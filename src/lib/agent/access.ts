import { createHash } from 'node:crypto';
import { enforceRateLimit } from '@/lib/cache/upstash';
import { boundedBytes } from '@/lib/mcp/access';

export const AGENT_KEY_RE = /^rv_ag_[\w-]{43}$/;

export function isValidAgentKeyFormat(raw: string): boolean {
  return AGENT_KEY_RE.test(raw);
}

export function hashAgentKey(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

const CODE_CONTEXT_RE =
  /(?:code|otp|pin|passcode|verification|verify|token|security)\D{0,24}\b([0-9]{4,8})\b/gi;
const URL_RE = /https:\/\/[^\s<>"')\]}]+/gi;
const VERIFY_LINK_RE = /(?:verify|confirm|login|signin|sign-in|magic|auth|reset|activate|token|code)/i;
const IGNORED_LINK_RE = /(?:unsubscribe|privacy|terms|mailto:|preferences|help\.|support\.)/i;

export function extractVerificationCodes(text: string): { codes: string[]; links: string[] } {
  const input = (text || '').slice(0, 20_000);
  const codes = new Set<string>();
  const links = new Set<string>();

  for (const match of input.matchAll(CODE_CONTEXT_RE)) {
    const candidate = match[1];
    if (candidate && codes.size < 5) codes.add(candidate);
  }
  for (const match of input.matchAll(URL_RE)) {
    const raw = match[0].replace(/[.,;:!?]+$/, '');
    if (VERIFY_LINK_RE.test(raw) && !IGNORED_LINK_RE.test(raw) && links.size < 5) {
      links.add(raw);
    }
  }
  return { codes: [...codes], links: [...links] };
}

export class AgentApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string
  ) {
    super(message);
    this.name = 'AgentApiError';
  }
}

export type AgentScope =
  | 'agent:inboxes'
  | 'agent:read'
  | 'agent:draft'
  | 'agent:send'
  | 'agent:write';

export interface AgentPrincipal {
  hash: string;
  orgId: string;
  orgEnabled: boolean;
  agentId: string;
  agentName: string;
  apiKeyId: string;
  policy: 'allow' | 'draft-only' | 'disabled';
  scopes: AgentScope[];
  allowedRecipientDomains: string[];
  maxInboxes: number;
  activeInboxes: number;
  dailySendLimit: number;
  dailySentToday: number;
  quota: { plan: string; dailyRemaining: number; monthlyRemaining: number };
}

export function jsonNoStore(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function handleAgentError(err: unknown) {
  if (err instanceof AgentApiError) {
    return jsonNoStore(
      { ok: false, error: err.message, ...(err.code ? { code: err.code } : {}) },
      err.status
    );
  }
  if (err instanceof SyntaxError) {
    return jsonNoStore({ ok: false, error: 'Invalid JSON request body.' }, 400);
  }
  return jsonNoStore({ ok: false, error: 'Agent service unavailable.' }, 503);
}

export async function readAgentJsonBody(req: Request, maxBytes = 128 * 1024) {
  try {
    const bytes = await boundedBytes(req.body, maxBytes);
    return JSON.parse(bytes.toString('utf8'));
  } catch (err) {
    if (err instanceof SyntaxError) throw new AgentApiError(400, 'Invalid JSON request body.');
    throw new AgentApiError(413, 'Request payload too large.');
  }
}

export async function agentControl<T = Record<string, any>>(body: object): Promise<T> {
  const secret = process.env.REVLET_MAIL_INTERNAL_SECRET?.trim();
  if (!secret) throw new AgentApiError(503, 'Agent service unavailable.');
  const url = new URL(
    '/api/mail/v1/agents',
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  );
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  ) {
    throw new AgentApiError(503, 'Agent service unavailable.');
  }
  const res = await fetch(url, {
    method: 'POST',
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + secret,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AgentApiError(
      res.status,
      typeof data?.error === 'string' ? data.error : 'Agent request rejected.',
      typeof data?.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export function logAgentEvent(
  hash: string,
  payload: {
    eventAction:
      | 'inbox.created'
      | 'inbox.retired'
      | 'email.sent'
      | 'email.drafted'
      | 'email.received'
      | 'email.read'
      | 'email.updated'
      | 'policy.blocked';
    status?: 'ok' | 'blocked' | 'error';
    summary: string;
    inboxId?: string | null;
    inboxEmail?: string | null;
    metadata?: Record<string, unknown>;
  }
) {
  void agentControl({
    action: 'record_activity',
    hash,
    ...payload,
  }).catch(() => {});
}

export async function authenticateAgent(req: Request): Promise<AgentPrincipal> {
  const clientIp = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local';
  const ipRate = await enforceRateLimit({ bucket: 'agent_api', key: 'ip:' + clientIp, limit: 300, windowSec: 60 });
  if (!ipRate.allowed) throw new AgentApiError(429, 'Rate limit exceeded. Retry later.');

  const authHeader = req.headers.get('authorization') || '';
  const match = /^Bearer (rv_ag_[\w-]{43})$/.exec(authHeader);
  if (!match || !isValidAgentKeyFormat(match[1])) {
    throw new AgentApiError(401, 'Valid Bearer rv_ag_ access key required.');
  }

  const hash = hashAgentKey(match[1]);
  const keyRate = await enforceRateLimit({ bucket: 'agent_api', key: 'key:' + hash, limit: 120, windowSec: 60 });
  if (!keyRate.allowed) throw new AgentApiError(429, 'Rate limit exceeded. Retry later.');

  const verified = await agentControl<Omit<AgentPrincipal, 'hash'>>({
    action: 'verify',
    hash,
  });

  return { hash, ...verified };
}

export function assertAgentScope(principal: AgentPrincipal, scope: AgentScope) {
  if (principal.policy === 'disabled' || !principal.orgEnabled) {
    throw new AgentApiError(403, 'Agent access is disabled.');
  }
  if (!principal.scopes.includes(scope)) {
    throw new AgentApiError(403, `Missing required permission: ${scope}.`);
  }
}
