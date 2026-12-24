import { NextRequest, NextResponse } from 'next/server';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import { MAX_SES_RECIPIENTS, MAX_ATTACHMENT_BYTES, MAX_COMBINED_ATTACHMENTS_BYTES, MAX_OUTBOUND_MESSAGE_BYTES } from '@/lib/mail-submission';
import { MAIL_SUBJECT_MAX_LENGTH } from '@/lib/mail-subject';

export async function GET(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  return NextResponse.json({
    ok: true,
    limits: {
      recipients: MAX_SES_RECIPIENTS,
      attachmentBytes: MAX_ATTACHMENT_BYTES,
      combinedAttachmentBytes: MAX_COMBINED_ATTACHMENTS_BYTES,
      messageBytes: MAX_OUTBOUND_MESSAGE_BYTES,
      subjectLength: MAIL_SUBJECT_MAX_LENGTH,
    },
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
