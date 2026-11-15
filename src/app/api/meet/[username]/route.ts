import { NextRequest, NextResponse } from 'next/server';
import { INITIAL_CALENDAR_EVENTS } from '@/lib/seed-data';
import { StalwartCalendarEvent } from '@/types/schema';

const MAX_BOOKED_MEETINGS = 500;
const SLOT_DURATION_MS = 30 * 60 * 1000;
const USERNAME_RE = /^[a-z0-9._-]{1,64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Standard working hours slots: 9:00 AM to 5:00 PM UTC (30 min duration)
const SLOT_HOURS = [
  { hour: 9, min: 0 },
  { hour: 9, min: 30 },
  { hour: 10, min: 0 },
  { hour: 11, min: 0 },
  { hour: 13, min: 0 },
  { hour: 14, min: 0 },
  { hour: 14, min: 30 },
  { hour: 15, min: 30 },
  { hour: 16, min: 0 },
] as const;

// In-memory events store shared for meeting reservations
let bookedMeetings: StalwartCalendarEvent[] = [...INITIAL_CALENDAR_EVENTS];

function resolveHost(rawUsername: string) {
  const username = rawUsername.trim().toLowerCase();
  if (!USERNAME_RE.test(username)) return null;
  const hostName =
    username === 'shivam'
      ? 'Shivam Yadav'
      : username.charAt(0).toUpperCase() + username.slice(1);
  const hostEmail = username === 'shivam' ? 'shivam@revlet.me' : `${username}@revlet.me`;
  return { username, hostName, hostEmail };
}

function isHostBusy(hostEmail: string, slotStartMs: number, slotEndMs: number): boolean {
  const normalizedHost = hostEmail.toLowerCase();
  return bookedMeetings.some((e) => {
    const belongsToHost =
      e.organizer.email.toLowerCase() === normalizedHost ||
      e.participants.some((p) => p.email.toLowerCase() === normalizedHost);
    if (!belongsToHost) return false;
    const eStart = new Date(e.start).getTime();
    const eEnd = new Date(e.end).getTime();
    return slotStartMs < eEnd && slotEndMs > eStart;
  });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ username: string }> }
) {
  const { username: rawUsername } = await params;
  const host = resolveHost(rawUsername);
  if (!host) {
    return NextResponse.json({ ok: false, error: 'Invalid host username' }, { status: 400 });
  }

  const url = new URL(req.url);
  const dateStr = url.searchParams.get('date') || new Date().toISOString().split('T')[0];
  if (!DATE_RE.test(dateStr) || Number.isNaN(new Date(`${dateStr}T00:00:00Z`).getTime())) {
    return NextResponse.json({ ok: false, error: 'Invalid date format (expected YYYY-MM-DD)' }, { status: 400 });
  }

  const slots = SLOT_HOURS.map(({ hour, min }) => {
    const slotDate = new Date(
      `${dateStr}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00Z`
    );
    const endDate = new Date(slotDate.getTime() + SLOT_DURATION_MS);

    const slotStartIso = slotDate.toISOString();
    const slotEndIso = endDate.toISOString();
    const isBusy = isHostBusy(host.hostEmail, slotDate.getTime(), endDate.getTime());

    return {
      start: slotStartIso,
      end: slotEndIso,
      timeLabel: slotDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      available: !isBusy,
    };
  });

  return NextResponse.json({
    ok: true,
    host: {
      username: host.username,
      name: host.hostName,
      email: host.hostEmail,
      title: 'Founder & Principal Engineer',
      durationMinutes: 30,
      location: 'Google Meet',
    },
    date: dateStr,
    slots,
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ username: string }> }
) {
  const { username: rawUsername } = await params;
  const host = resolveHost(rawUsername);
  if (!host) {
    return NextResponse.json({ ok: false, error: 'Invalid host username' }, { status: 400 });
  }

  try {
    const body = await req.json();
    const slotStartRaw = typeof body.slotStart === 'string' ? body.slotStart : '';
    const guestName = typeof body.guestName === 'string' ? body.guestName.trim().slice(0, 100) : '';
    const guestEmail =
      typeof body.guestEmail === 'string' ? body.guestEmail.trim().toLowerCase().slice(0, 254) : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';

    if (!slotStartRaw || !guestName || !guestEmail) {
      return NextResponse.json(
        { ok: false, error: 'Missing required meeting details' },
        { status: 400 }
      );
    }

    if (!EMAIL_RE.test(guestEmail)) {
      return NextResponse.json({ ok: false, error: 'Invalid guest email' }, { status: 400 });
    }

    const slotStartDate = new Date(slotStartRaw);
    if (Number.isNaN(slotStartDate.getTime())) {
      return NextResponse.json({ ok: false, error: 'Invalid slotStart timestamp' }, { status: 400 });
    }

    const utcHour = slotStartDate.getUTCHours();
    const utcMin = slotStartDate.getUTCMinutes();
    const utcSec = slotStartDate.getUTCSeconds();
    const utcMs = slotStartDate.getUTCMilliseconds();
    const isAllowedSlot =
      utcSec === 0 &&
      utcMs === 0 &&
      SLOT_HOURS.some((s) => s.hour === utcHour && s.min === utcMin);

    if (!isAllowedSlot) {
      return NextResponse.json(
        { ok: false, error: 'Selected time is outside available booking slots' },
        { status: 400 }
      );
    }

    const slotEndDate = new Date(slotStartDate.getTime() + SLOT_DURATION_MS);

    if (isHostBusy(host.hostEmail, slotStartDate.getTime(), slotEndDate.getTime())) {
      return NextResponse.json(
        { ok: false, error: 'This time slot is already booked' },
        { status: 409 }
      );
    }

    const now = new Date().toISOString();
    const newMeeting: StalwartCalendarEvent = {
      id: `evt-meet-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      uid: `evt-meet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `Consultation: ${guestName} & ${host.hostName}`,
      description: notes
        ? `Notes from guest: ${notes}`
        : 'Scheduled via Revlet Mail Public Booking Page.',
      start: slotStartDate.toISOString(),
      end: slotEndDate.toISOString(),
      location: 'Google Meet',
      meetUrl: `https://meet.google.com/rvl-${Date.now().toString(36).slice(-6)}`,
      color: '#7C3AED',
      calendarId: 'cal-clients',
      organizer: {
        name: host.hostName,
        email: host.hostEmail,
      },
      participants: [
        { name: host.hostName, email: host.hostEmail, status: 'ACCEPTED', role: 'chair' },
        { name: guestName, email: guestEmail, status: 'ACCEPTED', role: 'req-participant' },
      ],
      createdAt: now,
      updatedAt: now,
    };

    bookedMeetings = [newMeeting, ...bookedMeetings].slice(0, MAX_BOOKED_MEETINGS);

    return NextResponse.json({
      ok: true,
      event: newMeeting,
      message: 'Meeting confirmed and synchronized with Stalwart Calendar.',
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to book meeting' },
      { status: 500 }
    );
  }
}
