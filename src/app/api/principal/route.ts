import { NextRequest, NextResponse } from 'next/server';
import { StalwartAdminService } from '@/services/stalwart-admin';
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
  try {
    const body = await req.json();

    if (body.type === 'list' || body.type === 'group') {
      const group = {
        id: body.id || `grp-${Date.now()}`,
        org_id: body.org_id || 'org-apex-01',
        domain_id: body.domain_id || 'dom-apex-edu',
        group_email: body.name || body.group_email,
        name: body.description || body.name,
        member_emails: body.members || body.member_emails || [],
        created_at: new Date().toISOString(),
      };
      const syncLog = await stalwartService.syncGroupDistributionList(group, false);
      return NextResponse.json({ ok: true, syncLog }, { status: 201 });
    }

    const mailbox =
      INITIAL_MAILBOXES.find((m) => m.primary_email === body.primary_email) || {
        id: body.id || `mb-${Date.now()}`,
        org_id: body.org_id || 'org-apex-01',
        domain_id: body.domain_id || 'dom-apex-edu',
        primary_email: body.primary_email || body.name,
        display_name: body.display_name || body.description || 'User',
        role: body.role || 'MEMBER',
        department_group: body.department_group || 'General',
        quota_bytes: body.quota_bytes || 536870912,
        used_bytes: 0,
        is_active: true,
        created_at: new Date().toISOString(),
      };

    const aliases = body.aliases || INITIAL_EMAIL_ALIASES.filter((a) => a.mailbox_id === mailbox.id);
    const domain = INITIAL_DOMAINS.find((d) => d.id === mailbox.domain_id);

    const syncLog = await stalwartService.createUserPrincipal(
      mailbox,
      aliases,
      domain,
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
  try {
    const body = await req.json();

    if (body.group) {
      const syncLog = await stalwartService.syncGroupDistributionList(body.group, true);
      return NextResponse.json({ ok: true, syncLog });
    }

    const mailbox =
      body.mailbox ||
      INITIAL_MAILBOXES.find((m) => m.primary_email === body.principal) ||
      INITIAL_MAILBOXES[0];
    const aliases =
      body.aliases || INITIAL_EMAIL_ALIASES.filter((a) => a.mailbox_id === mailbox.id);
    const domain =
      body.domain || INITIAL_DOMAINS.find((d) => d.id === mailbox.domain_id) || null;

    const syncLog = await stalwartService.syncUserPrincipalEmails(mailbox, aliases, domain);

    return NextResponse.json({ ok: true, syncLog });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to patch Stalwart principal';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

/**
 * GET /api/principal
 * Inspects live Stalwart principal directory representation for the organization.
 */
export async function GET() {
  const principals = [
    ...INITIAL_MAILBOXES.map((mb) => {
      const domain = INITIAL_DOMAINS.find((d) => d.id === mb.domain_id);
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
    ...INITIAL_GROUP_ALIASES.map((grp) => ({
      type: 'list',
      name: grp.group_email,
      description: grp.name,
      emails: [grp.group_email],
      members: grp.member_emails,
    })),
  ];

  return NextResponse.json({ ok: true, principals });
}
