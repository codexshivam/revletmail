"use client";

import React, { useState, useMemo } from 'react';
import { CalendarInviteData } from '@/types/schema';
import { useRevletMail } from '@/context/revlet-mail-context';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import {
  Calendar as CalendarIcon,
  Clock,
  MapPin,
  User,
  Check,
  HelpCircle,
  X,
  AlertTriangle,
} from 'lucide-react';

interface CalendarInviteCardProps {
  invite: CalendarInviteData;
}

export function CalendarInviteCard({ invite }: CalendarInviteCardProps) {
  const { currentUser, activeMailbox, calendarEvents, rsvpCalendarEvent } = useRevletMail();
  const [rsvpStatus, setRsvpStatus] = useState<'ACCEPTED' | 'DECLINED' | 'TENTATIVE' | 'NEEDS_ACTION'>(
    invite.status || 'NEEDS_ACTION'
  );
  const { toast } = useToast();

  const startDate = new Date(invite.start);
  const endDate = new Date(invite.end);

  const formatEventDate = (d: Date) => {
    return d.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const formatEventTime = (d: Date) => {
    return d.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  // Availability Conflict Check against user's Stalwart calendar
  const conflictingEvent = useMemo(() => {
    const sTime = startDate.getTime();
    const eTime = endDate.getTime();
    return calendarEvents.find((e) => {
      const eStart = new Date(e.start).getTime();
      const eEnd = new Date(e.end).getTime();
      return sTime < eEnd && eTime > eStart;
    });
  }, [calendarEvents, startDate, endDate]);

  const handleRsvp = (status: 'ACCEPTED' | 'DECLINED' | 'TENTATIVE') => {
    setRsvpStatus(status);
    const userEmail = currentUser?.email || activeMailbox.primary_email;
    rsvpCalendarEvent(invite.uid, userEmail, status);

    const label = status === 'ACCEPTED' ? 'Accepted' : status === 'DECLINED' ? 'Declined' : 'Tentatively Accepted';
    toast({
      title: `RSVP: ${label}`,
      description: `Your response has been written directly to Stalwart JMAP Calendar for "${invite.summary}".`,
    });
  };

  return (
    <div className="rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50/70 via-white to-indigo-50/40 p-4 shadow-sm my-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex items-start space-x-3">
          <div className="p-2.5 bg-blue-600 text-white rounded-xl shadow-sm shrink-0">
            <CalendarIcon className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center space-x-2">
              <h4 className="text-sm font-semibold text-zinc-900">{invite.summary}</h4>
              {rsvpStatus === 'ACCEPTED' && (
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100 text-[10px]">
                  Accepted
                </Badge>
              )}
              {rsvpStatus === 'DECLINED' && (
                <Badge className="bg-red-100 text-red-800 border-red-200 hover:bg-red-100 text-[10px]">
                  Declined
                </Badge>
              )}
              {rsvpStatus === 'TENTATIVE' && (
                <Badge className="bg-amber-100 text-amber-800 border-amber-200 hover:bg-amber-100 text-[10px]">
                  Maybe
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600 pt-0.5">
              <span className="flex items-center space-x-1">
                <Clock className="w-3.5 h-3.5 text-zinc-400" />
                <span>
                  {formatEventDate(startDate)} &middot; {formatEventTime(startDate)} &ndash; {formatEventTime(endDate)}
                </span>
              </span>

              {invite.location && (
                <span className="flex items-center space-x-1">
                  <MapPin className="w-3.5 h-3.5 text-zinc-400" />
                  <span>{invite.location}</span>
                </span>
              )}

              {invite.organizer && (
                <span className="flex items-center space-x-1">
                  <User className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Organizer: {invite.organizer}</span>
                </span>
              )}
            </div>

            {/* Availability Conflict Alert */}
            {conflictingEvent && (
              <div className="flex items-center space-x-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md mt-2">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>
                  <strong>Schedule Conflict:</strong> You have &ldquo;{conflictingEvent.title}&rdquo; scheduled during this time.
                </span>
              </div>
            )}
          </div>
        </div>

        {/* RSVP Action Buttons */}
        <div className="flex items-center space-x-1.5 self-end sm:self-auto pt-2 sm:pt-0">
          <Button
            size="sm"
            variant={rsvpStatus === 'ACCEPTED' ? 'default' : 'outline'}
            onClick={() => handleRsvp('ACCEPTED')}
            className={`h-8 text-xs font-medium ${
              rsvpStatus === 'ACCEPTED' ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'hover:bg-emerald-50 text-emerald-700 border-zinc-200'
            }`}
          >
            <Check className="w-3.5 h-3.5 mr-1" />
            Yes
          </Button>

          <Button
            size="sm"
            variant={rsvpStatus === 'TENTATIVE' ? 'default' : 'outline'}
            onClick={() => handleRsvp('TENTATIVE')}
            className={`h-8 text-xs font-medium ${
              rsvpStatus === 'TENTATIVE' ? 'bg-amber-600 hover:bg-amber-700 text-white' : 'hover:bg-amber-50 text-amber-700 border-zinc-200'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5 mr-1" />
            Maybe
          </Button>

          <Button
            size="sm"
            variant={rsvpStatus === 'DECLINED' ? 'default' : 'outline'}
            onClick={() => handleRsvp('DECLINED')}
            className={`h-8 text-xs font-medium ${
              rsvpStatus === 'DECLINED' ? 'bg-red-600 hover:bg-red-700 text-white' : 'hover:bg-red-50 text-red-700 border-zinc-200'
            }`}
          >
            <X className="w-3.5 h-3.5 mr-1" />
            No
          </Button>
        </div>
      </div>
    </div>
  );
}
