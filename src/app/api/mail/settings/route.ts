import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import { callStalwartJmap, resolveStalwartAccountId } from '@/lib/mail-server-client';
import { SnippetTemplate, UserMailSettings, VisualSieveRule } from '@/types/schema';

interface StoredUserState {
  settings: UserMailSettings;
  sieveRules: VisualSieveRule[];
  snippets: SnippetTemplate[];
  identityOverrides: Record<string, { displayName?: string; replyTo?: string; signatureHtml?: string }>;
  updatedAt: string;
}

const DEFAULT_SETTINGS: UserMailSettings = {
  pageSize: 50,
  undoSendSeconds: 10,
  defaultReplyMode: 'reply',
  keyboardShortcuts: true,
  conversationView: true,
  newestOnTop: false,
  readingPaneLayout: 'right',
  theme: 'light',
  desktopNotifications: false,
  trustedSenders: [],
  blockedSenders: [],
  vacationResponder: {
    isEnabled: false,
    subject: 'Out of Office',
    body: '',
  },
};

const userStateStore = new Map<string, StoredUserState>();

function getControlPlaneConfig() {
  const controlPlaneUrl = (
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  ).replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  return { controlPlaneUrl, internalSecret };
}

function mergeWithDefaults(partial?: Partial<StoredUserState> | null): StoredUserState {
  const s = (partial?.settings || {}) as Partial<UserMailSettings>;
  return {
    settings: {
      ...DEFAULT_SETTINGS,
      ...s,
      trustedSenders: Array.isArray(s.trustedSenders)
        ? Array.from(new Set(s.trustedSenders.map((e) => String(e).toLowerCase().trim()).filter(Boolean)))
        : [],
      blockedSenders: Array.isArray(s.blockedSenders)
        ? Array.from(new Set(s.blockedSenders.map((e) => String(e).toLowerCase().trim()).filter(Boolean)))
        : [],
      vacationResponder: {
        ...DEFAULT_SETTINGS.vacationResponder,
        ...(s.vacationResponder || {}),
      },
    },
    sieveRules: Array.isArray(partial?.sieveRules) ? partial!.sieveRules : [],
    snippets: Array.isArray(partial?.snippets) ? partial!.snippets : [],
    identityOverrides:
      partial?.identityOverrides && typeof partial.identityOverrides === 'object'
        ? partial.identityOverrides
        : {},
    updatedAt: partial?.updatedAt || new Date().toISOString(),
  };
}

async function fetchPersistedUserState(orgId: string | undefined, email: string): Promise<StoredUserState | null> {
  const { controlPlaneUrl, internalSecret } = getControlPlaneConfig();
  if (!internalSecret) return null;
  try {
    const qs = new URLSearchParams({ email: email.toLowerCase().trim() });
    if (orgId) qs.set('orgId', orgId);
    const res = await fetch(`${controlPlaneUrl}/api/mail/v1/user-settings?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${internalSecret}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.ok) return null;
    return mergeWithDefaults({
      settings: data.settings || undefined,
      sieveRules: data.sieveRules || undefined,
      snippets: data.snippets || undefined,
      identityOverrides: data.identityOverrides || undefined,
    });
  } catch {
    return null;
  }
}

async function savePersistedUserState(
  orgId: string | undefined,
  email: string,
  state: StoredUserState
): Promise<boolean> {
  const { controlPlaneUrl, internalSecret } = getControlPlaneConfig();
  if (!internalSecret) return false;
  try {
    const res = await fetch(`${controlPlaneUrl}/api/mail/v1/user-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internalSecret}`,
      },
      body: JSON.stringify({
        orgId: orgId || '',
        email: email.toLowerCase().trim(),
        settings: state.settings,
        sieveRules: state.sieveRules,
        snippets: state.snippets,
        identityOverrides: state.identityOverrides,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function getOrInitUserState(email: string): StoredUserState {
  const key = email.toLowerCase();
  const existing = userStateStore.get(key);
  if (existing) return existing;
  const fresh = mergeWithDefaults();
  userStateStore.set(key, fresh);
  return fresh;
}

function compileSieveScript(rules: VisualSieveRule[]): string {
  const active = rules.filter((r) => r.is_active && r.conditionValue.trim());
  if (active.length === 0) return 'keep;';

  const requires = new Set<string>();
  const blocks: string[] = [];

  for (const rule of active) {
    const escapedVal = rule.conditionValue.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const comparator =
      rule.conditionOperator === 'is'
        ? ':is'
        : rule.conditionOperator === 'starts_with'
        ? ':matches'
        : ':contains';
    const matchVal = rule.conditionOperator === 'starts_with' ? `${escapedVal}*` : escapedVal;

    let testExpr = `header ${comparator} "Subject" "${matchVal}"`;
    if (rule.conditionField === 'from') testExpr = `address ${comparator} "From" "${matchVal}"`;
    else if (rule.conditionField === 'to') testExpr = `address ${comparator} ["To", "Cc"] "${matchVal}"`;
    else if (rule.conditionField === 'body') {
      requires.add('"body"');
      testExpr = `body :text ${comparator} "${matchVal}"`;
    }

    let actionExpr = 'keep;';
    if (rule.action === 'apply_folder') {
      requires.add('"fileinto"');
      const target = rule.actionTarget === 'trash' ? 'Trash' : rule.actionTarget === 'spam' ? 'Junk' : 'Archive';
      actionExpr = `fileinto "${target}"; stop;`;
    } else if (rule.action === 'mark_read') {
      requires.add('"imap4flags"');
      actionExpr = 'addflag "\\\\Seen";';
    } else if (rule.action === 'star') {
      requires.add('"imap4flags"');
      actionExpr = 'addflag "\\\\Flagged";';
    }

    blocks.push(`# ${rule.name}\nif ${testExpr} {\n  ${actionExpr}\n}`);
  }

  const reqLine = requires.size > 0 ? `require [${Array.from(requires).join(', ')}];\n\n` : '';
  return `${reqLine}${blocks.join('\n\n')}`;
}

