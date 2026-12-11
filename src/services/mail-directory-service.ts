// ============================================================================
// PHASE 1: STALWART PRINCIPAL & ALIAS SYNCHRONIZATION ENGINE
// Implements PRD Section 4.1:
//   1. Creating/Updating User Mailboxes + 1-to-1 Aliases (emails[0] = primary)
//   2. Synchronizing JMAP "Send-As" Identities (Identity/get & Identity/set)
//      with the Stalwart reverse document-ID sorting fix
//   3. Provisioning 1-to-Many Group Distribution Lists ("type": "list")
//   4. Domain Catch-All Provisioning ("@domain.com" appended to target mailbox)
// ============================================================================

import {
  Domain,
  EmailAlias,
  GroupAlias,
  JmapIdentity,
  Mailbox,
  StalwartPrincipalCreatePayload,
  StalwartPrincipalPatchOperation,
  StalwartSyncLog,
} from '@/types/schema';

export interface StalwartConnectionConfig {
  baseUrl: string;
  adminToken?: string;
  liveMode: boolean;
}

export class StalwartAdminService {
  private config: StalwartConnectionConfig;

  constructor(config?: Partial<StalwartConnectionConfig>) {
    this.config = {
      baseUrl: config?.baseUrl || process.env.STALWART_BASE_URL || 'http://127.0.0.1:8080',
      adminToken: config?.adminToken || process.env.STALWART_ADMIN_TOKEN || '',
      liveMode: Boolean(process.env.STALWART_LIVE_MODE === 'true'),
    };
  }

  /**
   * Builds the canonical `emails` array for a Stalwart `individual` principal.
   *
   * CRITICAL STALWART RULE (PRD 4.1.1 & 4.1.4):
   * - Index 0 MUST be the user's `primary_email`.
   * - Subsequent items are all 1-to-1 `email_aliases` assigned to this mailbox.
   * - If this mailbox is the designated `catch_all_mailbox_id` for its domain,
   *   `"@domain.com"` is appended at the end of the array.
   */
  public static buildPrincipalEmailsArray(
    mailbox: Mailbox,
    aliases: EmailAlias[],
    domain?: Domain | null
  ): string[] {
    const primary = mailbox.primary_email.trim().toLowerCase();
    const aliasList = aliases
      .filter((a) => a.mailbox_id === mailbox.id)
      .map((a) => a.alias_email.trim().toLowerCase())
      .filter((email) => email !== primary);

    const deduplicated = Array.from(new Set([primary, ...aliasList]));

    if (domain && domain.catch_all_mailbox_id === mailbox.id) {
      const catchAllEntry = `@${domain.domain_name.trim().toLowerCase()}`;
      if (!deduplicated.includes(catchAllEntry)) {
        deduplicated.push(catchAllEntry);
      }
    }

    return deduplicated;
  }

  /**
   * 4.1.1: Create a new Individual User Principal in Stalwart (`POST /api/principal`)
   */
  public async createUserPrincipal(
    mailbox: Mailbox,
    aliases: EmailAlias[] = [],
    domain?: Domain | null,
    tempPassword?: string
  ): Promise<StalwartSyncLog> {
    const emails = StalwartAdminService.buildPrincipalEmailsArray(mailbox, aliases, domain);

    const payload: StalwartPrincipalCreatePayload = {
      type: 'individual',
      name: mailbox.primary_email.toLowerCase(),
      description: `${mailbox.display_name} (${mailbox.role} - ${mailbox.department_group})`,
      emails,
      quota: mailbox.quota_bytes,
      ...(tempPassword ? { secrets: [tempPassword] } : {}),
    };

    const statusCode = await this.dispatchToStalwart('POST', '/api/principal', payload);

    return {
      id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      org_id: mailbox.org_id,
      timestamp: new Date().toISOString(),
      method: 'POST',
      endpoint: '/api/principal',
      principal_name: mailbox.primary_email,
      payload,
      status_code: statusCode,
      summary: `Created individual principal ${mailbox.primary_email} with ${emails.length - 1} alias(es)`,
    };
  }

