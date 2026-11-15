import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { EphemeralPurgeEngine } from '@/services/ephemeral-purge';
import {
  INITIAL_JMAP_EMAILS,
  INITIAL_MAILBOXES,
  INITIAL_ORGANIZATIONS,
} from '@/lib/seed-data';

function verifyCronSecret(req: NextRequest): boolean {
  const expected = (process.env.CRON_SECRET || '').trim();
  if (!expected) return false;
  const authHeader = req.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const provided = match[1].trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * POST /api/cron/ephemeral-purge
 * Nightly 02:00 UTC 21-Day Ephemeral Storage Purge Worker (PRD Section 4.3).
 * Queries all `EPHEMERAL_21D` organizations, builds the JMAP `Email/query` +
 * `Email/set #destroy` back-reference request, and purges unstarred emails > 21 days old.
 */
export async function POST(req: NextRequest) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized: Valid CRON_SECRET bearer token required.' },
      { status: 401 }
    );
  }

  try {
    // Always enforce starred-message preservation and authoritative tenant records server-side
    const preserveStarred = true;

    const { report } = EphemeralPurgeEngine.executeNightlyPurge(
      INITIAL_ORGANIZATIONS,
      INITIAL_MAILBOXES,
      INITIAL_JMAP_EMAILS,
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
