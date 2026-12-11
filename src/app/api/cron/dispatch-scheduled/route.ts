import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { restoreDueSnoozes } from '@/lib/mail-folder-actions';
import { submitOutboundMail } from '@/lib/mail-submission';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function isAuthorizedCron(req: NextRequest): boolean {
  const allowedSecrets = [
    (process.env.CRON_SECRET || '').trim(),
    (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim(),
    (process.env.MAIL_INTERNAL_API_SECRET || '').trim(),
  ].filter(Boolean);
  if (allowedSecrets.length === 0) return false;

  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : (req.headers.get('x-cron-secret') || '').trim();
  if (!token) return false;

  const b = Buffer.from(token, 'utf8');
  for (const sec of allowedSecrets) {
    try {
      const a = Buffer.from(sec, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
    } catch {
      // continue
    }
  }
  return false;
}

async function runDispatch(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const controlPlaneUrl = (
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  ).replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  if (!internalSecret) {
    return NextResponse.json({ ok: false, error: 'Missing internal secret' }, { status: 500 });
  }

  const snoozeRun = restoreDueSnoozes().then(() => true, (error: unknown) => {
    console.error('[snooze dispatch]', error);
    return false;
  });
  try {
    const dueRes = await fetch(`${controlPlaneUrl}/api/mail/v1/scheduled?mode=due`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${internalSecret}` },
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    });
    const dueData = await dueRes.json().catch(() => ({}));
    if (!dueRes.ok || dueData.ok !== true || !Array.isArray(dueData.jobs)) {
      await snoozeRun;
      return NextResponse.json(
        { ok: false, error: 'Could not claim due scheduled jobs.' },
        { status: 502 }
      );
    }

    const jobs: any[] = dueData.jobs;
    let sentCount = 0;
    let failedCount = 0;
    let retriedCount = 0;

    const outcomes = await Promise.allSettled(jobs.map(async (job) => {
      if (!job?.id || !job.orgId || !job.actorUid || !job.claimId) throw new Error('Invalid scheduled job claim.');
      const result = await submitOutboundMail({
        orgId: String(job.orgId || ''),
        actorUid: String(job.actorUid || ''),
        ownerEmail: String(job.ownerEmail || ''),
        fromEmail: String(job.fromEmail || job.ownerEmail || ''),
        fromName: String(job.fromName || ''),
        to: Array.isArray(job.to) ? job.to : [],
        cc: Array.isArray(job.cc) ? job.cc : [],
        bcc: Array.isArray(job.bcc) ? job.bcc : [],
        subject: String(job.subject || '(No Subject)'),
        bodyText: String(job.bodyText || ''),
        bodyHtml: String(job.bodyHtml || ''),
        inReplyTo: Array.isArray(job.inReplyTo) ? job.inReplyTo : [],
        references: Array.isArray(job.references) ? job.references : [],
        attachments: Array.isArray(job.attachments) ? job.attachments : [],
        submissionId: String(job.submissionId || job.id),
        draftId: typeof job.draftId === 'string' ? job.draftId : null,
      }).catch((error: unknown) => {
        console.error('[scheduled dispatch]', error);
        return null;
      });

      const uncertain = !result || (result.status === 409 && result.retryable) ||
        (job.deliveryState === 'unknown' && !result.ok && result.deliveryState !== 'failed');
      const nextStatus = result?.ok ? 'sent'
        : (uncertain || result?.retryable) && Number(job.attempts || 1) < 5 ? 'scheduled'
        : 'failed';

      const saved = await fetch(`${controlPlaneUrl}/api/mail/v1/scheduled`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${internalSecret}`,
        },
        body: JSON.stringify({
          orgId: job.orgId,
          id: job.id,
          systemTransition: true,
          claimId: job.claimId,
          status: nextStatus,
          error: result?.error,
          deliveryState: uncertain ? 'unknown'
            : result?.deliveryState ?? (nextStatus === 'failed' ? 'not_submitted' : undefined),
        }),
        signal: AbortSignal.timeout(5000),
      });
      const receipt = await saved.json().catch(() => null);
      if (!saved.ok || receipt?.ok !== true) throw new Error('Could not record the scheduled send outcome.');

      if (nextStatus === 'sent') sentCount++;
      else if (nextStatus === 'scheduled') retriedCount++;
      else failedCount++;
    }));

    const snoozesChecked = await snoozeRun;
    const transitionFailures = outcomes.filter(outcome => outcome.status === 'rejected').length;
    return NextResponse.json({
      transitionFailures,
      ok: snoozesChecked && transitionFailures === 0,
      claimed: jobs.length,
      sentCount,
      failedCount,
      retriedCount,
    }, { status: snoozesChecked && transitionFailures === 0 ? 200 : 502 });
  } catch (error) {
    console.error('[scheduled dispatch]', error);
    await snoozeRun;
    return NextResponse.json(
      { ok: false, error: 'Scheduled dispatch failed.' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return runDispatch(req);
}

export async function POST(req: NextRequest) {
  return runDispatch(req);
}
