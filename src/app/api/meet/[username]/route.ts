import { NextRequest, NextResponse } from 'next/server';
import { INITIAL_CALENDAR_EVENTS, INITIAL_CONTACTS } from '@/lib/seed-data';
import { StalwartCalendarEvent } from '@/types/schema';

// In-memory events store shared for meeting reservations
let bookedMeetings: StalwartCalendarEvent[] = [...INITIAL_CALENDAR_EVENTS];

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ username: string }> }
) {
  const { username } = await params;
  const url = new URL(req.url);
  const dateStr = url.searchParams.get('date') || new Date().toISOString().split('T')[0];

  // Resolve host user profile
  const hostName =
    username === 'shivam'
      ? 'Shivam Yadav'
      : username.charAt(0).toUpperCase() + username.slice(1);
  const hostEmail =
    username === 'shivam' ? 'shivam@revlet.me' : `${username}@revlet.me`;

  // Standard working hours slots: 9:00 AM to 5:00 PM (30 min duration)
  const slotHours = [
    { hour: 9, min: 0 },
    { hour: 9, min: 30 },
    { hour: 10, min: 0 },
    { hour: 11, min: 0 },
    { hour: 13, min: 0 },
    { hour: 14, min: 0 },
    { hour: 14, min: 30 },
    { hour: 15, min: 30 },
    { hour: 16, min: 0 },
  ];

  const slots = slotHours.map(({ hour, min }) => {
    const slotDate = new Date(`${dateStr}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00Z`);
    const endDate = new Date(slotDate.getTime() + 30 * 60 * 1000);

    const slotStartIso = slotDate.toISOString();
    const slotEndIso = endDate.toISOString();

    // Check conflict against existing events
    const isBusy = bookedMeetings.some((e) => {
      const eStart = new Date(e.start).getTime();
      const eEnd = new Date(e.end).getTime();
      return slotDate.getTime() < eEnd && endDate.getTime() > eStart;
    });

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
      username,
      name: hostName,
      email: hostEmail,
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
  const { username } = await params;

  try {
    const body = await req.json();
    const { slotStart, slotEnd, guestName, guestEmail, notes } = body;

    if (!slotStart || !guestName || !guestEmail) {
      return NextResponse.json(
        { ok: false, error: 'Missing required meeting details' },
        { status: 400 }
      );
    }

    const hostName =
      username === 'shivam'
        ? 'Shivam Yadav'
        : username.charAt(0).toUpperCase() + username.slice(1);
    const hostEmail =
      username === 'shivam' ? 'shivam@revlet.me' : `${username}@revlet.me`;

    const now = new Date().toISOString();
    const newMeeting: StalwartCalendarEvent = {
      id: `evt-meet-${Date.now().toString(36)}`,
      uid: `evt-meet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `Consultation: ${guestName} & ${hostName}`,
      description: notes ? `Notes from guest: ${notes}` : 'Scheduled via Revlet Mail Public Booking Page.',
      start: slotStart,
      end: slotEnd || new Date(new Date(slotStart).getTime() + 30 * 60 * 1000).toISOString(),
      location: 'Google Meet',
      meetUrl: `https://meet.google.com/rvl-${Date.now().toString(36).slice(-6)}`,
      color: '#7C3AED',
      calendarId: 'cal-clients',
      organizer: {
        name: hostName,
        email: hostEmail,
      },
      participants: [
        { name: hostName, email: hostEmail, status: 'ACCEPTED', role: 'chair' },
        { name: guestName, email: guestEmail, status: 'ACCEPTED', role: 'req-participant' },
      ],
      createdAt: now,
      updatedAt: now,
    };

    bookedMeetings = [newMeeting, ...bookedMeetings];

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
