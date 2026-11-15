import { NextRequest, NextResponse } from 'next/server';
import { AwsSesDnsService } from '@/services/mail-dns-service';
import { INITIAL_ORGANIZATIONS } from '@/lib/seed-data';

/**
 * POST /api/webhooks/ses-sns
 * AWS SNS Bounce & Complaint Webhook Receiver (PRD Section 2.1, 3.1 & Phase 2).
 * Evaluates rolling `ses_bounce_rate` and automatically pauses outbound delivery
 * (`status = 'OUTBOUND_PAUSED'`) if `ses_bounce_rate > 5.0%`.
 */
export async function POST(req: NextRequest) {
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
