import { NextRequest, NextResponse } from 'next/server';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import { getControlPlaneConfig, scheduleMail } from '@/lib/mail-schedule';

export interface ScheduledMessage {
  id: string;
  orgId: string;
  actorUid: string;
  ownerEmail: string;
  fromEmail: string;
  fromName: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  bodyText: string;
  bodyHtml: string;
  inReplyTo?: string[];
  references?: string[];
  attachments?: Array<{
    blobId: string;
    name: string;
    type: string;
    size?: number;
    cid?: string;
    disposition?: string;
    verificationToken?: string;
    sourceMessageId?: string;
  }>;
  sendAt: string;
  timeZone?: string;
  submissionId?: string;
  draftId?: string | null;
  createdAt: string;
  status: 'scheduled' | 'dispatching' | 'sent' | 'failed';
  deliveryState?: string;
}

export async function GET(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { url, secret } = getControlPlaneConfig();
  if (!secret) {
    return NextResponse.json({ ok: false, error: 'Scheduled Send is unavailable. Try again.' }, { status: 500 });
  }

  try {
    const query = new URLSearchParams({
      orgId: session.orgId,
      ownerEmail: session.email.toLowerCase(),
      actorUid: session.userId || session.email,
    });
    const res = await fetch(`${url}/api/mail/v1/scheduled?${query.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(6000),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      return NextResponse.json(
        { ok: false, error: data.error || 'Could not load scheduled messages.' },
        { status: res.status >= 400 ? res.status : 502 }
      );
    }
    const scheduled = Array.isArray(data.scheduled)
      ? data.scheduled.map((item: ScheduledMessage) => ({
          id: item.id,
          to: item.to,
          cc: item.cc,
          bcc: item.bcc,
          subject: item.subject,
          bodyText: item.bodyText || '',
          bodyHtml: item.bodyHtml || '',
          draftId: item.draftId || null,
          sendAt: item.sendAt,
          status: item.status === 'scheduled' && item.deliveryState === 'unknown' ? 'dispatching' : item.status,
          canRetry: item.deliveryState !== 'unknown',
          hasDraft: Boolean(item.draftId),
        }))
      : [];
    return NextResponse.json({ ok: true, scheduled });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: 'Could not load scheduled messages.' },
      { status: 503 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  return scheduleMail(auth.session, await req.json().catch(() => ({})));
}

export async function PATCH(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { url, secret } = getControlPlaneConfig();
  if (!secret) {
    return NextResponse.json({ ok: false, error: 'Scheduled Send is unavailable. Try again.' }, { status: 500 });
  }

  try {
    const body = await req.json();
    const id = typeof body.id === 'string' ? body.id : '';
    const sendAt = new Date(typeof body.sendAt === 'string' ? body.sendAt : '');
    if (!/^[\w-]{1,128}$/.test(id) || !Number.isFinite(sendAt.getTime()) || sendAt.getTime() <= Date.now()) {
      return NextResponse.json({ ok: false, error: 'Choose a time in the future.' }, { status: 400 });
    }

    const res = await fetch(`${url}/api/mail/v1/scheduled`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        orgId: session.orgId,
        id,
        ownerEmail: session.email.toLowerCase(),
        actorUid: session.userId || session.email,
        sendAt: sendAt.toISOString(),
      }),
      signal: AbortSignal.timeout(6000),
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: 'Failed to update scheduled email' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { searchParams } = new URL(req.url);
  const id = (searchParams.get('id') || '').trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: 'Scheduled ID required' }, { status: 400 });
  }

  const { url, secret } = getControlPlaneConfig();
  if (!secret) {
    return NextResponse.json({ ok: false, error: 'Scheduled Send is unavailable. Try again.' }, { status: 500 });
  }

  try {
    const query = new URLSearchParams({
      orgId: session.orgId,
      id,
      ownerEmail: session.email.toLowerCase(),
      actorUid: session.userId || session.email,
    });
    const res = await fetch(`${url}/api/mail/v1/scheduled?${query.toString()}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(6000),
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: 'Failed to cancel scheduled email' },
      { status: 500 }
    );
  }
}
