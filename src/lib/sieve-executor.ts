import type { JmapEmail, JmapFolderRole } from '@/types/schema';
import type { PersistedUserState } from '@/lib/user-settings-store';

export type SieveRule = PersistedUserState['rules'][number];

export function evaluateSieveRuleConditions(email: JmapEmail, rule: SieveRule): boolean {
  const results = rule.conditions.map((condition) => {
    const value = condition.value.trim().toLowerCase();
    if (!value) return false;
    const candidates = {
      from: [
        ...(email.from.name ? [`${email.from.name} <${email.from.email}>`, email.from.name] : []),
        email.from.email,
      ],
      to: [
        email.deliveredTo,
        ...[...email.to, ...(email.cc ?? [])].flatMap((address) => [
          ...(address.name ? [`${address.name} <${address.email}>`, address.name] : []),
          address.email,
        ]),
      ],
      body: [email.bodyText || email.bodyHtml.replace(/<[^>]*>/g, ' ')],
      subject: [email.subject],
    }[condition.field];

    return Boolean(
      candidates?.some((candidate) => {
        const text = (candidate || '').toLowerCase();
        if (condition.operator === 'equals') return text === value;
        if (condition.operator === 'starts_with') return text.startsWith(value);
        return text.includes(value);
      }),
    );
  });

  return rule.matchType === 'any' ? results.some(Boolean) : results.every(Boolean);
}

const VALID_TARGET_FOLDERS = new Set(['archive', 'inbox', 'sent', 'drafts', 'spam', 'trash']);

export async function executeSieveRulesOnMessages(params: {
  messages: JmapEmail[];
  rules: SieveRule[];
  isCancelled: () => boolean;
  loadFullMessage: (id: string) => Promise<JmapEmail | undefined>;
  toggleStar: (id: string, starred: boolean) => Promise<boolean>;
  markRead: (id: string) => Promise<boolean>;
  moveToFolder: (id: string, folder: JmapFolderRole) => Promise<boolean>;
}): Promise<{ matched: number; updated: number; failed: number; cancelled: boolean }> {
  let matched = 0;
  let updated = 0;
  let failed = 0;

  for (const email of params.messages) {
    if (params.isCancelled()) return { matched, updated, failed, cancelled: true };
    let current = email;
    let didMatch = false;
    let changed = false;
    let hadFailure = false;

    for (const rule of params.rules) {
      if (rule.conditions.some((c) => c.field === 'body') && current.isSummaryOnly) {
        const loaded = await params.loadFullMessage(email.id);
        if (!loaded || loaded.id !== email.id || loaded.bodyTruncated) {
          hadFailure = true;
          continue;
        }
        current = { ...current, bodyText: loaded.bodyText, bodyHtml: loaded.bodyHtml, isSummaryOnly: false };
      }

      if (!evaluateSieveRuleConditions(current, rule)) continue;
      didMatch = true;

      for (const action of rule.actions) {
        if (params.isCancelled()) return { matched, updated, failed, cancelled: true };
        let ok: boolean;
        if (action.type === 'star') {
          if (current.isFlagged) continue;
          ok = await params.toggleStar(email.id, true);
          if (ok) current = { ...current, isFlagged: true };
        } else if (action.type === 'mark_read') {
          if (!current.isUnread) continue;
          ok = await params.markRead(email.id);
          if (ok) current = { ...current, isUnread: false };
        } else {
          const target =
            action.type === 'trash'
              ? 'trash'
              : action.targetMailboxRole === 'junk'
                ? 'spam'
                : action.targetMailboxRole;
          if (target === current.folder) continue;
          ok = Boolean(
            target &&
              VALID_TARGET_FOLDERS.has(target) &&
              (await params.moveToFolder(email.id, target as JmapFolderRole)),
          );
          if (ok) current = { ...current, folder: target as JmapFolderRole };
        }
        changed ||= ok;
        hadFailure ||= !ok;
        if (ok && (current.folder === 'spam' || current.folder === 'trash')) break;
      }

      if (current.folder === 'spam' || current.folder === 'trash') break;
    }

    if (didMatch) matched++;
    if (changed) updated++;
    if (hadFailure) failed++;
  }

  return { matched, updated, failed, cancelled: false };
}
