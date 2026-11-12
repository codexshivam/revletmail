import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, SESSION_COOKIE_NAME } from '@/lib/session';
import { INITIAL_CONTACTS } from '@/lib/seed-data';
import { StalwartContact } from '@/types/schema';

// In-memory contact cache for fast JMAP delta sync
let serverContacts: StalwartContact[] = [...INITIAL_CONTACTS];

export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Invalid session' }, { status: 401 });
  }

  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').toLowerCase().trim();
  const addressBook = url.searchParams.get('book');

  let results = serverContacts;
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
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Invalid session' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const now = new Date().toISOString();

    const newContact: StalwartContact = {
      id: `cnt-${Date.now().toString(36)}`,
      name: body.name || { full: 'New Contact' },
      emails: body.emails || [],
      phones: body.phones || [],
      company: body.company || '',
      jobTitle: body.jobTitle || '',
      notes: body.notes || '',
      socialLinks: body.socialLinks || [],
      addressBook: body.addressBook || 'personal',
      createdAt: now,
      updatedAt: now,
    };

    serverContacts = [newContact, ...serverContacts];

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
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Invalid session' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { id, ...updates } = body;

    serverContacts = serverContacts.map((c) =>
      c.id === id ? { ...c, ...updates, updatedAt: new Date().toISOString() } : c
    );

    const updated = serverContacts.find((c) => c.id === id);

    return NextResponse.json({
      ok: true,
      contact: updated,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to update contact' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Invalid session' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ ok: false, error: 'ID required' }, { status: 400 });
    }

    serverContacts = serverContacts.filter((c) => c.id !== id);

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to delete contact' },
      { status: 500 }
    );
  }
}
