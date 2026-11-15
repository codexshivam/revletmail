export interface VacationResponderSettings {
  isEnabled: boolean;
  subject: string;
  body: string;
  fromDate?: string;
  toDate?: string;
}

export interface MailSettings {
  pageSize: number;
  undoSendSeconds: number;
  defaultReplyMode: 'reply' | 'reply_all';
  keyboardShortcuts: boolean;
  conversationView: boolean;
  newestOnTop: boolean;
  desktopNotifications: boolean;
  vacationResponder: VacationResponderSettings;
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
}

const DEFAULT_SETTINGS: MailSettings = {
  pageSize: 50,
  undoSendSeconds: 10,
  defaultReplyMode: 'reply',
  keyboardShortcuts: true,
  conversationView: true,
  newestOnTop: false,
  desktopNotifications: false,
  vacationResponder: {
    isEnabled: false,
    subject: 'Out of Office',
    body: '',
  },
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
      vacationResponder: { ...DEFAULT_SETTINGS.vacationResponder },
      blockedSenders: [],
      trustedSenders: [],
    },
    identityOverrides: {},
    snippets: [
      {
        id: 'snip-1',
        title: 'Quick Follow-up',
        shortcut: '/followup',
        body: 'Hi there,\n\nJust following up on my previous email. Please let me know if you have any questions or updates.\n\nBest regards,',
      },
      {
        id: 'snip-2',
        title: 'Schedule Meeting',
        shortcut: '/meet',
        body: 'Hi,\n\nWould you be available for a quick 15-minute call this week to discuss this further? Let me know what times work best for you.\n\nThanks,',
      },
    ],
    rules: [],
    customLabels: [],
    snoozedUntilMap: {},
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
        vacationResponder: {
          ...fallback.settings.vacationResponder,
          ...(data.settings?.vacationResponder || {}),
        },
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
      snippets:
        Array.isArray(data.snippets) && data.snippets.length > 0
          ? data.snippets
          : fallback.snippets,
      rules: Array.isArray(data.rules) ? data.rules : fallback.rules,
      customLabels: Array.isArray(data.customLabels) ? data.customLabels : fallback.customLabels,
      snoozedUntilMap:
        data.snoozedUntilMap && typeof data.snoozedUntilMap === 'object'
          ? data.snoozedUntilMap
          : fallback.snoozedUntilMap,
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
