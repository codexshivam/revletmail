import { NextRequest, NextResponse } from 'next/server';
import { EphemeralPurgeEngine } from '@/services/ephemeral-purge';
import {
  INITIAL_JMAP_EMAILS,
  INITIAL_MAILBOXES,
  INITIAL_ORGANIZATIONS,
} from '@/lib/seed-data';

/**
 * POST /api/cron/ephemeral-purge
 * Nightly 02:00 UTC 21-Day Ephemeral Storage Purge Worker (PRD Section 4.3).
 * Queries all `EPHEMERAL_21D` organizations, builds the JMAP `Email/query` +
 * `Email/set #destroy` back-reference request, and purges unstarred emails > 21 days old.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const preserveStarred = body.preserveStarred !== false;

    const { report } = EphemeralPurgeEngine.executeNightlyPurge(
      body.organizations || INITIAL_ORGANIZATIONS,
      body.mailboxes || INITIAL_MAILBOXES,
      body.emails || INITIAL_JMAP_EMAILS,
      preserveStarred
    );

    const sampleJmapBatchPayload = EphemeralPurgeEngine.buildJmapPurgePayload(
      'mb-shivam-principal',
      report.cutoff_iso,
      preserveStarred
    );

    return NextResponse.json({
      ok: true,
      schedule: '0 2 * * * (02:00 UTC)',
      report,
      jmapProtocolPayload: sampleJmapBatchPayload,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to execute 21-day purge worker';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
