import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import { INITIAL_CALENDAR_EVENTS, INITIAL_CALENDARS } from '@/lib/seed-data';
import { StalwartCalendarEvent } from '@/types/schema';

interface ScopedEvent {
  orgId: string;
  event: StalwartCalendarEvent;
}

const DEFAULT_ORG_ID = 'org-revlet-default';
const VALID_RSVP_STATUSES = new Set(['ACCEPTED', 'DECLINED', 'TENTATIVE', 'NEEDS_ACTION']);

let serverEvents: ScopedEvent[] = INITIAL_CALENDAR_EVENTS.map((event) => ({
  orgId: DEFAULT_ORG_ID,
  event,
}));

function isEventMember(event: StalwartCalendarEvent, userEmail: string): boolean {
  if (event.organizer.email.toLowerCase() === userEmail) return true;
  return event.participants.some((p) => p.email.toLowerCase() === userEmail);
}

export async function GET(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const userEmail = session.email.toLowerCase();

  const url = new URL(req.url);
  const start = url.searchParams.get('start');
  const end = url.searchParams.get('end');
  const calId = url.searchParams.get('cal');

  let results = serverEvents
    .filter((entry) => entry.orgId === session.orgId && isEventMember(entry.event, userEmail))
    .map((entry) => entry.event);

  if (calId) {
    results = results.filter((e) => e.calendarId === calId);
  }

  if (start && end) {
    const startTime = new Date(start).getTime();
    const endTime = new Date(end).getTime();
    if (!Number.isNaN(startTime) && !Number.isNaN(endTime)) {
      results = results.filter((e) => {
        const eStart = new Date(e.start).getTime();
        const eEnd = new Date(e.end).getTime();
        return eStart < endTime && eEnd > startTime;
      });
    }
  }

  return NextResponse.json({
    ok: true,
    events: results,
    calendars: INITIAL_CALENDARS,
  });
}

export async function POST(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json();
    const now = new Date().toISOString();
    const startDate = body.start ? new Date(body.start) : new Date(now);
    const endDate = body.end
      ? new Date(body.end)
      : new Date(startDate.getTime() + 3600 * 1000);

    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      return NextResponse.json({ ok: false, error: 'Invalid event dates' }, { status: 400 });
    }

    const newEvent: StalwartCalendarEvent = {
      id: `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      uid: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : 'Untitled Event',
      description: typeof body.description === 'string' ? body.description.slice(0, 4000) : '',
      start: startDate.toISOString(),
      end: endDate.toISOString(),
      allDay: Boolean(body.allDay),
      location: typeof body.location === 'string' ? body.location.slice(0, 300) : '',
      meetUrl: typeof body.meetUrl === 'string' ? body.meetUrl.slice(0, 500) : '',
      color: typeof body.color === 'string' ? body.color.slice(0, 32) : '#2563EB',
      calendarId: typeof body.calendarId === 'string' ? body.calendarId.slice(0, 64) : 'cal-primary',
      organizer: {
        name: session.displayName,
        email: session.email,
      },
      participants: Array.isArray(body.participants)
        ? body.participants
        : [
            {
              name: session.displayName,
              email: session.email,
              status: 'ACCEPTED',
              role: 'chair',
            },
          ],
      sourceEmailThreadId:
        typeof body.sourceEmailThreadId === 'string' ? body.sourceEmailThreadId.slice(0, 128) : undefined,
      createdAt: now,
      updatedAt: now,
    };

    serverEvents = [...serverEvents, { orgId: session.orgId, event: newEvent }];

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
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const userEmail = session.email.toLowerCase();

  try {
    const body = await req.json();
    const id = typeof body.id === 'string' ? body.id : '';
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Event ID required' }, { status: 400 });
    }

    const idx = serverEvents.findIndex((entry) => entry.event.id === id);
    if (idx === -1) {
      return NextResponse.json({ ok: false, error: 'Event not found' }, { status: 404 });
    }

    const existing = serverEvents[idx];
    if (existing.orgId !== session.orgId || !isEventMember(existing.event, userEmail)) {
      return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
    }

    const curr = existing.event;

    // Handle RSVP action
    if (body.action === 'rsvp' && typeof body.status === 'string') {
      if (!VALID_RSVP_STATUSES.has(body.status)) {
        return NextResponse.json({ ok: false, error: 'Invalid RSVP status' }, { status: 400 });
      }
      const status = body.status as StalwartCalendarEvent['participants'][number]['status'];
      const participants = curr.participants.map((p) =>
        p.email.toLowerCase() === userEmail ? { ...p, status } : p
      );
      const updatedEvent: StalwartCalendarEvent = {
        ...curr,
        participants,
        updatedAt: new Date().toISOString(),
      };
      serverEvents[idx] = { ...existing, event: updatedEvent };
      return NextResponse.json({ ok: true, event: updatedEvent });
    }

    // Only organizer can edit event details
    if (curr.organizer.email.toLowerCase() !== userEmail) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Only organizer can modify event' },
        { status: 403 }
      );
    }

    const updatedEvent: StalwartCalendarEvent = {
      ...curr,
      title: typeof body.title === 'string' ? body.title.slice(0, 200) : curr.title,
      description:
        typeof body.description === 'string' ? body.description.slice(0, 4000) : curr.description,
      start: typeof body.start === 'string' ? body.start : curr.start,
      end: typeof body.end === 'string' ? body.end : curr.end,
      allDay: typeof body.allDay === 'boolean' ? body.allDay : curr.allDay,
      location: typeof body.location === 'string' ? body.location.slice(0, 300) : curr.location,
      meetUrl: typeof body.meetUrl === 'string' ? body.meetUrl.slice(0, 500) : curr.meetUrl,
      color: typeof body.color === 'string' ? body.color.slice(0, 32) : curr.color,
      calendarId:
        typeof body.calendarId === 'string' ? body.calendarId.slice(0, 64) : curr.calendarId,
      participants: Array.isArray(body.participants) ? body.participants : curr.participants,
      updatedAt: new Date().toISOString(),
    };

    serverEvents[idx] = { ...existing, event: updatedEvent };

    return NextResponse.json({
      ok: true,
      event: updatedEvent,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to update calendar event' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const userEmail = session.email.toLowerCase();

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ ok: false, error: 'ID required' }, { status: 400 });
    }

    const existing = serverEvents.find((entry) => entry.event.id === id);
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'Event not found' }, { status: 404 });
    }

    if (
      existing.orgId !== session.orgId ||
      existing.event.organizer.email.toLowerCase() !== userEmail
    ) {
      return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
    }

    serverEvents = serverEvents.filter((entry) => entry.event.id !== id);

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to delete calendar event' },
      { status: 500 }
    );
  }
}