export async function GET(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const remoteState = await fetchPersistedUserState(session.orgId, session.email);
  const state = remoteState || getOrInitUserState(session.email);

  // Sync authoritative VacationResponse state from Stalwart JMAP if available
  const accountId = await resolveStalwartAccountId(session.email);
  if (accountId) {
    try {
      const vacRes = await callStalwartJmap(
        [['VacationResponse/get', { accountId, ids: ['singleton'] }, 'vacGet']],
        ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:vacationresponse']
      );
      const vacList = vacRes?.methodResponses?.[0]?.[1]?.list;
      if (Array.isArray(vacList) && vacList[0]) {
        const jmapVac = vacList[0];
        state.settings.vacationResponder = {
          isEnabled: Boolean(jmapVac.isEnabled),
          subject: typeof jmapVac.subject === 'string' && jmapVac.subject ? jmapVac.subject : state.settings.vacationResponder.subject,
          body: typeof jmapVac.textBody === 'string' ? jmapVac.textBody : state.settings.vacationResponder.body,
          fromDate: typeof jmapVac.fromDate === 'string' ? jmapVac.fromDate.slice(0, 10) : state.settings.vacationResponder.fromDate,
          toDate: typeof jmapVac.toDate === 'string' ? jmapVac.toDate.slice(0, 10) : state.settings.vacationResponder.toDate,
        };
      }
    } catch {
      // VacationResponse capability optional; keep persisted Firestore state
    }
  }

  userStateStore.set(session.email.toLowerCase(), state);
  return NextResponse.json({
    ok: true,
    ...state,
    persisted: Boolean(remoteState),
  });
}

