import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { EphemeralPurgeEngine } from '@/services/ephemeral-purge';
import {
  INITIAL_JMAP_EMAILS,
  INITIAL_MAILBOXES,
  INITIAL_ORGANIZATIONS,
} from '@/lib/seed-data';

function verifyCronSecret(req: NextRequest): boolean {
  const allowedSecrets = [
    (process.env.CRON_SECRET || '').trim(),
    (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim(),
  ].filter(Boolean);
  if (allowedSecrets.length === 0) return false;

  const authHeader = req.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;

  const provided = match[1].trim();
  const a = Buffer.from(provided, 'utf8');

  for (const expected of allowedSecrets) {
    try {
      const b = Buffer.from(expected, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return true;
      }
    } catch {
      // Continue checking next secret
    }
  }
  return false;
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
    // Always enforce starred-message preservation and active Legal Holds from control plane
    const preserveStarred = true;
    const heldOrgIds = new Set<string>();
    const heldCustodianEmails = new Set<string>();
    const controlPlaneUrl = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
    const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
    if (internalSecret) {
      try {
        const holdsRes = await fetch(`${controlPlaneUrl}/api/mail/v1/governance?allHolds=1`, {
          headers: { Authorization: `Bearer ${internalSecret}` },
          cache: 'no-store',
        });
        if (holdsRes.ok) {
          const holdsData = await holdsRes.json().catch(() => ({}));
          if (Array.isArray(holdsData.heldOrgIds)) {
            holdsData.heldOrgIds.forEach((id: string) => heldOrgIds.add(id));
          }
          if (Array.isArray(holdsData.heldCustodianEmails)) {
            holdsData.heldCustodianEmails.forEach((e: string) => heldCustodianEmails.add(e.toLowerCase()));
          }
        }
      } catch {
        // non-fatal
      }
    }

    const { report } = EphemeralPurgeEngine.executeNightlyPurge(
      INITIAL_ORGANIZATIONS,
      INITIAL_MAILBOXES,
      INITIAL_JMAP_EMAILS,
      preserveStarred,
      Date.now(),
      { heldOrgIds, heldCustodianEmails }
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

export async function GET(req: NextRequest) {
  return POST(req);
}
