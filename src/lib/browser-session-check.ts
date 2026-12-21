export type MailSessionCheck<T> =
  | { kind: 'verified'; user: T }
  | { kind: 'rejected' | 'mfa-required' | 'unavailable' };

export async function checkBrowserMailSession<T extends { mfaPending?: boolean }>(
  request: typeof fetch = fetch,
): Promise<MailSessionCheck<T>> {
  try {
    const response = await request('/api/auth/me', { cache: 'no-store' });
    if (response.status === 401) return { kind: 'rejected' };
    if (response.status === 403) {
      const body = await response.json().catch(() => null);
      return { kind: body?.mfaPending === true ? 'mfa-required' : 'rejected' };
    }
    if (!response.ok) return { kind: 'unavailable' };
    const data = await response.json();
    if (data?.ok !== true || typeof data.user?.userId !== 'string' ||
      typeof data.user?.orgId !== 'string' || typeof data.user?.email !== 'string') {
      return { kind: 'unavailable' };
    }
    return data.user.mfaPending
      ? { kind: 'mfa-required' }
      : { kind: 'verified', user: data.user };
  } catch {
    return { kind: 'unavailable' };
  }
}

export function getMailSessionView(input: {
  loading: boolean;
  hasUser: boolean;
  userMfaPending: boolean;
  unavailable: boolean;
  mfaRequired: boolean;
}): 'loading' | 'mailbox' | 'retry' | 'login' | 'mfa' {
  if (input.loading) return 'loading';
  if (input.hasUser && !input.userMfaPending) return 'mailbox';
  if (input.unavailable) return 'retry';
  return input.mfaRequired || input.userMfaPending ? 'mfa' : 'login';
}
