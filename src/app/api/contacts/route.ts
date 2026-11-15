import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import { INITIAL_CONTACTS } from '@/lib/seed-data';
import { StalwartContact } from '@/types/schema';

interface ScopedContact {
  orgId: string;
  ownerEmail: string;
  contact: StalwartContact;
}

const DEFAULT_ORG_ID = 'org-revlet-default';
const DEFAULT_OWNER_EMAIL = 'shivam@revlet.me';

// In-memory contact cache for fast JMAP delta sync, scoped by orgId and ownerEmail
let serverContacts: ScopedContact[] = INITIAL_CONTACTS.map((contact) => ({
  orgId: DEFAULT_ORG_ID,
  ownerEmail: DEFAULT_OWNER_EMAIL,
  contact,
}));

function canReadContact(entry: ScopedContact, orgId: string, userEmail: string): boolean {
  if (entry.orgId !== orgId) return false;
  if (entry.contact.addressBook === 'directory') return true;
  return entry.ownerEmail === userEmail;
}

function canWriteContact(
  entry: ScopedContact,
  orgId: string,
  userEmail: string,
  isOrgAdmin: boolean
): boolean {
  if (entry.orgId !== orgId) return false;
  if (entry.contact.addressBook === 'directory') {
    return isOrgAdmin || entry.ownerEmail === userEmail;
  }
  return entry.ownerEmail === userEmail;
}

export async function GET(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const userEmail = session.email.toLowerCase();

  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').toLowerCase().trim();
  const addressBook = url.searchParams.get('book');

  let results = serverContacts
    .filter((entry) => canReadContact(entry, session.orgId, userEmail))
    .map((entry) => entry.contact);

  if (addressBook && addressBook !== 'all') {
    results = results.filter((c) => c.addressBook === addressBook);
  }

  if (q) {
    results = results.filter(
      (c) =>
        c.name.full.toLowerCase().includes(q) ||
        c.emails.some((e) => e.value.toLowerCase().includes(q)) ||
        (c.company && c.company.toLowerCase().includes(q))
    );
  }

  return NextResponse.json({
    ok: true,
    contacts: results,
    total: results.length,
  });
}

export async function POST(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const userEmail = session.email.toLowerCase();

  try {
    const body = await req.json();
    const now = new Date().toISOString();
    const addressBook: StalwartContact['addressBook'] =
      body.addressBook === 'collected' || body.addressBook === 'directory'
        ? body.addressBook
        : 'personal';

    if (addressBook === 'directory' && session.role !== 'ORG_ADMIN') {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Only org admins can create directory contacts' },
        { status: 403 }
      );
    }

    const newContact: StalwartContact = {
      id: `cnt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name:
        body.name && typeof body.name === 'object' && typeof body.name.full === 'string'
          ? {
              full: body.name.full.slice(0, 120),
              given: typeof body.name.given === 'string' ? body.name.given.slice(0, 80) : undefined,
              family: typeof body.name.family === 'string' ? body.name.family.slice(0, 80) : undefined,
            }
          : { full: 'New Contact' },
      emails: Array.isArray(body.emails) ? body.emails : [],
      phones: Array.isArray(body.phones) ? body.phones : [],
      company: typeof body.company === 'string' ? body.company.slice(0, 120) : '',
      jobTitle: typeof body.jobTitle === 'string' ? body.jobTitle.slice(0, 120) : '',
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 2000) : '',
      socialLinks: Array.isArray(body.socialLinks) ? body.socialLinks : [],
      addressBook,
      createdAt: now,
      updatedAt: now,
    };

    serverContacts = [
      { orgId: session.orgId, ownerEmail: userEmail, contact: newContact },
      ...serverContacts,
    ];

    return NextResponse.json({
      ok: true,
      contact: newContact,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to create contact' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const userEmail = session.email.toLowerCase();
  const isOrgAdmin = session.role === 'ORG_ADMIN';

  try {
    const body = await req.json();
    const id = typeof body.id === 'string' ? body.id : '';
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Contact ID required' }, { status: 400 });
    }

    const idx = serverContacts.findIndex((entry) => entry.contact.id === id);
    if (idx === -1) {
      return NextResponse.json({ ok: false, error: 'Contact not found' }, { status: 404 });
    }

    const existing = serverContacts[idx];
    if (!canWriteContact(existing, session.orgId, userEmail, isOrgAdmin)) {
      return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
    }

    const curr = existing.contact;
    const nextAddressBook: StalwartContact['addressBook'] =
      body.addressBook === 'personal' ||
      body.addressBook === 'collected' ||
      body.addressBook === 'directory'
        ? body.addressBook
        : curr.addressBook;

    if (nextAddressBook === 'directory' && !isOrgAdmin) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Only org admins can assign directory contacts' },
        { status: 403 }
      );
    }

    const updatedContact: StalwartContact = {
      ...curr,
      name:
        body.name && typeof body.name === 'object' && typeof body.name.full === 'string'
          ? {
              full: body.name.full.slice(0, 120),
              given: typeof body.name.given === 'string' ? body.name.given.slice(0, 80) : undefined,
              family: typeof body.name.family === 'string' ? body.name.family.slice(0, 80) : undefined,
            }
          : curr.name,
      emails: Array.isArray(body.emails) ? body.emails : curr.emails,
      phones: Array.isArray(body.phones) ? body.phones : curr.phones,
      company: typeof body.company === 'string' ? body.company.slice(0, 120) : curr.company,
      jobTitle: typeof body.jobTitle === 'string' ? body.jobTitle.slice(0, 120) : curr.jobTitle,
      avatarUrl: typeof body.avatarUrl === 'string' ? body.avatarUrl.slice(0, 500) : curr.avatarUrl,
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 2000) : curr.notes,
      socialLinks: Array.isArray(body.socialLinks) ? body.socialLinks : curr.socialLinks,
      addressBook: nextAddressBook,
      updatedAt: new Date().toISOString(),
    };

    serverContacts[idx] = { ...existing, contact: updatedContact };

    return NextResponse.json({
      ok: true,
      contact: updatedContact,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to update contact' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const userEmail = session.email.toLowerCase();
  const isOrgAdmin = session.role === 'ORG_ADMIN';

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ ok: false, error: 'ID required' }, { status: 400 });
    }

    const existing = serverContacts.find((entry) => entry.contact.id === id);
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'Contact not found' }, { status: 404 });
    }

    if (!canWriteContact(existing, session.orgId, userEmail, isOrgAdmin)) {
      return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
    }

    serverContacts = serverContacts.filter((entry) => entry.contact.id !== id);

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to delete contact' },
      { status: 500 }
    );
  }
}