export async function PUT(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json();
    const remoteCurr = await fetchPersistedUserState(session.orgId, session.email);
    const curr = remoteCurr || getOrInitUserState(session.email);

    const nextSettings: UserMailSettings = body.settings
      ? {
          pageSize: [15, 25, 50, 100].includes(Number(body.settings.pageSize))
            ? Number(body.settings.pageSize)
            : curr.settings.pageSize,
          undoSendSeconds: [0, 5, 10, 20, 30].includes(Number(body.settings.undoSendSeconds))
            ? Number(body.settings.undoSendSeconds)
            : curr.settings.undoSendSeconds,
          defaultReplyMode:
            body.settings.defaultReplyMode === 'reply_all' ? 'reply_all' : 'reply',
          keyboardShortcuts:
            typeof body.settings.keyboardShortcuts === 'boolean'
              ? body.settings.keyboardShortcuts
              : curr.settings.keyboardShortcuts,
          conversationView:
            typeof body.settings.conversationView === 'boolean'
              ? body.settings.conversationView
              : curr.settings.conversationView,
          newestOnTop:
            typeof body.settings.newestOnTop === 'boolean'
              ? body.settings.newestOnTop
              : curr.settings.newestOnTop,
          readingPaneLayout: 'right',
          theme: 'light',
          desktopNotifications:
            typeof body.settings.desktopNotifications === 'boolean'
              ? body.settings.desktopNotifications
              : curr.settings.desktopNotifications,
          trustedSenders: Array.isArray(body.settings.trustedSenders)
            ? Array.from(
                new Set<string>(
                  body.settings.trustedSenders
                    .filter((s: unknown): s is string => typeof s === 'string' && s.includes('@'))
                    .map((s: string) => s.toLowerCase().trim())
                )
              ).slice(0, 500)
            : curr.settings.trustedSenders,
          blockedSenders: Array.isArray(body.settings.blockedSenders)
            ? Array.from(
                new Set<string>(
                  body.settings.blockedSenders
                    .filter((s: unknown): s is string => typeof s === 'string' && s.includes('@'))
                    .map((s: string) => s.toLowerCase().trim())
                )
              ).slice(0, 500)
            : curr.settings.blockedSenders,
          vacationResponder:
            body.settings.vacationResponder && typeof body.settings.vacationResponder === 'object'
              ? {
                  isEnabled: Boolean(body.settings.vacationResponder.isEnabled),
                  subject: String(body.settings.vacationResponder.subject || 'Out of Office').slice(0, 200),
                  body: String(body.settings.vacationResponder.body || '').slice(0, 4000),
                  fromDate: body.settings.vacationResponder.fromDate
                    ? String(body.settings.vacationResponder.fromDate).slice(0, 20)
                    : undefined,
                  toDate: body.settings.vacationResponder.toDate
                    ? String(body.settings.vacationResponder.toDate).slice(0, 20)
                    : undefined,
                }
              : curr.settings.vacationResponder,
        }
      : curr.settings;

    const nextSieveRules: VisualSieveRule[] = Array.isArray(body.sieveRules)
      ? body.sieveRules.slice(0, 100)
      : curr.sieveRules;

    const nextSnippets: SnippetTemplate[] = Array.isArray(body.snippets)
      ? body.snippets.slice(0, 100)
      : curr.snippets;

    const nextIdentityOverrides =
      body.identityOverrides && typeof body.identityOverrides === 'object'
        ? { ...curr.identityOverrides, ...body.identityOverrides }
        : curr.identityOverrides;

    const updated: StoredUserState = {
      settings: nextSettings,
      sieveRules: nextSieveRules,
      snippets: nextSnippets,
      identityOverrides: nextIdentityOverrides,
      updatedAt: new Date().toISOString(),
    };
    userStateStore.set(session.email.toLowerCase(), updated);

    const persisted = await savePersistedUserState(session.orgId, session.email, updated);

    // Best-effort sync of VacationResponse and SieveScript to Stalwart JMAP
    const jmapSync: { vacationSynced: boolean; sieveSynced: boolean } = {
      vacationSynced: false,
      sieveSynced: false,
    };

    const accountId = await resolveStalwartAccountId(session.email);
    if (accountId) {
      if (body.settings?.vacationResponder) {
        try {
          const vac = nextSettings.vacationResponder;
          const escapedHtml = vac.body
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/\n/g, '<br/>');
          const vacSetRes = await callStalwartJmap(
            [
              [
                'VacationResponse/set',
                {
                  accountId,
                  update: {
                    singleton: {
                      isEnabled: vac.isEnabled,
                      fromDate: vac.fromDate ? new Date(`${vac.fromDate}T00:00:00Z`).toISOString() : null,
                      toDate: vac.toDate ? new Date(`${vac.toDate}T23:59:59Z`).toISOString() : null,
                      subject: vac.subject,
                      textBody: vac.body,
                      htmlBody: `<p>${escapedHtml}</p>`,
                    },
                  },
                },
                'vac',
              ],
            ],
            ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:vacationresponse']
          );
          const vacMethod = vacSetRes?.methodResponses?.[0];
          if (vacMethod?.[0] === 'VacationResponse/set' && vacMethod?.[1]?.updated?.singleton !== undefined) {
            jmapSync.vacationSynced = true;
          }
        } catch {
          // Graceful fallback when server VacationResponse capability is not active
        }
      }

      if (Array.isArray(body.sieveRules)) {
        try {
          const scriptText = compileSieveScript(nextSieveRules);
          await callStalwartJmap(
            [
              [
                'SieveScript/set',
                {
                  accountId,
                  onSuccessActivateScript: '#revlet-default',
                  create: {
                    'revlet-default': {
                      name: 'revlet-rules',
                      blobId: undefined,
                      script: scriptText,
                    },
                  },
                },
                'sieve',
              ],
            ],
            ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:sieve']
          );
          jmapSync.sieveSynced = true;
        } catch {
          // Graceful fallback if Sieve JMAP extension requires blob upload
        }
      }
    }

    return NextResponse.json({
      ok: true,
      ...updated,
      jmapSync,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to save settings' },
      { status: 500 }
    );
  }
}
