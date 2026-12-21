type LoginData = {
  organization: { id: string; enforceMfa: boolean };
  mailbox: {
    id: string;
    primaryEmail: string;
    sessionsRevokedAt: number;
    role?: string;
    stalwartAccountId?: string | null;
  };
  mfa: { enabled: boolean; methods: string[] };
};

type LoginResult = { ok: true; data: LoginData } | {
  ok: false;
  status: 400 | 401 | 403 | 429 | 503;
  error: string;
  retryAfterSec?: number;
};

export const temporaryLoginFailure = (): Extract<LoginResult, { ok: false }> => ({
  ok: false, status: 503,
  error: 'Sign-in is temporarily unavailable. Please try again.',
  retryAfterSec: 10,
});

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;

export async function readControlPlaneLogin(request: () => Promise<Response>): Promise<LoginResult> {
  try {
    const response = await request();
    switch (response.status) {
      case 400: return { ok: false, status: 400, error: 'The sign-in request was not accepted.' };
      case 401: return { ok: false, status: 401, error: 'Invalid email or password.' };
      case 403: return { ok: false, status: 403, error: 'Sign-in was not permitted.' };
      case 429: {
        const value = response.headers.get('Retry-After') ?? '';
        const delay = /^\d+$/.test(value) ? Number(value) : 0;
        return {
          ok: false, status: 429, error: 'Too many sign-in attempts. Please wait and try again.',
          retryAfterSec: Number.isSafeInteger(delay) && delay > 0 ? delay : 1,
        };
      }
    }
    if (response.status !== 200) return temporaryLoginFailure();
    const body = record(await response.json());
    const organization = record(body?.organization);
    const mailbox = record(body?.mailbox);
    const mfa = record(body?.mfa);
    if (body?.ok !== true ||
        !organization || typeof organization.id !== 'string' || !organization.id.trim() ||
        typeof organization.enforceMfa !== 'boolean' ||
        !mailbox || typeof mailbox.id !== 'string' || !mailbox.id.trim() ||
        typeof mailbox.primaryEmail !== 'string' || !mailbox.primaryEmail.trim() ||
        typeof mailbox.sessionsRevokedAt !== 'number' ||
        !Number.isSafeInteger(mailbox.sessionsRevokedAt) || mailbox.sessionsRevokedAt < 0 ||
        !mfa || typeof mfa.enabled !== 'boolean' || !Array.isArray(mfa.methods) ||
        !mfa.methods.every((method) => typeof method === 'string' && method.trim().length > 0) ||
        mfa.enabled !== (mfa.methods.length > 0)) {
      return temporaryLoginFailure();
    }
    return {
      ok: true,
      data: {
        organization: { id: organization.id, enforceMfa: organization.enforceMfa },
        mailbox: {
          id: mailbox.id,
          primaryEmail: mailbox.primaryEmail,
          sessionsRevokedAt: mailbox.sessionsRevokedAt,
          ...(typeof mailbox.role === 'string' && mailbox.role.trim() ? { role: mailbox.role } : {}),
          ...(typeof mailbox.stalwartAccountId === 'string' ? { stalwartAccountId: mailbox.stalwartAccountId } : {}),
        },
        mfa: { enabled: mfa.enabled, methods: mfa.methods as string[] },
      },
    };
  } catch {
    return temporaryLoginFailure();
  }
}
