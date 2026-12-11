import { DEFAULT_MAIL_PAGE_SIZE, normalizeMailPageSize } from '@/lib/mail-pagination';

export interface ImapPopSettings {
  popStatus: 'disabled' | 'all' | 'from_now';
  popDeleteBehavior: 'keep' | 'mark_read' | 'archive' | 'delete';
  imapEnabled: boolean;
  imapAutoExpunge: boolean;
  imapExpungeAction: 'archive' | 'trash' | 'delete_forever';
  imapFolderSizeLimit: 'unlimited' | 1000 | 2000 | 5000 | 10000;
}

export interface OrgImapPopPolicy {
  externalClientsEnabled: boolean;
  allowUserOverride: boolean;
  enforcedSettings?: ImapPopSettings | null;
}

export const DEFAULT_IMAP_POP_SETTINGS: ImapPopSettings = {
  popStatus: 'disabled',
  popDeleteBehavior: 'keep',
  imapEnabled: true,
  imapAutoExpunge: true,
  imapExpungeAction: 'archive',
  imapFolderSizeLimit: 'unlimited',
};

export function normalizeImapPopSettings(raw: unknown, fallback = DEFAULT_IMAP_POP_SETTINGS): ImapPopSettings {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const popStatus =
    input.popStatus === 'all' || input.popStatus === 'from_now' || input.popStatus === 'disabled'
      ? input.popStatus
      : fallback.popStatus;
  const popDeleteBehavior =
    input.popDeleteBehavior === 'keep' ||
    input.popDeleteBehavior === 'mark_read' ||
    input.popDeleteBehavior === 'archive' ||
    input.popDeleteBehavior === 'delete'
      ? input.popDeleteBehavior
      : fallback.popDeleteBehavior;
  const imapEnabled = typeof input.imapEnabled === 'boolean' ? input.imapEnabled : fallback.imapEnabled;
  const imapAutoExpunge =
    typeof input.imapAutoExpunge === 'boolean' ? input.imapAutoExpunge : fallback.imapAutoExpunge;
  const imapExpungeAction =
    input.imapExpungeAction === 'archive' ||
    input.imapExpungeAction === 'trash' ||
    input.imapExpungeAction === 'delete_forever'
      ? input.imapExpungeAction
      : fallback.imapExpungeAction;
  const rawLimit = input.imapFolderSizeLimit;
  const imapFolderSizeLimit =
    rawLimit === 'unlimited' || rawLimit === 1000 || rawLimit === 2000 || rawLimit === 5000 || rawLimit === 10000
      ? rawLimit
      : fallback.imapFolderSizeLimit;

  return {
    popStatus,
    popDeleteBehavior,
    imapEnabled,
    imapAutoExpunge,
    imapExpungeAction,
    imapFolderSizeLimit,
  };
}

export interface MailSettings {
  pageSize: number;
  undoSendSeconds: number;
  defaultReplyMode: 'reply' | 'reply_all';
  keyboardShortcuts: boolean;
  conversationView: boolean;
  newestOnTop: boolean;
  desktopNotifications: boolean;
  readingPaneLayout?: 'right' | 'bottom' | 'off';
  theme?: 'light' | 'dark';
  blockedSenders: string[];
  trustedSenders: string[];
  imapPop?: ImapPopSettings;
}

export interface PersistedUserState {
  settings: MailSettings;
  orgImapPopPolicy?: OrgImapPopPolicy;
  identityOverrides: Record<string, { name: string; htmlSignature: string }>;
  snippets: Array<{ id: string; title: string; body: string; shortcut?: string }>;
  rules: Array<{
    id: string;
    name: string;
    enabled: boolean;
    matchType: 'all' | 'any';
    conditions: Array<{ field: 'from' | 'to' | 'subject' | 'body'; operator: 'contains' | 'equals' | 'starts_with'; value: string }>;
    actions: Array<{ type: 'move_to' | 'star' | 'mark_read' | 'trash'; targetMailboxRole?: string }>;
  }>;
  customLabels: Array<{ id: string; name: string; color: string }>;
  snoozedUntilMap: Record<string, string>;
  rulesKnown?: boolean;
  version?: number;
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
  imapPop: { ...DEFAULT_IMAP_POP_SETTINGS },
};

