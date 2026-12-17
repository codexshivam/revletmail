import { NextRequest, NextResponse } from 'next/server';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import { checkDraftLegalHold, saveMailDraft } from '@/lib/mail-drafts';
import {
  callStalwartJmap as callStalwartJmapRaw,
  resolveStalwartAccountIdForSession,
} from '@/lib/mail-server-client';

async function callStalwartJmap(methodCalls: [string, Record<string, unknown>, string][]) {
  const data = await callStalwartJmapRaw(methodCalls);
  return data.methodResponses || [];
}

export async function POST(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  return saveMailDraft(auth.session, await req.json().catch(() => ({})));
}

/**
 * DELETE /api/mail/drafts
 * Discards a draft email from Stalwart.
 */
export async function DELETE(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json().catch(() => ({}));
    const { draftId } = body;
    if (!draftId || typeof draftId !== 'string') {
      return NextResponse.json({ ok: false, error: 'Missing draftId' }, { status: 400 });
    }

    const accountId = await resolveStalwartAccountIdForSession(session);
    if (!accountId) {
      return NextResponse.json({ ok: false, error: 'Mailbox not found on server' }, { status: 404 });
    }

    // Verify target message is actually a draft before destroying it
    const checkRes = await callStalwartJmap([
      ['Email/get', { accountId, ids: [draftId.trim()], properties: ['id', 'keywords'] }, 'dChk'],
    ]);
    const targetMsg = checkRes.find((r: any) => r[2] === 'dChk')?.[1]?.list?.[0];
    if (!targetMsg) {
      return NextResponse.json({ ok: false, error: 'Draft not found' }, { status: 404 });
    }
    if (targetMsg.keywords?.['$draft'] !== true) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Target message is not a draft.' },
        { status: 403 }
      );
    }

    const holdErr = await checkDraftLegalHold(session);
    if (holdErr) return holdErr;

    const delRes = await callStalwartJmap([
      [
        'Email/set',
        {
          accountId,
          destroy: [draftId.trim()],
        },
        'del',
      ],
    ]);
    const delResp = delRes.find((r: any) => r[2] === 'del')?.[1];
    if (
      delResp?.notDestroyed?.[draftId.trim()] ||
      !Array.isArray(delResp?.destroyed) ||
      !delResp.destroyed.includes(draftId.trim())
    ) {
      const desc =
        delResp?.notDestroyed?.[draftId.trim()]?.description ||
        delResp?.notDestroyed?.[draftId.trim()]?.type ||
        'Mail server rejected draft deletion.';
      return NextResponse.json({ ok: false, error: String(desc) }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('[DELETE /api/mail/drafts] Error:', err);
    return NextResponse.json({ ok: false, error: 'Failed to delete draft' }, { status: 500 });
  }
}
