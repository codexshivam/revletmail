import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { AwsSesDnsService } from '@/services/mail-dns-service';
import { INITIAL_ORGANIZATIONS } from '@/lib/seed-data';

function verifyWebhookSecret(req: NextRequest): boolean {
  const expected = (
    process.env.BOUNCE_WEBHOOK_SECRET ||
    process.env.REVLET_MAIL_INTERNAL_SECRET ||
    ''
  ).trim();
  if (!expected) return false;
  const authHeader = req.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided = (
    match?.[1] ||
    req.headers.get('x-webhook-secret') ||
    ''
  ).trim();
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * POST /api/webhooks/ses-sns
 * AWS SNS Bounce & Complaint Webhook Receiver (PRD Section 2.1, 3.1 & Phase 2).
 * Evaluates rolling `ses_bounce_rate` and automatically pauses outbound delivery
 * (`status = 'OUTBOUND_PAUSED'`) if `ses_bounce_rate > 5.0%`.
 */
export async function POST(req: NextRequest) {
  if (!verifyWebhookSecret(req)) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized webhook caller.' },
      { status: 401 },
    );
  }
  try {
    const payload = await req.json();
    const orgId = payload.org_id || 'org-apex-01';
    const simulatedBounceRate =
      typeof payload.ses_bounce_rate === 'number' ? payload.ses_bounce_rate : 5.42;

    const org =
      INITIAL_ORGANIZATIONS.find((o) => o.id === orgId) || INITIAL_ORGANIZATIONS[0];

    const evaluation = AwsSesDnsService.evaluateBounceProtection(
      org,
      simulatedBounceRate,
      payload.ses_complaint_rate
    );

    return NextResponse.json({
      ok: true,
      webhookType: payload.notificationType || 'Bounce',
      organization: evaluation.updatedOrg,
      autoPaused: evaluation.autoPaused,
      reason:
        evaluation.reason ||
        `Bounce rate (${evaluation.updatedOrg.ses_bounce_rate}%) is within the 5.0% AWS SES safety threshold.`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Invalid SNS webhook payload';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
