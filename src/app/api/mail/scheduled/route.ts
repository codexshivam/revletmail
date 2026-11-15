import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import { callStalwartJmap, resolveStalwartAccountId } from '@/lib/mail-server-client';

export interface ScheduledMessage {
  id: string;
  ownerEmail: string;
  fromEmail: string;
  fromName: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  bodyText: string;
  bodyHtml: string;
  sendAt: string;
  createdAt: string;
  status: 'scheduled' | 'sent' | 'failed';
  error?: string;
}

const scheduledQueue = new Map<string, ScheduledMessage>();

async function dispatchScheduledMessage(item: ScheduledMessage): Promise<void> {
  const accountId = await resolveStalwartAccountId(item.ownerEmail);
  if (!accountId) {
    throw new Error('Could not resolve Stalwart account');
  }

  const batchRes = await callStalwartJmap([
    ['Mailbox/get', { accountId, ids: null }, 'mb'],
    ['Identity/get', { accountId, ids: null }, 'id'],
  ]);
  const responses = batchRes?.methodResponses || [];
  const mailboxes: any[] = responses.find((r: any) => r[0] === 'Mailbox/get')?.[1]?.list || [];
  const identities: any[] = responses.find((r: any) => r[0] === 'Identity/get')?.[1]?.list || [];

  const sentMb =
    mailboxes.find((m: any) => (m.role || '').toLowerCase() === 'sent') ||
    mailboxes.find((m: any) => (m.name || '').toLowerCase().includes('sent')) ||
    mailboxes[0];

  const identity =
    identities.find((i: any) => (i.email || '').toLowerCase() === item.fromEmail.toLowerCase()) ||
    identities[0];

  if (!sentMb || !identity) {
    throw new Error('Missing Sent mailbox or JMAP identity');
  }

  const rcptTo = [...item.to, ...item.cc, ...item.bcc].map((email) => ({ email }));
  const emailCreate = {
    mailboxIds: { [sentMb.id]: true },
    keywords: { $seen: true },
    from: [{ name: item.fromName, email: item.fromEmail }],
    to: item.to.map((email) => ({ email })),
    ...(item.cc.length ? { cc: item.cc.map((email) => ({ email })) } : {}),
    ...(item.bcc.length ? { bcc: item.bcc.map((email) => ({ email })) } : {}),
    subject: item.subject || '(No Subject)',
    bodyStructure: {
      type: 'multipart/alternative',
      subParts: [
        { partId: 'text', type: 'text/plain' },
        { partId: 'html', type: 'text/html' },
      ],
    },
    bodyValues: {
      text: { value: item.bodyText || '', isEncodingProblem: false, isTruncated: false },
      html: { value: item.bodyHtml || item.bodyText || '', isEncodingProblem: false, isTruncated: false },
    },
  };

  await callStalwartJmap([
    ['Email/set', { accountId, create: { msg1: emailCreate } }, 'e'],
    [
      'EmailSubmission/set',
      {
        accountId,
        create: {
          sub1: {
            identityId: identity.id,
            emailId: '#msg1',
            envelope: { mailFrom: { email: item.fromEmail }, rcptTo },
          },
        },
      },
      's',
    ],
  ]);
}

async function processDueMessagesForUser(ownerEmail: string) {
  const now = Date.now();
  const normalized = ownerEmail.toLowerCase();
  const due = Array.from(scheduledQueue.values()).filter(
    (m) => m.ownerEmail === normalized && m.status === 'scheduled' && new Date(m.sendAt).getTime() <= now
  );
  for (const item of due) {
    try {
      await dispatchScheduledMessage(item);
      item.status = 'sent';
    } catch (err: any) {
      item.status = 'failed';
      item.error = err?.message || 'Dispatch failed';
    }
  }
}

export async function GET(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  await processDueMessagesForUser(session.email);

  const normalized = session.email.toLowerCase();
  const items = Array.from(scheduledQueue.values())
    .filter((m) => m.ownerEmail === normalized && m.status === 'scheduled')
    .sort((a, b) => new Date(a.sendAt).getTime() - new Date(b.sendAt).getTime());

  return NextResponse.json({ ok: true, scheduled: items });
}

export async function POST(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json();
    const fromEmail = String(body.fromEmail || session.email).trim().toLowerCase();
    const allowed = new Set([
      session.email.toLowerCase(),
      ...(Array.isArray(session.aliases) ? session.aliases.map((a) => a.toLowerCase()) : []),
    ]);

    if (!allowed.has(fromEmail)) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Unauthorized sender identity' },
        { status: 403 }
      );
    }

    const to = Array.isArray(body.to) ? body.to.filter((x: unknown) => typeof x === 'string' && x.includes('@')) : [];
    const cc = Array.isArray(body.cc) ? body.cc.filter((x: unknown) => typeof x === 'string' && x.includes('@')) : [];
    const bcc = Array.isArray(body.bcc) ? body.bcc.filter((x: unknown) => typeof x === 'string' && x.includes('@')) : [];

    if (to.length + cc.length + bcc.length === 0) {
      return NextResponse.json({ ok: false, error: 'At least one recipient is required' }, { status: 400 });
    }

    const sendAtDate = new Date(body.sendAt);
    if (Number.isNaN(sendAtDate.getTime())) {
      return NextResponse.json({ ok: false, error: 'Invalid sendAt timestamp' }, { status: 400 });
    }

    const id = `sched-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const record: ScheduledMessage = {
      id,
      ownerEmail: session.email.toLowerCase(),
      fromEmail,
      fromName: String(body.fromName || session.displayName || fromEmail),
      to,
      cc,
      bcc,
      subject: String(body.subject || '(No Subject)').slice(0, 500),
      bodyText: String(body.bodyText || ''),
      bodyHtml: String(body.bodyHtml || ''),
      sendAt: sendAtDate.toISOString(),
      createdAt: new Date().toISOString(),
      status: 'scheduled',
    };

    scheduledQueue.set(id, record);

    return NextResponse.json({ ok: true, scheduled: record });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to schedule email' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { searchParams } = new URL(req.url);
  const id = (searchParams.get('id') || '').trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: 'Scheduled ID required' }, { status: 400 });
  }

  const item = scheduledQueue.get(id);
  if (!item) {
    return NextResponse.json({ ok: false, error: 'Scheduled message not found' }, { status: 404 });
  }

  if (item.ownerEmail !== session.email.toLowerCase()) {
    return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
  }

  scheduledQueue.delete(id);
  return NextResponse.json({ ok: true });
}