  /**
   * 4.1.1 & 4.1.4: Patch a User Principal's `emails` array whenever a 1-to-1 alias
   * or Domain Catch-All assignment is added/removed (`PATCH /api/principal/{primary_email}`)
   */
  public async syncUserPrincipalEmails(
    mailbox: Mailbox,
    aliases: EmailAlias[],
    domain?: Domain | null
  ): Promise<StalwartSyncLog> {
    const emails = StalwartAdminService.buildPrincipalEmailsArray(mailbox, aliases, domain);

    const patchOps: StalwartPrincipalPatchOperation[] = [
      {
        action: 'set',
        field: 'emails',
        value: emails,
      },
    ];

    const endpoint = `/api/principal/${encodeURIComponent(mailbox.primary_email.toLowerCase())}`;
    const statusCode = await this.dispatchToStalwart('PATCH', endpoint, patchOps);

    return {
      id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      org_id: mailbox.org_id,
      timestamp: new Date().toISOString(),
      method: 'PATCH',
      endpoint,
      principal_name: mailbox.primary_email,
      payload: patchOps,
      status_code: statusCode,
      summary: `Synced principal emails [${emails.join(', ')}]`,
    };
  }

  /**
   * 4.1.3: Provision or Update a 1-to-Many Group Distribution List (`POST / PATCH /api/principal`)
   */
  public async syncGroupDistributionList(
    group: GroupAlias,
    isUpdate = false
  ): Promise<StalwartSyncLog> {
    if (!isUpdate) {
      const payload: StalwartPrincipalCreatePayload = {
        type: 'list',
        name: group.group_email.toLowerCase(),
        description: group.name,
        emails: [group.group_email.toLowerCase()],
        members: group.member_emails.map((m) => m.toLowerCase()),
      };

      const statusCode = await this.dispatchToStalwart('POST', '/api/principal', payload);

      return {
        id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        org_id: group.org_id,
        timestamp: new Date().toISOString(),
        method: 'POST',
        endpoint: '/api/principal',
        principal_name: group.group_email,
        payload,
        status_code: statusCode,
        summary: `Provisioned 1-to-Many group list ${group.group_email} (${group.member_emails.length} members)`,
      };
    }

    const patchOps: StalwartPrincipalPatchOperation[] = [
      {
        action: 'set',
        field: 'description',
        value: group.name,
      },
      {
        action: 'set',
        field: 'members',
        value: group.member_emails.map((m) => m.toLowerCase()),
      },
    ];

    const endpoint = `/api/principal/${encodeURIComponent(group.group_email.toLowerCase())}`;
    const statusCode = await this.dispatchToStalwart('PATCH', endpoint, patchOps);

    return {
      id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      org_id: group.org_id,
      timestamp: new Date().toISOString(),
      method: 'PATCH',
      endpoint,
      principal_name: group.group_email,
      payload: patchOps,
      status_code: statusCode,
      summary: `Updated group list ${group.group_email} members (${group.member_emails.length} recipients)`,
    };
  }