function defaultUserState(): PersistedUserState {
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
  return fresh;
}

export async function fetchPersistedUserState(
  orgId: string | undefined,
  email: string
): Promise<PersistedUserState> {
  const fallback = defaultUserState();
  if (!orgId) throw new Error('Settings unavailable.');

  const controlPlaneUrl = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  if (!internalSecret) throw new Error('Settings unavailable.');

  try {
    const res = await fetch(
      `${controlPlaneUrl}/api/mail/v1/user-settings?orgId=${encodeURIComponent(orgId)}&email=${encodeURIComponent(email.toLowerCase())}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${internalSecret}`,
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) throw new Error('Settings unavailable.');
    const data = await res.json();
    if (!data?.ok) throw new Error('Settings unavailable.');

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
        imapPop: normalizeImapPopSettings(
          data.settings?.imapPop ?? data.orgImapPopPolicy?.enforcedSettings,
          DEFAULT_IMAP_POP_SETTINGS
        ),
      },
      orgImapPopPolicy: data.orgImapPopPolicy
        ? {
            externalClientsEnabled: data.orgImapPopPolicy.externalClientsEnabled !== false,
            allowUserOverride: data.orgImapPopPolicy.allowUserOverride !== false,
            enforcedSettings: data.orgImapPopPolicy.enforcedSettings
              ? normalizeImapPopSettings(data.orgImapPopPolicy.enforcedSettings)
              : null,
          }
        : {
            externalClientsEnabled: true,
            allowUserOverride: true,
            enforcedSettings: null,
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
      rulesKnown: data.rulesKnown === true,
      persisted: true,
    };

    merged.version = data.version ?? 0;
    return merged;
  } catch {
    throw new Error('Settings unavailable.');
  }
}

export async function savePersistedUserState(
  orgId: string | undefined,
  email: string,
  state: PersistedUserState,
  writer: string,
  editedIdentity?: string,
): Promise<void> {
  if (!orgId) throw new Error('Missing organization.');
  const controlPlaneUrl = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  if (!internalSecret) throw new Error('Settings unavailable.');

  const res = await fetch(`${controlPlaneUrl}/api/mail/v1/user-settings`, {
    method: 'PUT',
    signal: AbortSignal.timeout(8000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${internalSecret}`,
    },
    body: JSON.stringify({
      orgId,
      email: email.toLowerCase(),
      version: state.version ?? 0,
      writer,
      editedIdentity,
      settings: state.settings,
      identityOverrides: state.identityOverrides,
      snippets: state.snippets,
      ...(state.rulesKnown ? { rules: state.rules } : {}),
      customLabels: state.customLabels,
      snoozedUntilMap: state.snoozedUntilMap,
    }),
  });
  if (!res.ok) throw new Error('Settings could not be saved.');
}

export async function settingsWriter(action: 'acquire' | 'release', orgId: string, email: string, writer: string, input?: unknown) {
  const url = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  const secret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  const response = await fetch(`${url}/api/mail/v1/user-settings`, {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, orgId, email, writer, input }),
  });
  if (response.status === 409) return false;
  if (!response.ok) throw new Error('Settings service unavailable.');
  return true;
}

export async function resolveSettingsWrite(orgId: string, email: string, writer: string): Promise<'committed' | 'cancelled' | 'unknown'> {
  const url = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  const secret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  try {
    const response = await fetch(`${url}/api/mail/v1/user-settings`, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', orgId, email, writer }),
    });
    const data = response.ok ? await response.json() : null;
    return data?.outcome === 'committed' || data?.outcome === 'cancelled' ? data.outcome : 'unknown';
  } catch {
    return 'unknown';
  }
}
