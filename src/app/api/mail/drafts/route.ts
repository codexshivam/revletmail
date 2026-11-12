import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, SESSION_COOKIE_NAME } from '@/lib/session';

// mx.revlet.me uses internal TLS certificates
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

function getStalwartConfig() {
  const baseUrl = (process.env.STALWART_BASE_URL || 'https://mx.revlet.me').replace(/\/+$/, '');
  const user = (process.env.STALWART_ADMIN_USER || 'admin@example.org').trim();
  const pass = (process.env.STALWART_ADMIN_TOKEN || '8fWSeq9XjleYWnco').trim();
  const authHeader = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
  return { baseUrl, authHeader };
}

async function callStalwartJmap(methodCalls: [string, Record<string, unknown>, string][]) {
  const { baseUrl, authHeader } = getStalwartConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(`${baseUrl}/jmap/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({
        using: [
          'urn:ietf:params:jmap:core',
          'urn:ietf:params:jmap:mail',
          'urn:ietf:params:jmap:submission',
          'urn:stalwart:jmap',
        ],
        methodCalls,
      }),
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      throw new Error(`Stalwart JMAP HTTP error ${res.status}`);
    }

    const data = await res.json();
    return data.methodResponses || [];
  } finally {
    clearTimeout(timer);
  }
}

async function resolveStalwartAccountId(email: string): Promise<string | null> {
  const cleanEmail = email.toLowerCase().trim();
  try {
    const responses = await callStalwartJmap([
      ['x:Account/get', { accountId: 'b', ids: null }, 'accList'],
      ['x:Domain/get', { accountId: 'b', ids: null }, 'domList'],
    ]);

    const accResponse = responses.find((r: any) => r[0] === 'x:Account/get');
    if (!accResponse || !accResponse[1]?.list) return null;

    const list: any[] = accResponse[1].list;
    const domList: any[] = responses.find((r: any) => r[0] === 'x:Domain/get')?.[1]?.list || [];
    const domMap = new Map<string, string>(
      domList.map((d: any) => [d.id, (d.name || '').toLowerCase()])
    );

    const [prefix, domain] = cleanEmail.split('@');

    let match = list.find(
      (a) => (a.emailAddress || '').toLowerCase() === cleanEmail
    );

    if (!match) {
      match = list.find((a) => {
        if (a.aliases && typeof a.aliases === 'object') {
          for (const [key, val] of Object.entries(a.aliases)) {
            if (key.toLowerCase() === cleanEmail) return true;
            if (val && typeof val === 'object') {
              const aliasName = ((val as any).name || '').toLowerCase();
              const aliasDom = domMap.get((val as any).domainId) || '';
              const fullAlias = aliasDom ? `${aliasName}@${aliasDom}` : '';
              if (
                fullAlias === cleanEmail ||
                (aliasName === prefix && (!domain || aliasDom === domain))
              ) {
                return true;
              }
            }
          }
        }
        return false;
      });
    }

    if (!match) {
      match = list.find(
        (a) =>
          a.name?.toLowerCase() === cleanEmail ||
          (a.name?.toLowerCase() === prefix && !a.emailAddress)
      );
    }

    return match?.id || null;
  } catch (err) {
    console.warn('[JMAP resolveStalwartAccountId] Error:', err);
    return null;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function extractEmail(raw: string): string {
  if (typeof raw !== 'string') return '';
  const match =
    raw.match(/<([^>]+)>/) ||
    raw.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  if (match) return match[1].trim().toLowerCase();
  return raw.replace(/^[<"'\s]+|[>"'\s]+$/g, '').trim().toLowerCase();
}

/**
 * POST /api/mail/drafts
 * Saves or updates a draft email in Stalwart Drafts mailbox.
 */
export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Invalid or expired session' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const accountId = await resolveStalwartAccountId(session.email);
    if (!accountId) {
      return NextResponse.json({ ok: false, error: 'Mailbox not found on server' }, { status: 404 });
    }

    // Find Drafts mailbox ID
    const mbRes = await callStalwartJmap([['Mailbox/get', { accountId, ids: null }, 'mb']]);
    const mbList: any[] = mbRes.find((r: any) => r[0] === 'Mailbox/get')?.[1]?.list || [];
    const draftsMb =
      mbList.find((m) => (m.role || '').toLowerCase() === 'drafts') ||
      mbList.find((m) => (m.name || '').toLowerCase().includes('draft')) ||
      mbList[0];

    const draftsMailboxId = draftsMb?.id || 'd';

    const rawTo: string[] = Array.isArray(body.to) ? body.to : [];
    const rawCc: string[] = Array.isArray(body.cc) ? body.cc : [];
    const rawBcc: string[] = Array.isArray(body.bcc) ? body.bcc : [];

    const toObjs = rawTo
      .map(extractEmail)
      .filter((e) => e.includes('@'))
      .map((e) => ({ name: e.split('@')[0], email: e }));
    const ccObjs = rawCc
      .map(extractEmail)
      .filter((e) => e.includes('@'))
      .map((e) => ({ name: e.split('@')[0], email: e }));
    const bccObjs = rawBcc
      .map(extractEmail)
      .filter((e) => e.includes('@'))
      .map((e) => ({ name: e.split('@')[0], email: e }));

    const senderEmail = (typeof body.fromEmail === 'string' && body.fromEmail.trim()) || session.email;
    const senderName = (typeof body.fromName === 'string' && body.fromName.trim()) || session.displayName || senderEmail.split('@')[0];
    const subject = typeof body.subject === 'string' ? body.subject : '';
    const bodyText = typeof body.bodyText === 'string' ? body.bodyText : '';
    const bodyHtml =
      typeof body.bodyHtml === 'string' && body.bodyHtml.trim()
        ? body.bodyHtml
        : `<div style="font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; line-height: 1.6; color: #0f172a; white-space: pre-wrap;">${escapeHtml(
            bodyText
          )}</div>`;

    const draftData = {
      mailboxIds: { [draftsMailboxId]: true },
      keywords: { $seen: true, $draft: true },
      from: [{ name: senderName, email: senderEmail }],
      to: toObjs,
      ...(ccObjs.length > 0 ? { cc: ccObjs } : {}),
      ...(bccObjs.length > 0 ? { bcc: bccObjs } : {}),
      subject: subject || '(No Subject)',
      bodyValues: {
        text: { value: bodyText },
        html: { value: bodyHtml },
      },
      textBody: [{ partId: 'text', type: 'text/plain' }],
      htmlBody: [{ partId: 'html', type: 'text/html' }],
    };

    if (body.draftId && typeof body.draftId === 'string' && body.draftId.trim()) {
      const draftId = body.draftId.trim();
      // In JMAP RFC 8621, Email message body and headers are immutable.
      // Replacing a draft is done atomically: create the new draft and destroy the previous draft.
      const replaceRes = await callStalwartJmap([
        [
          'Email/set',
          {
            accountId,
            create: {
              d1: draftData,
            },
            destroy: [draftId],
          },
          'dReplace',
        ],
      ]);

      const replaceData = replaceRes.find((r: any) => r[2] === 'dReplace')?.[1];
      const created = replaceData?.created?.d1;
      if (created?.id) {
        return NextResponse.json({ ok: true, draftId: created.id });
      }

      console.warn('[Draft replace] Failed to replace draft, falling back to fresh creation:', replaceData?.notCreated?.d1);
    }

    // Create new draft
    const createRes = await callStalwartJmap([
      [
        'Email/set',
        {
          accountId,
          create: {
            d1: draftData,
          },
        },
        'dNew',
      ],
    ]);

    const created = createRes.find((r: any) => r[2] === 'dNew')?.[1]?.created?.d1;
    if (!created?.id) {
      const desc = createRes.find((r: any) => r[2] === 'dNew')?.[1]?.notCreated?.d1?.description || 'Failed to save draft';
      return NextResponse.json({ ok: false, error: desc }, { status: 500 });
    }

    return NextResponse.json({ ok: true, draftId: created.id });
  } catch (err: any) {
    console.error('[POST /api/mail/drafts] Error:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to save draft' }, { status: 500 });
  }
}

/**
 * DELETE /api/mail/drafts
 * Discards a draft email from Stalwart.
 */
export async function DELETE(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Invalid or expired session' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { draftId } = body;
    if (!draftId || typeof draftId !== 'string') {
      return NextResponse.json({ ok: false, error: 'Missing draftId' }, { status: 400 });
    }

    const accountId = await resolveStalwartAccountId(session.email);
    if (!accountId) {
      return NextResponse.json({ ok: false, error: 'Mailbox not found on server' }, { status: 404 });
    }

    await callStalwartJmap([
      [
        'Email/set',
        {
          accountId,
          destroy: [draftId],
        },
        'del',
      ],
    ]);

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('[DELETE /api/mail/drafts] Error:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to delete draft' }, { status: 500 });
  }
}
