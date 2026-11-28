import { DEFAULT_MAIL_PAGE_SIZE, normalizeMailPageSize } from '@/lib/mail-pagination';

export interface MailSettings {
  pageSize: number;
  undoSendSeconds: number;
  defaultReplyMode: 'reply' | 'reply_all';
  keyboardShortcuts: boolean;
  conversationView: boolean;
  newestOnTop: boolean;
  desktopNotifications: boolean;
  blockedSenders: string[];
  trustedSenders: string[];
}

export interface PersistedUserState {
  settings: MailSettings;
  identityOverrides: Record<string, { name: string; htmlSignature: string }>;
  snippets: Array<{ id: string; title: string; body: string; shortcut?: string }>;
  rules: Array<{
    id: string;
    name: string;
    enabled: boolean;
    matchType: 'all' | 'any';
    conditions: Array<{ field: 'from' | 'to' | 'subject' | 'body'; operator: 'contains' | 'equals'; value: string }>;
    actions: Array<{ type: 'move_to' | 'star' | 'mark_read' | 'trash'; targetMailboxRole?: string }>;
  }>;
  customLabels: Array<{ id: string; name: string; color: string }>;
  snoozedUntilMap: Record<string, string>;
  persisted?: boolean;
}

const DEFAULT_SETTINGS: MailSettings = {
  pageSize: DEFAULT_MAIL_PAGE_SIZE,
  undoSendSeconds: 5,
  defaultReplyMode: 'reply',
  keyboardShortcuts: true,
  conversationView: true,
  newestOnTop: false,
  desktopNotifications: false,
  blockedSenders: [],
  trustedSenders: [],
};

// Shared across Next.js route workers in the same Node process via globalThis
const globalForUserSettings = globalThis as unknown as {
  __revletMailUserStateStore?: Map<string, PersistedUserState>;
};

export const userStateStore: Map<string, PersistedUserState> =
  globalForUserSettings.__revletMailUserStateStore ||
  (globalForUserSettings.__revletMailUserStateStore = new Map<string, PersistedUserState>());

export function getOrInitUserState(email: string): PersistedUserState {
  const key = email.toLowerCase();
  const existing = userStateStore.get(key);
  if (existing) return existing;

  const fresh: PersistedUserState = {
    settings: {
      ...DEFAULT_SETTINGS,
      blockedSenders: [],
      trustedSenders: [],
    },
    identityOverrides: {},
    snippets: [],
    rules: [],
    customLabels: [],
    snoozedUntilMap: {},
    persisted: false,
  };
  userStateStore.set(key, fresh);
  return fresh;
}

export async function fetchPersistedUserState(
  orgId: string | undefined,
  email: string
): Promise<PersistedUserState> {
  const fallback = getOrInitUserState(email);
  if (!orgId) return fallback;

  const controlPlaneUrl = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  if (!internalSecret) return fallback;

  try {
    const res = await fetch(
      `${controlPlaneUrl}/api/mail/v1/user-settings?orgId=${encodeURIComponent(orgId)}&email=${encodeURIComponent(email.toLowerCase())}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${internalSecret}`,
        },
        cache: 'no-store',
      }
    );
    if (!res.ok) return fallback;
    const data = await res.json();
    if (!data?.ok) return fallback;

    const merged: PersistedUserState = {
      settings: {
        ...fallback.settings,
        ...(data.settings || {}),
        pageSize: normalizeMailPageSize(data.settings?.pageSize ?? fallback.settings.pageSize),
        blockedSenders: Array.isArray(data.settings?.blockedSenders)
          ? data.settings.blockedSenders
          : fallback.settings.blockedSenders,
        trustedSenders: Array.isArray(data.settings?.trustedSenders)
          ? data.settings.trustedSenders
          : fallback.settings.trustedSenders,
      },
      identityOverrides:
        data.identityOverrides && typeof data.identityOverrides === 'object'
          ? data.identityOverrides
          : fallback.identityOverrides,
      snippets: Array.isArray(data.snippets) ? data.snippets : fallback.snippets,
      rules: Array.isArray(data.rules) ? data.rules : fallback.rules,
      customLabels: Array.isArray(data.customLabels) ? data.customLabels : fallback.customLabels,
      snoozedUntilMap:
        data.snoozedUntilMap && typeof data.snoozedUntilMap === 'object'
          ? data.snoozedUntilMap
          : fallback.snoozedUntilMap,
      persisted: true,
    };

    userStateStore.set(email.toLowerCase(), merged);
    return merged;
  } catch {
    return fallback;
  }
}

export async function savePersistedUserState(
  orgId: string | undefined,
  email: string,
  state: PersistedUserState
): Promise<void> {
  state.persisted = true;
  userStateStore.set(email.toLowerCase(), state);
  if (!orgId) return;

  const controlPlaneUrl = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  if (!internalSecret) return;

  try {
    await fetch(`${controlPlaneUrl}/api/mail/v1/user-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internalSecret}`,
      },
      body: JSON.stringify({
        orgId,
        email: email.toLowerCase(),
        settings: state.settings,
        identityOverrides: state.identityOverrides,
        snippets: state.snippets,
        rules: state.rules,
        customLabels: state.customLabels,
        snoozedUntilMap: state.snoozedUntilMap,
      }),
    });
  } catch (err) {
    console.warn('[Mail Settings] Failed to persist settings to control plane:', err);
  }
}
