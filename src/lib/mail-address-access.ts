import type { SharedMailboxAccess } from '@/lib/session';

export function normalizeAddress(value: unknown): string {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  return (raw.match(/<([^<>]+)>/)?.[1] ?? raw).trim().toLowerCase();
}

export function normalizeAddresses(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map(normalizeAddress).filter(Boolean))];
}

export function sharedMailboxAddresses(mailbox: { email: string; aliases?: string[] }): string[] {
  return normalizeAddresses([mailbox.email, ...normalizeAddresses(mailbox.aliases)]);
}

export function senderAddresses(primary: string, aliases: unknown, grants: SharedMailboxAccess[] = []): Set<string> {
  const allowed = new Set(normalizeAddresses([primary, ...normalizeAddresses(aliases)]));
  for (const [address, grant] of sharedMailboxGrantIndex(grants)) {
    if (grant.accessLevel === 'FULL_ACCESS' || grant.accessLevel === 'SEND_AS') allowed.add(address);
  }
  return allowed;
}

export function sharedMailboxGrantIndex(grants: SharedMailboxAccess[]): Map<string, SharedMailboxAccess> {
  const index = new Map<string, SharedMailboxAccess>();
  const ambiguous = new Set<string>();
  for (const grant of grants) {
    if (!grant || !['FULL_ACCESS', 'READ_ONLY', 'SEND_AS'].includes(grant.accessLevel)) continue;
    for (const address of sharedMailboxAddresses(grant)) {
      if (ambiguous.has(address)) continue;
      const existing = index.get(address);
      if (!existing) {
        index.set(address, grant);
      } else if (existing.id !== grant.id || existing.accessLevel !== grant.accessLevel) {
        ambiguous.add(address);
        index.delete(address);
      }
    }
  }
  return index;
}

export function canMutateSharedRecipients(
  recipients: unknown[],
  shared: ReadonlySet<string>,
  grants: ReadonlyMap<string, SharedMailboxAccess>,
): boolean {
  return normalizeAddresses(recipients).every(address =>
    !shared.has(address) || grants.get(address)?.accessLevel === 'FULL_ACCESS');
}

export type MailSessionEndReason = 'paused' | 'suspended' | 'inactive_domain' | 'revoked';

export function mailSessionEndReason(status: unknown): MailSessionEndReason {
  return status === 'paused' || status === 'suspended' || status === 'inactive_domain' ? status : 'revoked';
}
