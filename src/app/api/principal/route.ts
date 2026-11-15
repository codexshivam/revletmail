import { NextRequest, NextResponse } from 'next/server';
import { StalwartAdminService } from '@/services/stalwart-admin';
import { requireOrgAdmin } from '@/lib/route-auth';
import {
  INITIAL_DOMAINS,
  INITIAL_EMAIL_ALIASES,
  INITIAL_GROUP_ALIASES,
  INITIAL_MAILBOXES,
} from '@/lib/seed-data';

const stalwartService = new StalwartAdminService();

/**
 * POST /api/principal
 * Provisions an individual user mailbox + aliases OR a 1-to-Many group distribution list
 * inside Stalwart's unified Principal Directory (PRD Section 4.1).
 */
export async function POST(req: NextRequest) {
  const auth = requireOrgAdmin(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json();

    if (body.org_id && body.org_id !== session.orgId) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Cross-organization principal provisioning denied.' },
        { status: 403 }
      );
    }

    const orgDomainRecord = INITIAL_DOMAINS.find(
      (d) =>
        d.org_id === session.orgId &&
        (!body.domain_id || d.id === body.domain_id)
    );
    if (body.domain_id && !orgDomainRecord) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Target domain does not belong to your organization.' },
        { status: 403 }
      );
    }

    if (body.type === 'list' || body.type === 'group') {
      const groupEmail = String(body.name || body.group_email || '').toLowerCase().trim();
      if (!groupEmail || !groupEmail.endsWith(`@${session.orgDomain.toLowerCase()}`)) {
        return NextResponse.json(
          { ok: false, error: 'Forbidden: Group email must belong to your organization domain.' },
          { status: 403 }
        );
      }

      const group = {
        id: body.id || `grp-${Date.now()}`,
        org_id: session.orgId,
        domain_id: orgDomainRecord?.id || body.domain_id || '',
        group_email: groupEmail,
        name: body.description || body.name,
        member_emails: Array.isArray(body.members)
          ? body.members
          : Array.isArray(body.member_emails)
            ? body.member_emails
            : [],
        created_at: new Date().toISOString(),
      };
      const syncLog = await stalwartService.syncGroupDistributionList(group, false);
      return NextResponse.json({ ok: true, syncLog }, { status: 201 });
    }

    const primaryEmail = String(body.primary_email || body.name || '').toLowerCase().trim();
    if (!primaryEmail || !primaryEmail.endsWith(`@${session.orgDomain.toLowerCase()}`)) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Mailbox primary_email must belong to your organization domain.' },
        { status: 403 }
      );
    }

    const existingMb = INITIAL_MAILBOXES.find(
      (m) => m.primary_email === primaryEmail && m.org_id === session.orgId
    );
    const mailbox = existingMb || {
      id: body.id || `mb-${Date.now()}`,
      org_id: session.orgId,
      domain_id: orgDomainRecord?.id || body.domain_id || '',
      primary_email: primaryEmail,
      display_name: body.display_name || body.description || 'User',
      role: body.role || 'MEMBER',
      department_group: body.department_group || 'General',
      quota_bytes: body.quota_bytes || 536870912,
      used_bytes: 0,
      is_active: true,
      created_at: new Date().toISOString(),
    };

    const aliases = (
      Array.isArray(body.aliases)
        ? body.aliases
        : INITIAL_EMAIL_ALIASES.filter((a) => a.mailbox_id === mailbox.id)
    ).filter(
      (a: any) =>
        a &&
        typeof a.alias_email === 'string' &&
        a.alias_email.toLowerCase().endsWith(`@${session.orgDomain.toLowerCase()}`)
    );

    const syncLog = await stalwartService.createUserPrincipal(
      mailbox,
      aliases,
      orgDomainRecord,
      body.temp_password
    );

    return NextResponse.json({ ok: true, syncLog }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to provision Stalwart principal';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

/**
 * PATCH /api/principal
 * Synchronizes a user's `emails` array (primary_email + 1-to-1 aliases + @domain catch-all)
 * or updates a 1-to-Many group list's `members` array in Stalwart (PRD Section 4.1.1 & 4.1.3).
 */
export async function PATCH(req: NextRequest) {
  const auth = requireOrgAdmin(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json();

    if (body.group) {
      if (
        (body.group.org_id && body.group.org_id !== session.orgId) ||
        !String(body.group.group_email || '')
          .toLowerCase()
          .endsWith(`@${session.orgDomain.toLowerCase()}`)
      ) {
        return NextResponse.json(
          { ok: false, error: 'Forbidden: Cross-organization group update denied.' },
          { status: 403 }
        );
      }
      const scopedGroup = { ...body.group, org_id: session.orgId };
      const syncLog = await stalwartService.syncGroupDistributionList(scopedGroup, true);
      return NextResponse.json({ ok: true, syncLog });
    }

    const mailbox =
      body.mailbox ||
      INITIAL_MAILBOXES.find((m) => m.primary_email === body.principal && m.org_id === session.orgId);

    if (!mailbox) {
      return NextResponse.json(
        { ok: false, error: 'Target mailbox principal not found.' },
        { status: 404 }
      );
    }

    if (
      (mailbox.org_id && mailbox.org_id !== session.orgId) ||
      !String(mailbox.primary_email || '')
        .toLowerCase()
        .endsWith(`@${session.orgDomain.toLowerCase()}`)
    ) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Cross-organization mailbox update denied.' },
        { status: 403 }
      );
    }

    const scopedMailbox = { ...mailbox, org_id: session.orgId };

    const aliases = (
      Array.isArray(body.aliases)
        ? body.aliases
        : INITIAL_EMAIL_ALIASES.filter((a) => a.mailbox_id === scopedMailbox.id)
    ).filter(
      (a: any) =>
        a &&
        typeof a.alias_email === 'string' &&
        a.alias_email.toLowerCase().endsWith(`@${session.orgDomain.toLowerCase()}`) &&
        (!a.mailbox_id || a.mailbox_id === scopedMailbox.id)
    );

    let domain = INITIAL_DOMAINS.find(
      (d) => d.id === scopedMailbox.domain_id && d.org_id === session.orgId
    ) || null;
    if (body.domain) {
      if (
        (body.domain.org_id && body.domain.org_id !== session.orgId) ||
        String(body.domain.domain_name || '').toLowerCase() !== session.orgDomain.toLowerCase()
      ) {
        return NextResponse.json(
          { ok: false, error: 'Forbidden: Cross-organization domain catch-all update denied.' },
          { status: 403 }
        );
      }
      domain = { ...body.domain, org_id: session.orgId };
    }

    const syncLog = await stalwartService.syncUserPrincipalEmails(scopedMailbox, aliases, domain);

    return NextResponse.json({ ok: true, syncLog });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to patch Stalwart principal';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

/**
 * GET /api/principal
 * Inspects live Stalwart principal directory representation for the authenticated organization.
 */
export async function GET(req: NextRequest) {
  const auth = requireOrgAdmin(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const orgMailboxes = INITIAL_MAILBOXES.filter((mb) => mb.org_id === session.orgId);
  const orgGroups = INITIAL_GROUP_ALIASES.filter((grp) => grp.org_id === session.orgId);

  const principals = [
    ...orgMailboxes.map((mb) => {
      const domain = INITIAL_DOMAINS.find((d) => d.id === mb.domain_id && d.org_id === session.orgId);
      const emails = StalwartAdminService.buildPrincipalEmailsArray(
        mb,
        INITIAL_EMAIL_ALIASES,
        domain
      );
      return {
        type: 'individual',
        name: mb.primary_email,
        description: `${mb.display_name} (${mb.role})`,
        emails,
        quota: mb.quota_bytes,
      };
    }),
    ...orgGroups.map((grp) => ({
      type: 'list',
      name: grp.group_email,
      description: grp.name,
      emails: [grp.group_email],
      members: grp.member_emails,
    })),
  ];

  return NextResponse.json({ ok: true, principals });
}
