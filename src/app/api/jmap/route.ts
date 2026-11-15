import { NextRequest, NextResponse } from 'next/server';
import { StalwartAdminService } from '@/services/stalwart-admin';
import { OutboundQuotaProxyService } from '@/services/outbound-quota';
import { requireSession } from '@/lib/route-auth';
import {
  INITIAL_EMAIL_ALIASES,
  INITIAL_JMAP_EMAILS,
  INITIAL_MAILBOXES,
  INITIAL_ORGANIZATIONS,
} from '@/lib/seed-data';

/**
 * POST /api/jmap
 * Authenticated JMAP Method Dispatcher bound strictly to the caller's session.
 */
export async function POST(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json();
    if (!Array.isArray(body?.methodCalls)) {
      return NextResponse.json(
        { error: 'Invalid JMAP request: methodCalls must be an array.' },
        { status: 400 }
      );
    }

    const methodCalls: [string, Record<string, unknown>, string][] = body.methodCalls;
    const methodResponses: [string, Record<string, unknown>, string][] = [];

    const sessionMailbox = INITIAL_MAILBOXES.find(
      (m) =>
        m.id === session.userId ||
        m.primary_email.toLowerCase() === session.email.toLowerCase()
    ) || {
      id: session.userId,
      org_id: session.orgId,
      domain_id: session.orgDomain,
      primary_email: session.email,
      display_name: session.displayName,
      role: (session.role as any) || 'MEMBER',
      department_group: session.orgUnitPath || '/',
      quota_bytes: 536870912,
      used_bytes: 0,
      is_active: true,
      created_at: new Date().toISOString(),
    };

    const org =
      INITIAL_ORGANIZATIONS.find((o) => o.id === session.orgId) || INITIAL_ORGANIZATIONS[0];
    const aliases = INITIAL_EMAIL_ALIASES.filter((a) => a.mailbox_id === sessionMailbox.id);

    for (const tuple of methodCalls) {
      if (
        !Array.isArray(tuple) ||
        tuple.length !== 3 ||
        typeof tuple[0] !== 'string' ||
        typeof tuple[1] !== 'object' ||
        tuple[1] === null ||
        typeof tuple[2] !== 'string'
      ) {
        return NextResponse.json(
          { error: 'Invalid JMAP methodCall tuple.' },
          { status: 400 }
        );
      }

      const [methodName, args, callId] = tuple;
      const requestedAccountId = typeof args.accountId === 'string' ? args.accountId : '';
      if (
        requestedAccountId &&
        requestedAccountId !== sessionMailbox.id &&
        requestedAccountId.toLowerCase() !== sessionMailbox.primary_email.toLowerCase()
      ) {
        methodResponses.push([
          'error',
          { type: 'accountNotFound', description: 'Forbidden: accountId does not match session.' },
          callId,
        ]);
        continue;
      }

      if (methodName === 'Identity/get') {
        const sortedIdentities = StalwartAdminService.resolveSortedJmapIdentities(
          sessionMailbox,
          aliases
        );
        methodResponses.push([
          'Identity/get',
          {
            accountId: sessionMailbox.id,
            state: `st-id-${Date.now()}`,
            list: sortedIdentities,
            notFound: [],
          },
          callId,
        ]);
      } else if (methodName === 'Identity/set') {
        methodResponses.push([
          'Identity/set',
          {
            accountId: sessionMailbox.id,
            oldState: 'st-id-prev',
            newState: `st-id-${Date.now()}`,
            updated: args.update || {},
          },
          callId,
        ]);
      } else if (methodName === 'Email/query') {
        const filter = (args.filter as Record<string, unknown>) || {};
        let list = INITIAL_JMAP_EMAILS.filter((e) => e.mailboxId === sessionMailbox.id);
        if (filter.before && typeof filter.before === 'string') {
          const cutoff = new Date(filter.before).getTime();
          list = list.filter((e) => new Date(e.receivedAt).getTime() < cutoff);
        }
        if (filter.notKeyword === '$flagged') {
          list = list.filter((e) => !e.isFlagged);
        }
        methodResponses.push([
          'Email/query',
          {
            accountId: sessionMailbox.id,
            queryState: `st-q-${Date.now()}`,
            canCalculateChanges: true,
            position: 0,
            ids: list.map((e) => e.id),
            total: list.length,
          },
          callId,
        ]);
      } else if (methodName === 'EmailSubmission/set') {
        const fromEmail = (args.fromEmail as string) || sessionMailbox.primary_email;
        const toEmails = Array.isArray(args.toEmails) ? (args.toEmails as string[]) : [];
        const ccEmails = Array.isArray(args.ccEmails) ? (args.ccEmails as string[]) : [];
        const bccEmails = Array.isArray(args.bccEmails) ? (args.bccEmails as string[]) : [];
        const subject = (args.subject as string) || '(No Subject)';

        const relayResult = OutboundQuotaProxyService.verifyAndRelayOutbound({
          org,
          mailbox: sessionMailbox,
          aliases,
          fromEmail,
          toEmails,
          ccEmails,
          bccEmails,
          subject,
        });

        if (!relayResult.allowed) {
          methodResponses.push([
            'error',
            {
              type: 'forbidden',
              status: relayResult.smtpCode,
              description: relayResult.smtpMessage,
              deliveryLog: relayResult.deliveryLog,
            },
            callId,
          ]);
        } else {
          org.daily_sent_count = relayResult.updatedDailySent;
          org.monthly_sent_count = relayResult.updatedMonthlySent;
          methodResponses.push([
            'EmailSubmission/set',
            {
              accountId: sessionMailbox.id,
              newState: `st-sub-${Date.now()}`,
              created: {
                sub0: {
                  id: relayResult.sesMessageId,
                  smtpResponse: relayResult.smtpMessage,
                  sesConfigurationSet: relayResult.sesConfigurationSet,
                },
              },
              deliveryLog: relayResult.deliveryLog,
            },
            callId,
          ]);
        }
      } else {
        methodResponses.push([
          'error',
          {
            type: 'unknownMethod',
            description: `Unsupported JMAP method: ${methodName}`,
          },
          callId,
        ]);
      }
    }

    return NextResponse.json({
      using: body.using || ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'],
      methodResponses,
      sessionState: 'revlet-jmap-session-v1',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Invalid JMAP request payload';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
