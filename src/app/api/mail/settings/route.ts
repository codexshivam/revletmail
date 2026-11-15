import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import { callStalwartJmap, resolveStalwartAccountId } from '@/lib/stalwart-client';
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

function getOrInitUserState(email: string): StoredUserState {
  const key = email.toLowerCase();
  const existing = userStateStore.get(key);
  if (existing) return existing;
  const fresh: StoredUserState = {
    settings: { ...DEFAULT_SETTINGS, trustedSenders: [], blockedSenders: [], vacationResponder: { ...DEFAULT_SETTINGS.vacationResponder } },
    sieveRules: [],
    snippets: [],
    identityOverrides: {},
    updatedAt: new Date().toISOString(),
  };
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

  const state = getOrInitUserState(session.email);
  return NextResponse.json({
    ok: true,
    ...state,
  });
}

export async function PUT(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json();
    const curr = getOrInitUserState(session.email);

    const nextSettings: UserMailSettings = body.settings
      ? {
          pageSize: [15, 25, 50, 100].includes(Number(body.settings.pageSize))
            ? Number(body.settings.pageSize)
            : curr.settings.pageSize,
          undoSendSeconds: [5, 10, 20, 30].includes(Number(body.settings.undoSendSeconds))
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
          readingPaneLayout:
            body.settings.readingPaneLayout === 'bottom' || body.settings.readingPaneLayout === 'off'
              ? body.settings.readingPaneLayout
              : 'right',
          theme: body.settings.theme === 'dark' ? 'dark' : 'light',
          desktopNotifications:
            typeof body.settings.desktopNotifications === 'boolean'
              ? body.settings.desktopNotifications
              : curr.settings.desktopNotifications,
          trustedSenders: Array.isArray(body.settings.trustedSenders)
            ? body.settings.trustedSenders.filter((s: unknown) => typeof s === 'string').slice(0, 500)
            : curr.settings.trustedSenders,
          blockedSenders: Array.isArray(body.settings.blockedSenders)
            ? body.settings.blockedSenders.filter((s: unknown) => typeof s === 'string').slice(0, 500)
            : curr.settings.blockedSenders,
          vacationResponder:
            body.settings.vacationResponder && typeof body.settings.vacationResponder === 'object'
              ? {
                  isEnabled: Boolean(body.settings.vacationResponder.isEnabled),
                  subject: String(body.settings.vacationResponder.subject || 'Out of Office').slice(0, 200),
                  body: String(body.settings.vacationResponder.body || '').slice(0, 4000),
                  fromDate: body.settings.vacationResponder.fromDate
                    ? String(body.settings.vacationResponder.fromDate)
                    : undefined,
                  toDate: body.settings.vacationResponder.toDate
                    ? String(body.settings.vacationResponder.toDate)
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
          await callStalwartJmap(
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
                    },
                  },
                },
                'vac',
              ],
            ],
            ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:vacationresponse']
          );
          jmapSync.vacationSynced = true;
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
