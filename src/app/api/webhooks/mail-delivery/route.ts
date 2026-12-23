import { NextRequest, NextResponse } from 'next/server';
import { deliverPush, pushConfigured, verifyDeliverySignature, type DeliveryEvent } from '@/lib/mail-push';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  if (!pushConfigured() || !process.env.MAIL_DELIVERY_WEBHOOK_SECRET) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  const length = Number(req.headers.get('content-length') || 0);
  if (length > 8192) return NextResponse.json({ ok: false }, { status: 413 });
  const body = await req.text();
  if (Buffer.byteLength(body) > 8192 || !verifyDeliverySignature(
    body, req.headers.get('x-revlet-timestamp') || '', req.headers.get('x-revlet-signature') || '',
    process.env.MAIL_DELIVERY_WEBHOOK_SECRET,
  )) return NextResponse.json({ ok: false }, { status: 401 });
  let event: DeliveryEvent;
  try {
    event = JSON.parse(body);
    if (!event || (event.kind !== undefined && !['mail', 'state'].includes(event.kind)) || ![event.orgId, event.userId, event.emailId, event.threadId].every(
      v => typeof v === 'string' && v.length > 0 && v.length <= 512,
    ) || [event.senderName, event.senderEmail, event.subject, event.preview].some(
      v => v !== undefined && (typeof v !== 'string' || v.length > 2048),
    ) || (event.unreadCount !== undefined && (!Number.isSafeInteger(event.unreadCount) || event.unreadCount < 0))) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  try {
    const delivered = await deliverPush(event);
    return NextResponse.json({ ok: delivered }, { status: delivered ? 200 : 503 });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
