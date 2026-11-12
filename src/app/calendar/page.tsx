"use client";

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRevletMail } from '@/context/revlet-mail-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { StalwartCalendarEvent } from '@/types/schema';
import { ExternalSyncModal } from '@/components/webmail/external-sync-modal';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock,
  MapPin,
  Video,
  User,
  Users,
  Mail,
  Copy,
  Check,
  Smartphone,
  ExternalLink,
  Trash2,
  Edit2,
  AlertTriangle,
  Link2,
} from 'lucide-react';
import { cn } from '@/lib/utils';

function CalendarContent() {
  const {
    currentUser,
    activeMailbox,
    calendars,
    toggleCalendarVisibility,
    calendarEvents,
    createCalendarEvent,
    updateCalendarEvent,
    deleteCalendarEvent,
    contacts,
  } = useRevletMail();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day'>('month');
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<StalwartCalendarEvent | null>(null);
  const [isCopiedBooking, setIsCopiedBooking] = useState(false);

  // Event Form State
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [eventStartTime, setEventStartTime] = useState('10:00');
  const [eventEndTime, setEventEndTime] = useState('11:00');
  const [eventLocation, setEventLocation] = useState('');
  const [eventMeetUrl, setEventMeetUrl] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventCalendarId, setEventCalendarId] = useState('cal-primary');
  const [eventAttendees, setEventAttendees] = useState<string>('');

  // Handle prefill from search query (e.g. from email thread "Convert to Calendar Event")
  React.useEffect(() => {
    const prefillEmail = searchParams.get('prefillEmail');
    const prefillSubject = searchParams.get('prefillSubject');
    if (prefillEmail || prefillSubject) {
      setEventTitle(prefillSubject ? `Meeting: ${prefillSubject}` : '');
      setEventAttendees(prefillEmail || '');
      setIsEventModalOpen(true);
    }
  }, [searchParams]);

  const activeCalendarsSet = useMemo(() => {
    return new Set(calendars.filter((c) => c.isVisible !== false).map((c) => c.id));
  }, [calendars]);

  const visibleEvents = useMemo(() => {
    return calendarEvents.filter((e) => activeCalendarsSet.has(e.calendarId));
  }, [calendarEvents, activeCalendarsSet]);

  // Month navigation helpers
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const handlePrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };
  const handleNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };
  const handleToday = () => {
    setCurrentDate(new Date());
  };

  const monthName = currentDate.toLocaleString('default', { month: 'long', year: 'numeric' });

  // Compute month days grid
  const monthDays = useMemo(() => {
    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const days: Array<{ date: Date; isCurrentMonth: boolean; dateStr: string }> = [];

    // Prev month padding
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, daysInPrevMonth - i);
      days.push({
        date: d,
        isCurrentMonth: false,
        dateStr: d.toISOString().split('T')[0],
      });
    }

    // Current month days
    for (let i = 1; i <= daysInMonth; i++) {
      const d = new Date(year, month, i);
      days.push({
        date: d,
        isCurrentMonth: true,
        dateStr: d.toISOString().split('T')[0],
      });
    }

    // Next month padding to fill 35 or 42 cells
    const remaining = 35 - days.length > 0 ? 35 - days.length : 42 - days.length;
    for (let i = 1; i <= remaining; i++) {
      const d = new Date(year, month + 1, i);
      days.push({
        date: d,
        isCurrentMonth: false,
        dateStr: d.toISOString().split('T')[0],
      });
    }

    return days;
  }, [year, month]);

  const handleOpenNewEvent = (presetDateStr?: string) => {
    setSelectedEvent(null);
    setEventTitle('');
    setEventDate(presetDateStr || new Date().toISOString().split('T')[0]);
    setEventStartTime('10:00');
    setEventEndTime('11:00');
    setEventLocation('');
    setEventMeetUrl(`https://meet.google.com/rvl-${Date.now().toString(36).slice(-6)}`);
    setEventDescription('');
    setEventCalendarId('cal-primary');
    setEventAttendees('');
    setIsEventModalOpen(true);
  };

  const handleOpenEditEvent = (evt: StalwartCalendarEvent) => {
    setSelectedEvent(evt);
    setEventTitle(evt.title);
    const startDate = new Date(evt.start);
    const endDate = new Date(evt.end);
    setEventDate(startDate.toISOString().split('T')[0]);
    setEventStartTime(startDate.toTimeString().slice(0, 5));
    setEventEndTime(endDate.toTimeString().slice(0, 5));
    setEventLocation(evt.location || '');
    setEventMeetUrl(evt.meetUrl || '');
    setEventDescription(evt.description || '');
    setEventCalendarId(evt.calendarId);
    setEventAttendees(evt.participants.map((p) => p.email).join(', '));
    setIsEventModalOpen(true);
  };

  // Conflict Detection
  const hasConflict = useMemo(() => {
    const startIso = new Date(`${eventDate}T${eventStartTime}:00Z`).getTime();
    const endIso = new Date(`${eventDate}T${eventEndTime}:00Z`).getTime();

    return visibleEvents.some((e) => {
      if (selectedEvent && e.id === selectedEvent.id) return false;
      const eStart = new Date(e.start).getTime();
      const eEnd = new Date(e.end).getTime();
      return startIso < eEnd && endIso > eStart;
    });
  }, [eventDate, eventStartTime, eventEndTime, visibleEvents, selectedEvent]);

  const handleSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim()) {
      toast({ title: 'Event title required', variant: 'destructive' });
      return;
    }

    const startIso = new Date(`${eventDate}T${eventStartTime}:00Z`).toISOString();
    const endIso = new Date(`${eventDate}T${eventEndTime}:00Z`).toISOString();

    const attendeeEmails = eventAttendees
      .split(/[,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes('@'));

    const participants = [
      {
        name: currentUser?.displayName || activeMailbox.display_name,
        email: currentUser?.email || activeMailbox.primary_email,
        status: 'ACCEPTED' as const,
        role: 'chair' as const,
      },
      ...attendeeEmails.map((email) => {
        const foundContact = contacts.find((c) =>
          c.emails.some((ce) => ce.value.toLowerCase() === email)
        );
        return {
          name: foundContact?.name.full || email.split('@')[0],
          email,
          status: 'NEEDS_ACTION' as const,
          role: 'req-participant' as const,
        };
      }),
    ];

    const chosenCal = calendars.find((c) => c.id === eventCalendarId);

    if (selectedEvent) {
      updateCalendarEvent(selectedEvent.id, {
        title: eventTitle.trim(),
        start: startIso,
        end: endIso,
        location: eventLocation.trim(),
        meetUrl: eventMeetUrl.trim(),
        description: eventDescription.trim(),
        calendarId: eventCalendarId,
        color: chosenCal?.color || '#2563EB',
        participants,
      });
      toast({ title: 'Event updated in Stalwart Calendar' });
    } else {
      createCalendarEvent({
        title: eventTitle.trim(),
        start: startIso,
        end: endIso,
        location: eventLocation.trim(),
        meetUrl: eventMeetUrl.trim(),
        description: eventDescription.trim(),
        calendarId: eventCalendarId,
        color: chosenCal?.color || '#2563EB',
        organizer: {
          name: currentUser?.displayName || activeMailbox.display_name,
          email: currentUser?.email || activeMailbox.primary_email,
        },
        participants,
      });
      toast({ title: 'Event created and scheduled in Stalwart Calendar' });
    }

    setIsEventModalOpen(false);
  };

  const handleDeleteEvent = () => {
    if (!selectedEvent) return;
    deleteCalendarEvent(selectedEvent.id);
    setIsEventModalOpen(false);
    toast({ title: 'Event removed from calendar' });
  };

  const bookingUsername =
    currentUser?.email.split('@')[0] || activeMailbox.primary_email.split('@')[0] || 'shivam';
  const bookingPageUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/meet/${bookingUsername}`
    : `https://mail.revlet.me/meet/${bookingUsername}`;

  const handleCopyBookingLink = () => {
    navigator.clipboard.writeText(bookingPageUrl);
    setIsCopiedBooking(true);
    toast({
      title: 'Shareable booking link copied',
      description: bookingPageUrl,
    });
    setTimeout(() => setIsCopiedBooking(false), 2000);
  };

  return (
    <div className="flex h-screen bg-[#F8FAFC] text-slate-900 overflow-hidden font-sans">
      {/* 1. Global Left Navigation Rail */}
      <aside className="w-16 border-r border-zinc-200 bg-white flex flex-col items-center py-4 space-y-6 shrink-0 z-20 select-none shadow-xs">
        <Link
          href="/mail"
          className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-lg shadow-sm hover:scale-105 transition"
          title="Revlet Workspace"
        >
          R
        </Link>

        <nav className="flex flex-col space-y-3">
          <Link
            href="/mail"
            className="p-2.5 rounded-xl text-zinc-500 hover:text-blue-600 hover:bg-blue-50 transition"
            title="Mail"
          >
            <Mail className="w-5 h-5" />
          </Link>
          <Link
            href="/calendar"
            className="p-2.5 rounded-xl bg-blue-50 text-blue-600 shadow-xs transition"
            title="Calendar"
          >
            <CalendarIcon className="w-5 h-5" />
          </Link>
          <Link
            href="/contacts"
            className="p-2.5 rounded-xl text-zinc-500 hover:text-blue-600 hover:bg-blue-50 transition"
            title="Contacts"
          >
            <Users className="w-5 h-5" />
          </Link>
        </nav>

        <div className="mt-auto">
          <button
            onClick={() => setIsSyncModalOpen(true)}
            title="CalDAV Mobile &amp; Desktop Sync"
            className="p-2.5 rounded-xl text-zinc-500 hover:text-purple-600 hover:bg-purple-50 transition"
          >
            <Smartphone className="w-5 h-5" />
          </button>
        </div>
      </aside>

      {/* 2. Calendar Left Control Sidebar */}
      <div className="w-64 border-r border-zinc-200 bg-slate-50 flex flex-col h-full shrink-0">
        <div className="p-4 border-b border-zinc-200 flex items-center justify-between">
          <Button
            size="sm"
            onClick={() => handleOpenNewEvent()}
            className="w-full h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white gap-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Create Event</span>
          </Button>
        </div>

        <div className="p-3 space-y-4 overflow-y-auto flex-1 text-xs">
          {/* Shareable Booking Link Card (Built-In Calendly) */}
          <div className="p-3 rounded-xl border border-purple-200 bg-gradient-to-br from-purple-50 via-white to-indigo-50/50 space-y-2 shadow-xs">
            <div className="flex items-center space-x-1.5 text-purple-900 font-semibold text-xs">
              <Link2 className="w-3.5 h-3.5 text-purple-600" />
              <span>Shareable Booking Link</span>
            </div>
            <p className="text-[11px] text-zinc-500 leading-snug">
              Allow clients to book verified slots directly on your Stalwart calendar without Calendly.
            </p>
            <div className="flex items-center space-x-1.5 pt-1">
              <Button
                size="sm"
                variant="outline"
                onClick={handleCopyBookingLink}
                className="h-7 text-xs bg-white hover:bg-purple-50 border-purple-200 text-purple-900 flex-1 gap-1"
              >
                {isCopiedBooking ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{isCopiedBooking ? 'Copied' : 'Copy link'}</span>
              </Button>
              <Link href={`/meet/${bookingUsername}`} target="_blank">
                <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-zinc-500 hover:text-zinc-900" title="Preview public booking page">
                  <ExternalLink className="w-3.5 h-3.5" />
                </Button>
              </Link>
            </div>
          </div>

          {/* Calendars Checklist */}
          <div className="space-y-2">
            <div className="px-1 text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
              My Calendars
            </div>
            <div className="space-y-1">
              {calendars.map((cal) => {
                const isVisible = cal.isVisible !== false;
                return (
                  <button
                    key={cal.id}
                    onClick={() => toggleCalendarVisibility(cal.id)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-zinc-100 text-left transition-colors"
                  >
                    <div className="flex items-center space-x-2 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cal.color }}
                      />
                      <span className={cn('truncate', isVisible ? 'font-medium text-zinc-900' : 'text-zinc-400 line-through')}>
                        {cal.name}
                      </span>
                    </div>
                    {isVisible && <Check className="w-3.5 h-3.5 text-zinc-400" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stalwart CalDAV Sync Info */}
          <div className="pt-2 border-t border-zinc-200 space-y-1.5">
            <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block px-1">
              CalDAV Integration
            </span>
            <div className="px-2.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] flex items-center space-x-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Native Apple / Android CalDAV ready</span>
            </div>
            <button
              onClick={() => setIsSyncModalOpen(true)}
              className="text-left px-1 text-xs text-blue-600 hover:text-blue-800 font-medium"
            >
              View CalDAV URLs &amp; setup guide
            </button>
          </div>
        </div>
      </div>

      {/* 3. Main Calendar View Area */}
      <div className="flex-1 flex flex-col h-full overflow-hidden bg-white">
        {/* Top Header Bar */}
        <header className="h-14 border-b border-zinc-200 px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <Button
              variant="outline"
              size="sm"
              onClick={handleToday}
              className="h-8 text-xs font-semibold"
            >
              Today
            </Button>
            <div className="flex items-center space-x-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={handlePrevMonth}
                className="h-8 w-8 p-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleNextMonth}
                className="h-8 w-8 p-0"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
            <h2 className="text-base font-bold text-zinc-900">{monthName}</h2>
          </div>

          <div className="flex items-center space-x-2">
            <div className="inline-flex rounded-lg border border-zinc-200 p-0.5 bg-zinc-50 text-xs">
              {(['month', 'week', 'day'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setViewMode(mode)}
                  className={cn(
                    'px-3 py-1 rounded-md capitalize font-medium transition-colors',
                    viewMode === mode
                      ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  )}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* Calendar Grid View (Month Mode) */}
        <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
          {/* Day of week headers */}
          <div className="grid grid-cols-7 border-b border-zinc-200 bg-slate-50 text-center py-2 text-xs font-semibold text-zinc-600 shrink-0">
            <span>Sun</span>
            <span>Mon</span>
            <span>Tue</span>
            <span>Wed</span>
            <span>Thu</span>
            <span>Fri</span>
            <span>Sat</span>
          </div>

          {/* Month Grid Cells */}
          <div className="flex-1 grid grid-cols-7 grid-rows-5 divide-x divide-y divide-zinc-200 bg-zinc-100/40 min-h-[580px]">
            {monthDays.map((cell, idx) => {
              const dayEvents = visibleEvents.filter(
                (e) => e.start.split('T')[0] === cell.dateStr
              );
              const isToday =
                new Date().toISOString().split('T')[0] === cell.dateStr;

              return (
                <div
                  key={idx}
                  onClick={() => handleOpenNewEvent(cell.dateStr)}
                  className={cn(
                    'p-1.5 flex flex-col min-h-[96px] bg-white hover:bg-zinc-50/70 transition-colors cursor-pointer group',
                    !cell.isCurrentMonth && 'bg-zinc-50/50 text-zinc-400'
                  )}
                >
                  <div className="flex justify-between items-center mb-1">
                    <span
                      className={cn(
                        'text-xs font-semibold w-6 h-6 rounded-full flex items-center justify-center',
                        isToday
                          ? 'bg-blue-600 text-white'
                          : cell.isCurrentMonth
                          ? 'text-zinc-900'
                          : 'text-zinc-400'
                      )}
                    >
                      {cell.date.getDate()}
                    </span>
                  </div>

                  {/* Day Events Pills */}
                  <div className="space-y-1 overflow-y-auto max-h-[88px] pr-0.5">
                    {dayEvents.map((evt) => (
                      <div
                        key={evt.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenEditEvent(evt);
                        }}
                        className="px-2 py-1 rounded text-[11px] font-medium text-white truncate shadow-2xs hover:opacity-90 flex items-center space-x-1"
                        style={{ backgroundColor: evt.color || '#2563EB' }}
                        title={`${evt.title} (${new Date(evt.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`}
                      >
                        <span className="truncate">{evt.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Event Details / Create / Edit Modal */}
      <Dialog open={isEventModalOpen} onOpenChange={setIsEventModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">
              {selectedEvent ? 'Edit Calendar Event' : 'Create Calendar Event'}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Synchronizes in real time with Stalwart JSCalendar and CalDAV stores.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveEvent} className="space-y-3.5 py-2 text-xs">
            {hasConflict && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center space-x-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>Scheduling Conflict:</strong> You already have another event scheduled during this time slot.
                </span>
              </div>
            )}

            <div>
              <Label className="text-xs">Event Title *</Label>
              <Input
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="e.g. Platform Architecture Review"
                className="h-8 text-xs mt-1"
                required
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label className="text-xs">Date</Label>
                <Input
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="h-8 text-xs mt-1"
                  required
                />
              </div>
              <div>
                <Label className="text-xs">Start Time</Label>
                <Input
                  type="time"
                  value={eventStartTime}
                  onChange={(e) => setEventStartTime(e.target.value)}
                  className="h-8 text-xs mt-1"
                  required
                />
              </div>
              <div>
                <Label className="text-xs">End Time</Label>
                <Input
                  type="time"
                  value={eventEndTime}
                  onChange={(e) => setEventEndTime(e.target.value)}
                  className="h-8 text-xs mt-1"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Calendar</Label>
                <Select
                  value={eventCalendarId}
                  onValueChange={(v) => setEventCalendarId(v)}
                >
                  <SelectTrigger className="h-8 text-xs mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {calendars.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs">Location / Meet Link</Label>
                <Input
                  value={eventMeetUrl}
                  onChange={(e) => setEventMeetUrl(e.target.value)}
                  placeholder="https://meet.google.com/..."
                  className="h-8 text-xs mt-1 font-mono text-[11px]"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs">Participants / Guests (comma-separated emails)</Label>
              <Input
                value={eventAttendees}
                onChange={(e) => setEventAttendees(e.target.value)}
                placeholder="m.chen@vanguard.io, priya@apex.edu.np"
                className="h-8 text-xs mt-1"
              />
            </div>

            <div>
              <Label className="text-xs">Agenda &amp; Notes</Label>
              <Textarea
                value={eventDescription}
                onChange={(e) => setEventDescription(e.target.value)}
                placeholder="Key meeting objectives and attachments..."
                className="h-20 text-xs mt-1 resize-none"
              />
            </div>

            <DialogFooter className="pt-2 flex justify-between items-center w-full">
              {selectedEvent ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={handleDeleteEvent}
                  className="h-8 text-xs text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="w-3.5 h-3.5 mr-1" />
                  Delete
                </Button>
              ) : <div />}

              <div className="flex items-center space-x-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setIsEventModalOpen(false)}
                  className="h-8 text-xs"
                >
                  Cancel
                </Button>
                <Button type="submit" className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white">
                  {selectedEvent ? 'Update Event' : 'Create Event'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* External CalDAV Sync Modal */}
      <ExternalSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        userEmail={currentUser?.email || activeMailbox.primary_email}
      />
    </div>
  );
}

export default function CalendarPage() {
  return (
    <React.Suspense
      fallback={
        <div className="h-screen w-full flex items-center justify-center bg-white">
          <div className="w-6 h-6 border-2 border-slate-300 border-t-blue-600 rounded-full animate-spin" />
        </div>
      }
    >
      <CalendarContent />
    </React.Suspense>
  );
}
