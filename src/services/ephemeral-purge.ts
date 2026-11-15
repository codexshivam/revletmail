// ============================================================================
// PHASE 2C: 21-DAY EPHEMERAL STORAGE PURGE ENGINE (NIGHTLY 02:00 UTC CRON)
// Implements PRD Section 1.1.2 & Section 4.3:
//   - Queries all organizations where `retention_policy = 'EPHEMERAL_21D'`
//   - Computes `cutoff_iso = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000).toISOString()`
//   - Invokes Stalwart JMAP `Email/query` + `Email/set #destroy` back-reference
//   - Preserves starred messages (`isFlagged: true`) while purging expired unstarred
//     emails from Stalwart RocksDB index and Cloudflare R2 blob storage.
// ============================================================================

import {
  JmapEmail,
  Mailbox,
  Organization,
  PurgeExecutionReport,
} from '@/types/schema';

export class EphemeralPurgeEngine {
  public static readonly RETENTION_DAYS = 21;

  /**
   * Builds the exact RFC 8620 / RFC 8621 JMAP batch payload specified in PRD Section 4.3
   * for querying and destroying expired messages in a single round-trip.
   */
  public static buildJmapPurgePayload(
    accountId: string,
    cutoffIso: string,
    preserveStarred = true
  ) {
    return {
      using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'],
      methodCalls: [
        [
          'Email/query',
          {
            accountId,
            filter: {
              before: cutoffIso,
              ...(preserveStarred ? { notKeyword: '$flagged' } : {}),
            },
            limit: 1000,
          },
          'q0',
        ],
        [
          'Email/set',
          {
            accountId,
            '#destroy': {
              resultOf: 'q0',
              name: 'Email/query',
              path: '/ids',
            },
          },
          'd0',
        ],
      ],
    };
  }

  /**
   * Executes the 21-Day Ephemeral Storage Purge across all `EPHEMERAL_21D` organizations.
   */
  public static executeNightlyPurge(
    organizations: Organization[],
    mailboxes: Mailbox[],
    emails: JmapEmail[],
    preserveStarred = true,
    referenceNowMs = Date.now(),
    legalHold?: {
      heldOrgIds?: Set<string>;
      heldCustodianEmails?: Set<string>;
    }
  ): {
    remainingEmails: JmapEmail[];
    report: PurgeExecutionReport & { legal_hold_preserved: number };
  } {
    const cutoffMs =
      referenceNowMs - EphemeralPurgeEngine.RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const cutoffIso = new Date(cutoffMs).toISOString();

    const ephemeralOrgs = organizations.filter(
      (o) => o.retention_policy === 'EPHEMERAL_21D'
    );
    const ephemeralOrgIds = new Set(ephemeralOrgs.map((o) => o.id));
    const targetMailboxes = mailboxes.filter((m) => ephemeralOrgIds.has(m.org_id));

    let messagesPurged = 0;
    let bytesReclaimedR2 = 0;
    let starredPreserved = 0;
    let legalHoldPreserved = 0;

    const batchLogMap = new Map<
      string,
      { org_name: string; mailbox_email: string; purged_ids: string[] }
    >();

    const remainingEmails: JmapEmail[] = [];

    for (const email of emails) {
      if (!ephemeralOrgIds.has(email.orgId)) {
        remainingEmails.push(email);
        continue;
      }

      // Freeze mailboxes/orgs under Litigation / Legal Hold
      const mb = mailboxes.find((m) => m.id === email.mailboxId);
      const mbEmailLower = (mb?.primary_email || '').toLowerCase();
      const isHeld =
        Boolean(legalHold?.heldOrgIds?.has(email.orgId)) ||
        (mbEmailLower && Boolean(legalHold?.heldCustodianEmails?.has(mbEmailLower))) ||
        Boolean(legalHold?.heldCustodianEmails?.has((email.from?.email || '').toLowerCase())) ||
        Boolean(legalHold?.heldCustodianEmails?.has((email.deliveredTo || '').toLowerCase()));

      if (isHeld) {
        legalHoldPreserved += 1;
        remainingEmails.push(email);
        continue;
      }

      const receivedMs = new Date(email.receivedAt).getTime();
      const isExpired = receivedMs < cutoffMs;

      if (!isExpired) {
        remainingEmails.push(email);
        continue;
      }

      if (preserveStarred && email.isFlagged) {
        starredPreserved += 1;
        remainingEmails.push(email);
        continue;
      }

      // Expired and unstarred -> Destroyed via JMAP Email/set #destroy
      messagesPurged += 1;
      bytesReclaimedR2 += email.sizeBytes;

      const org = organizations.find((o) => o.id === email.orgId);
      const key = email.mailboxId;
      const existing = batchLogMap.get(key) || {
        org_name: org?.name || 'Organization',
        mailbox_email: mb?.primary_email || email.mailboxId,
        purged_ids: [],
      };
      existing.purged_ids.push(email.id);
      batchLogMap.set(key, existing);
    }

    const report = {
      id: `purge-${Date.now()}`,
      executed_at: new Date(referenceNowMs).toISOString(),
      cutoff_iso: cutoffIso,
      organizations_scanned: ephemeralOrgs.length,
      mailboxes_scanned: targetMailboxes.length,
      messages_purged: messagesPurged,
      bytes_reclaimed_r2: bytesReclaimedR2,
      starred_preserved: starredPreserved,
      legal_hold_preserved: legalHoldPreserved,
      jmap_batch_log: Array.from(batchLogMap.values()),
    };

    return {
      remainingEmails,
      report,
    };
  }
}
