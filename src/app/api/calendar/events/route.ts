import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, SESSION_COOKIE_NAME } from '@/lib/session';
import { INITIAL_CALENDAR_EVENTS, INITIAL_CALENDARS } from '@/lib/seed-data';
import { StalwartCalendarEvent } from '@/types/schema';

let serverEvents: StalwartCalendarEvent[] = [...INITIAL_CALENDAR_EVENTS];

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
  const start = url.searchParams.get('start');
  const end = url.searchParams.get('end');
  const calId = url.searchParams.get('cal');

  let results = serverEvents;
  if (calId) {
    results = results.filter((e) => e.calendarId === calId);
  }

  if (start && end) {
    const startTime = new Date(start).getTime();
    const endTime = new Date(end).getTime();
    results = results.filter((e) => {
      const eStart = new Date(e.start).getTime();
      const eEnd = new Date(e.end).getTime();
      return eStart < endTime && eEnd > startTime;
    });
  }

  return NextResponse.json({
    ok: true,
    events: results,
    calendars: INITIAL_CALENDARS,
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

    const newEvent: StalwartCalendarEvent = {
      id: `evt-${Date.now().toString(36)}`,
      uid: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: body.title || 'Untitled Event',
      description: body.description || '',
      start: body.start || now,
      end: body.end || new Date(Date.now() + 3600 * 1000).toISOString(),
      allDay: Boolean(body.allDay),
      location: body.location || '',
      meetUrl: body.meetUrl || '',
      color: body.color || '#2563EB',
      calendarId: body.calendarId || 'cal-primary',
      organizer: body.organizer || {
        name: session.displayName,
        email: session.email,
      },
      participants: body.participants || [
        {
          name: session.displayName,
          email: session.email,
          status: 'ACCEPTED',
          role: 'chair',
        },
      ],
      sourceEmailThreadId: body.sourceEmailThreadId,
      createdAt: now,
      updatedAt: now,
    };

    serverEvents = [...serverEvents, newEvent];

    return NextResponse.json({
      ok: true,
      event: newEvent,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to create calendar event' },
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
    const { id, action, status, ...updates } = body;

    // Handle RSVP action
    if (action === 'rsvp' && status) {
      serverEvents = serverEvents.map((e) => {
        if (e.id !== id) return e;
        const participants = e.participants.map((p) =>
          p.email.toLowerCase() === session.email.toLowerCase()
            ? { ...p, status }
            : p
        );
        return { ...e, participants, updatedAt: new Date().toISOString() };
      });
    } else {
      serverEvents = serverEvents.map((e) =>
        e.id === id ? { ...e, ...updates, updatedAt: new Date().toISOString() } : e
      );
    }

    const updated = serverEvents.find((e) => e.id === id);

    return NextResponse.json({
      ok: true,
      event: updated,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to update calendar event' },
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

    serverEvents = serverEvents.filter((e) => e.id !== id);

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to delete calendar event' },
      { status: 500 }
    );
  }
}