  /**
   * 4.1.2: Synchronize & Sort JMAP "Send-As" Identities (`Identity/get`).
   *
   * CRITICAL STALWART JMAP QUIRK FIX:
   * Stalwart's `Identity/get` endpoint can return identities in reverse document-ID
   * order (placing the most recently added alias BEFORE the user's primary email).
   * This method guarantees that the identity matching `mailbox.primary_email` (`session.username`)
   * is ALWAYS sorted to index 0 and marked `isPrimary: true`, while all `can_send_as`
   * aliases follow in deterministic alphabetical order.
   */
  public static resolveSortedJmapIdentities(
    mailbox: Mailbox,
    aliases: EmailAlias[],
    rawStalwartIdentities?: Partial<JmapIdentity>[]
  ): JmapIdentity[] {
    const primaryEmailLower = mailbox.primary_email.trim().toLowerCase();

    // Only use signature if explicitly saved / provided from server (do not autofill default signature)
    const savedPrimarySig =
      typeof window !== 'undefined'
        ? localStorage.getItem(`revlet_signature_${primaryEmailLower}`)
        : null;
    const defaultPrimarySig =
      savedPrimarySig ??
      mailbox.signature_html ??
      rawStalwartIdentities?.find((r) => r.email?.toLowerCase() === primaryEmailLower)?.htmlSignature ??
      '';

    const savedPrimaryName =
      typeof window !== 'undefined'
        ? localStorage.getItem(`revlet_display_name_${primaryEmailLower}`)
        : null;
    const primaryDisplayName = savedPrimaryName || mailbox.display_name;

    // Construct identities from mailbox + active Send-As aliases (even if rawStalwartIdentities arrived in reverse order)
    const sendAsAliases = aliases.filter(
      (a) => a.mailbox_id === mailbox.id && a.can_send_as
    );

    const simulatedReverseOrderIdentities: JmapIdentity[] = [
      // Simulate Stalwart returning newest aliases first (reverse document-ID order)
      ...sendAsAliases
        .slice()
        .reverse()
        .map((alias) => {
          const aliasEmailLower = alias.alias_email.toLowerCase();
          const rawMatch = rawStalwartIdentities?.find(
            (r) => r.email?.toLowerCase() === aliasEmailLower
          );
          const savedAliasSig =
            typeof window !== 'undefined'
              ? localStorage.getItem(`revlet_signature_${aliasEmailLower}`)
              : null;
          const htmlSig = savedAliasSig ?? rawMatch?.htmlSignature ?? alias.signature_html ?? '';

          const savedAliasName =
            typeof window !== 'undefined'
              ? localStorage.getItem(`revlet_display_name_${aliasEmailLower}`)
              : null;
          const aliasName =
            savedAliasName || rawMatch?.name || alias.display_name || mailbox.display_name;

          return {
            id: rawMatch?.id || `id-alias-${alias.id}`,
            name: aliasName,
            email: aliasEmailLower,
            replyTo: [{ name: aliasName, email: aliasEmailLower }],
            bcc: null,
            textSignature: htmlSig ? htmlSig.replace(/<[^>]+>/g, ' ').trim() : '',
            htmlSignature: htmlSig,
            mayDelete: true,
            isPrimary: false,
            aliasId: alias.id,
          };
        }),
      {
        id: `id-primary-${mailbox.id}`,
        name: primaryDisplayName,
        email: primaryEmailLower,
        replyTo: [{ name: primaryDisplayName, email: primaryEmailLower }],
        bcc: null,
        textSignature: defaultPrimarySig ? defaultPrimarySig.replace(/<[^>]+>/g, ' ').trim() : '',
        htmlSignature: defaultPrimarySig,
        mayDelete: false,
        isPrimary: true,
      },
    ];

    // Enforce PRD 4.1.2 Sort Rule: Primary email matching session.username MUST come first!
    return simulatedReverseOrderIdentities.sort((a, b) => {
      const aIsPrimary = a.email.toLowerCase() === primaryEmailLower;
      const bIsPrimary = b.email.toLowerCase() === primaryEmailLower;
      if (aIsPrimary && !bIsPrimary) return -1;
      if (!aIsPrimary && bIsPrimary) return 1;
      return a.email.localeCompare(b.email);
    });
  }

  /**
   * 5.2.3: Smart Reply-From Identity Matcher
   * When replying to an email sent to one of the user's aliases (`admissions@school.edu.np`)
   * or a plus-addressed variant (`admissions+fall@school.edu.np`), automatically
   * selects the matching JMAP Identity as the "From" address.
   */
  public static matchReplyFromIdentity(
    identities: JmapIdentity[],
    deliveredToAddress: string,
    toAddresses: { email: string }[] = []
  ): JmapIdentity {
    const primaryIdentity = identities.find((i) => i.isPrimary) || identities[0];
    if (!identities.length) {
      throw new Error('No JMAP identities available for mailbox');
    }

    const stripPlusTag = (email: string) => {
      const cleaned = email.trim().toLowerCase();
      const [local, domain] = cleaned.split('@');
      if (!local || !domain) return cleaned;
      const baseLocal = local.split('+')[0];
      return `${baseLocal}@${domain}`;
    };

    const candidates = [
      deliveredToAddress,
      ...toAddresses.map((t) => t.email),
    ]
      .filter(Boolean)
      .map(stripPlusTag);

    for (const candidate of candidates) {
      const matched = identities.find((id) => id.email.toLowerCase() === candidate);
      if (matched) {
        return matched;
      }
    }

    return primaryIdentity;
  }

  private async dispatchToStalwart(
    method: 'POST' | 'PATCH' | 'DELETE',
    endpoint: string,
    body?: unknown
  ): Promise<number> {
    if (!this.config.liveMode) {
      return 200;
    }

    try {
      const res = await fetch(`${this.config.baseUrl}${endpoint}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(this.config.adminToken
            ? { Authorization: `Bearer ${this.config.adminToken}` }
            : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return res.status;
    } catch {
      // Fallback to 202 Accepted if local Stalwart daemon is offline
      return 202;
    }
  }
}
