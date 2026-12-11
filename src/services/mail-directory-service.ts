import type { EmailAlias, JmapIdentity, Mailbox } from '@/types/schema';

export class StalwartAdminService {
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
}
