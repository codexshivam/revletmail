// ============================================================================
// PHASE 2A: AWS SES v2 DOMAIN ONBOARDING, DKIM PROVISIONING & SNS BOUNCE GUARD
// Implements PRD Section 3.2, 4.2 & 5.3.1
// ============================================================================

import { Domain, Organization, SesDkimToken } from '@/types/schema';

export interface DnsRecordRequirement {
  id: string;
  category: 'MX' | 'SPF' | 'DKIM' | 'DMARC';
  type: 'MX' | 'TXT' | 'CNAME';
  host: string;
  value: string;
  priority?: number;
  ttl: string;
  verified: boolean;
  description: string;
}

export class AwsSesDnsService {
  /**
   * Generates a single BYODKIM selector token for AWS SES v2 (`revlet._domainkey.<domain>`).
   */
  public static generateSesDkimTokens(domainName: string, verified = false): SesDkimToken[] {
    const clean = domainName.trim().toLowerCase();
    return [
      {
        token: 'revlet',
        name: `revlet._domainkey.${clean}`,
        value: 'v=DKIM1; k=rsa; p=...',
        verified,
      },
    ];
  }

  /**
   * Returns all copyable DNS records required for Stalwart Inbound MX + AWS SES v2 Outbound BYODKIM Relay.
   */
  public static getRequiredDnsRecords(domain: Domain): DnsRecordRequirement[] {
    const d = domain.domain_name;
    const dkimEntry = domain.ses_dkim_tokens?.[0];
    const records: DnsRecordRequirement[] = [
      {
        id: `mx-${domain.id}`,
        category: 'MX',
        type: 'MX',
        host: d,
        value: 'mx.revlet.me',
        priority: 10,
        ttl: '3600 (1 hr)',
        verified: domain.mx_verified,
        description: 'Stalwart Inbound Mail Exchanger (JMAP + Plus-Addressing + Catch-All)',
      },
      {
        id: `dkim-${domain.id}-0`,
        category: 'DKIM' as const,
        type: 'TXT' as const,
        host: dkimEntry?.name || `revlet._domainkey.${d}`,
        value: dkimEntry?.value || 'v=DKIM1; k=rsa; p=...',
        ttl: '3600 (1 hr)',
        verified: domain.ses_verified && Boolean(dkimEntry?.verified),
        description: 'AWS SES v2 Outbound BYODKIM Signing Key (2048-bit RSA)',
      },
      {
        id: `spf-${domain.id}`,
        category: 'SPF',
        type: 'TXT',
        host: d,
        value: 'v=spf1 mx include:_spf.mx.revlet.me include:amazonses.com ~all',
        ttl: '3600 (1 hr)',
        verified: domain.spf_verified,
        description: 'Authorizes AWS SES v2 outbound relay and Revlet Stalwart ingress',
      },
      {
        id: `dmarc-${domain.id}`,
        category: 'DMARC',
        type: 'TXT',
        host: `_dmarc.${d}`,
        value: 'v=DMARC1; p=quarantine; pct=100;',
        ttl: '3600 (1 hr)',
        verified: domain.mx_verified && domain.spf_verified && domain.ses_verified,
        description: 'Domain-based Message Authentication, Reporting & Conformance policy',
      },
    ];

    return records;
  }

  /**
   * Processes an AWS SNS Bounce or Complaint webhook notification.
   * PRD Section 3.1: Auto-pauses organization outbound (`OUTBOUND_PAUSED`) if
   * rolling `ses_bounce_rate` exceeds 5.0%.
   */
  public static evaluateBounceProtection(
    org: Organization,
    newBounceRate: number,
    newComplaintRate?: number
  ): {
    updatedOrg: Organization;
    autoPaused: boolean;
    reason?: string;
  } {
    const roundedBounce = Number(newBounceRate.toFixed(2));
    const roundedComplaint =
      newComplaintRate !== undefined
        ? Number(newComplaintRate.toFixed(3))
        : org.ses_complaint_rate;

    const shouldPause = roundedBounce > 5.0;
    const nextStatus = shouldPause
      ? 'OUTBOUND_PAUSED'
      : org.status === 'OUTBOUND_PAUSED' && roundedBounce <= 5.0
      ? 'ACTIVE'
      : org.status;

    return {
      updatedOrg: {
        ...org,
        ses_bounce_rate: roundedBounce,
        ses_complaint_rate: roundedComplaint,
        status: nextStatus,
      },
      autoPaused: shouldPause,
      reason: shouldPause
        ? `AWS SES rolling bounce rate (${roundedBounce}%) exceeded the 5.0% safety threshold. Outbound relay automatically paused.`
        : undefined,
    };
  }
}
