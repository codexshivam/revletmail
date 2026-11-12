"use client";

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import {
  Calendar as CalendarIcon,
  Clock,
  Video,
  CheckCircle2,
  User,
  Mail,
  ArrowLeft,
  CalendarCheck,
  ShieldCheck,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface TimeSlot {
  start: string;
  end: string;
  timeLabel: string;
  available: boolean;
}

export default function PublicBookingPage() {
  const params = useParams();
  const username = String(params?.username || 'shivam');
  const { toast } = useToast();

  const [selectedDate, setSelectedDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);

  // Guest Form
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestNotes, setGuestNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedMeeting, setConfirmedMeeting] = useState<any | null>(null);

  // Fetch available slots for selected date
  useEffect(() => {
    let isCancelled = false;
    setIsLoadingSlots(true);
    fetch(`/api/meet/${username}?date=${selectedDate}`)
      .then((res) => res.json())
      .then((data) => {
        if (!isCancelled && data.ok) {
          setSlots(data.slots || []);
          setSelectedSlot(null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!isCancelled) setIsLoadingSlots(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [username, selectedDate]);

  const handleBookMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot || !guestName.trim() || !guestEmail.trim()) {
      toast({
        title: 'Validation Error',
        description: 'Please select a time slot and complete all required fields.',
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/meet/${username}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slotStart: selectedSlot.start,
          slotEnd: selectedSlot.end,
          guestName: guestName.trim(),
          guestEmail: guestEmail.trim(),
          notes: guestNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        toast({
          title: 'Booking Error',
          description: data.error || 'Failed to schedule meeting.',
          variant: 'destructive',
        });
        return;
      }

      setConfirmedMeeting(data.event);
      toast({
        title: 'Meeting Confirmed!',
        description: 'Invitation synchronized with host calendar.',
      });
    } catch {
      toast({
        title: 'Network Error',
        description: 'Could not connect to calendar server.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const hostDisplayName =
    username === 'shivam'
      ? 'Shivam Yadav'
      : username.charAt(0).toUpperCase() + username.slice(1);

  if (confirmedMeeting) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 font-sans text-slate-900">
        <div className="max-w-md w-full bg-white rounded-2xl border border-zinc-200 shadow-xl p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-sm">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <h1 className="text-xl font-bold text-zinc-900">You are scheduled!</h1>
          <p className="text-xs text-zinc-500">
            A calendar invitation has been generated on Stalwart and sent to{' '}
            <strong className="text-zinc-800">{guestEmail}</strong>.
          </p>

          <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 text-left space-y-2.5 text-xs">
            <div className="flex items-center space-x-2 text-zinc-700">
              <CalendarCheck className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="font-semibold text-zinc-900">{confirmedMeeting.title}</span>
            </div>
            <div className="flex items-center space-x-2 text-zinc-600">
              <Clock className="w-4 h-4 text-zinc-400 shrink-0" />
              <span>
                {new Date(confirmedMeeting.start).toLocaleString([], {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
            <div className="flex items-center space-x-2 text-zinc-600">
              <Video className="w-4 h-4 text-zinc-400 shrink-0" />
              <span>{confirmedMeeting.location} ({confirmedMeeting.meetUrl})</span>
            </div>
          </div>

          <Button
            onClick={() => {
              setConfirmedMeeting(null);
              setSelectedSlot(null);
            }}
            variant="outline"
            className="w-full h-9 text-xs"
          >
            Schedule another meeting
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6 font-sans text-slate-900">
      <div className="max-w-4xl w-full bg-white rounded-2xl border border-zinc-200 shadow-xl overflow-hidden flex flex-col md:flex-row">
        {/* Left Host Profile Column */}
        <div className="w-full md:w-80 border-b md:border-b-0 md:border-r border-zinc-200 p-6 md:p-8 bg-zinc-50/60 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold text-lg shadow-sm">
                {hostDisplayName.charAt(0).toUpperCase()}
              </div>
              <div>
                <h3 className="font-bold text-zinc-900 text-sm flex items-center space-x-1.5">
                  <span>{hostDisplayName}</span>
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                </h3>
                <p className="text-[11px] text-zinc-500 font-mono">@{username}</p>
              </div>
            </div>

            <div>
              <h1 className="text-lg font-bold text-zinc-900">
                Product Consultation &amp; Architecture Review
              </h1>
              <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
                Connect directly for a 30-minute discussion regarding Revlet Mail deployment, Stalwart JMAP migration, and high-throughput AWS SES relay.
              </p>
            </div>

            <div className="space-y-2 pt-2 text-xs text-zinc-600">
              <div className="flex items-center space-x-2">
                <Clock className="w-4 h-4 text-zinc-400" />
                <span className="font-medium">30 mins duration</span>
              </div>
              <div className="flex items-center space-x-2">
                <Video className="w-4 h-4 text-zinc-400" />
                <span className="font-medium">Google Meet / Video conference</span>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-zinc-200 text-[11px] text-zinc-400">
            Powered by Revlet Mail &amp; Stalwart Calendar Engine
          </div>
        </div>

        {/* Right Calendar & Slot Selector Column */}
        <div className="flex-1 p-6 md:p-8 flex flex-col space-y-6">
          {!selectedSlot ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">Select Date &amp; Available Time</h3>
                <p className="text-xs text-zinc-500">Times are checked in real time against live calendar availability.</p>
              </div>

              {/* Date Input */}
              <div className="max-w-xs">
                <Label className="text-xs text-zinc-600">Choose Date</Label>
                <Input
                  type="date"
                  value={selectedDate}
                  min={new Date().toISOString().split('T')[0]}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="h-9 text-xs mt-1"
                />
              </div>

              {/* Available Slots Grid */}
              <div className="space-y-2 pt-2">
                <span className="text-xs font-semibold text-zinc-700 block">
                  Available Slots for {new Date(selectedDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                </span>

                {isLoadingSlots ? (
                  <div className="py-8 text-center text-xs text-zinc-400">
                    Checking calendar free/busy slots...
                  </div>
                ) : slots.length === 0 ? (
                  <div className="py-8 text-center text-xs text-zinc-400">
                    No time slots configured for this date.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {slots.map((slot, idx) => (
                      <button
                        key={idx}
                        disabled={!slot.available}
                        onClick={() => setSelectedSlot(slot)}
                        className={cn(
                          'p-2.5 rounded-xl border text-xs font-semibold transition-all text-center',
                          slot.available
                            ? 'bg-white hover:bg-blue-50/70 border-blue-200 text-blue-700 hover:border-blue-500 shadow-2xs'
                            : 'bg-zinc-100/60 border-zinc-200 text-zinc-400 cursor-not-allowed line-through'
                        )}
                      >
                        {slot.timeLabel}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Booking Form when a slot is chosen */
            <form onSubmit={handleBookMeeting} className="space-y-4">
              <button
                type="button"
                onClick={() => setSelectedSlot(null)}
                className="inline-flex items-center space-x-1 text-xs text-zinc-500 hover:text-zinc-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Choose a different time</span>
              </button>

              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-center space-x-2">
                <Clock className="w-4 h-4 text-blue-600 shrink-0" />
                <span>
                  Selected time:{' '}
                  <strong>
                    {new Date(selectedSlot.start).toLocaleString([], {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </strong>
                </span>
              </div>

              <div>
                <Label className="text-xs">Your Name *</Label>
                <Input
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="e.g. Alex Morgan"
                  className="h-9 text-xs mt-1"
                  required
                />
              </div>

              <div>
                <Label className="text-xs">Your Email Address *</Label>
                <Input
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder="alex@company.com"
                  className="h-9 text-xs mt-1"
                  required
                />
              </div>

              <div>
                <Label className="text-xs">Topic / Questions to Discuss</Label>
                <Textarea
                  value={guestNotes}
                  onChange={(e) => setGuestNotes(e.target.value)}
                  placeholder="Share a brief agenda or what you'd like to cover..."
                  className="h-20 text-xs mt-1 resize-none"
                />
              </div>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-10 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs"
              >
                {isSubmitting ? 'Scheduling with Stalwart...' : 'Confirm Meeting Reservation'}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
