"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useRevletMail } from '@/context/revlet-mail-context';
import { JmapEmail } from '@/types/schema';
import {
  Calendar as CalendarIcon,
  User,
  Paperclip,
  ChevronRight,
  Clock,
  Plus,
  Mail,
  FileText,
  Download,
  StickyNote,
  Building2,
  Phone,
  Video,
  ExternalLink,
  UserPlus,
} from 'lucide-react';

interface ProductivitySidebarProps {
  selectedEmail: JmapEmail | null;
  allEmails: JmapEmail[];
}

export function ProductivitySidebar({ selectedEmail, allEmails }: ProductivitySidebarProps) {
  const { contacts, calendarEvents, addContact } = useRevletMail();
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'calendar' | 'contacts' | 'files'>('calendar');
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(new Date());
  const [notes, setNotes] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('revletmail_productivity_notes') || '';
    }
    return '';
  });

  const handleNotesChange = (val: string) => {
    setNotes(val);
    try {
      localStorage.setItem('revletmail_productivity_notes', val);
    } catch {
      // ignore
    }
  };

  const senderEmail = selectedEmail?.from.email.toLowerCase();

  const matchedContact = React.useMemo(() => {
    if (!senderEmail) return null;
    return contacts.find((c) =>
      c.emails.some((ce) => ce.value.toLowerCase() === senderEmail)
    );
  }, [contacts, senderEmail]);

  const pastEmailsWithSender = React.useMemo(() => {
    if (!senderEmail) return [];
    return allEmails.filter(
      (e) =>
        e.from.email.toLowerCase() === senderEmail ||
        e.to.some((t) => t.email.toLowerCase() === senderEmail)
    );
  }, [allEmails, senderEmail]);

  const meetingsWithSender = React.useMemo(() => {
    if (!senderEmail) return [];
    return calendarEvents.filter((e) =>
      e.participants.some((p) => p.email.toLowerCase() === senderEmail)
    );
  }, [calendarEvents, senderEmail]);

  const dateEvents = React.useMemo(() => {
    const dStr = (selectedDate || new Date()).toISOString().split('T')[0];
    return calendarEvents.filter((e) => e.start.split('T')[0] === dStr);
  }, [calendarEvents, selectedDate]);

  const recentAttachments = React.useMemo(() => {
    const list: Array<{ name: string; size: string; emailSubject: string }> = [];
    allEmails.forEach((email) => {
      if (email.attachments && email.attachments.length > 0) {
        email.attachments.forEach((att) => {
          list.push({
            name: att.name,
            size: `${Math.round(att.size / 1024)} KB`,
            emailSubject: email.subject,
          });
        });
      }
    });
    return list.slice(0, 8);
  }, [allEmails]);

  // Collapsed View: Compact right rail icon buttons
  if (!isOpen) {
    return (
      <aside className="w-12 border-l border-zinc-200 bg-white flex flex-col items-center py-4 space-y-4 shrink-0 hidden lg:flex select-none">
        <button
          onClick={() => {
            setActiveTab('calendar');
            setIsOpen(true);
          }}
          title="Open Calendar Agenda"
          className="p-2 text-zinc-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition"
        >
          <CalendarIcon className="w-5 h-5" />
        </button>

        <button
          onClick={() => {
            setActiveTab('contacts');
            setIsOpen(true);
          }}
          title="Sender Profile & History"
          className="p-2 text-zinc-500 hover:text-purple-600 hover:bg-purple-50 rounded-xl transition"
        >
          <User className="w-5 h-5" />
        </button>

        <button
          onClick={() => {
            setActiveTab('files');
            setIsOpen(true);
          }}
          title="Shared Files & Notes"
          className="p-2 text-zinc-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-xl transition"
        >
          <Paperclip className="w-5 h-5" />
        </button>
      </aside>
    );
  }

  // Expanded View
  return (
    <aside className="w-80 border-l border-zinc-200 bg-white flex flex-col h-full shrink-0 shadow-sm z-10">
      {/* Top Header */}
      <div className="flex items-center justify-between px-3.5 py-3 border-b border-zinc-200">
        <Tabs
          value={activeTab}
          onValueChange={(v: any) => setActiveTab(v)}
          className="w-full"
        >
          <div className="flex items-center justify-between w-full">
            <TabsList className="h-8 bg-zinc-100 p-0.5">
              <TabsTrigger value="calendar" className="text-xs px-2.5 h-7">
                <CalendarIcon className="w-3.5 h-3.5 mr-1" />
                Calendar
              </TabsTrigger>
              <TabsTrigger value="contacts" className="text-xs px-2.5 h-7">
                <User className="w-3.5 h-3.5 mr-1" />
                Sender
              </TabsTrigger>
              <TabsTrigger value="files" className="text-xs px-2.5 h-7">
                <Paperclip className="w-3.5 h-3.5 mr-1" />
                Files
              </TabsTrigger>
            </TabsList>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsOpen(false)}
              className="h-7 w-7 p-0 text-zinc-400 hover:text-zinc-700 ml-2"
              title="Collapse sidebar"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </Tabs>
      </div>

      {/* Body Tab Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {activeTab === 'calendar' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-zinc-200 p-2 bg-white flex justify-center">
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={setSelectedDate}
                className="rounded-md"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-zinc-900">Agenda &amp; Events</h4>
                <Link
                  href="/calendar"
                  className="text-[11px] text-blue-600 hover:text-blue-800 font-medium flex items-center space-x-0.5"
                >
                  <span>Open calendar</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </div>

              {dateEvents.length === 0 ? (
                <div className="p-4 rounded-lg bg-zinc-50 border border-zinc-200 text-center text-zinc-400 text-xs">
                  No scheduled events on this date.
                </div>
              ) : (
                <div className="space-y-2">
                  {dateEvents.map((evt) => (
                    <div
                      key={evt.id}
                      className="p-2.5 rounded-lg border border-blue-100 bg-blue-50/50 space-y-1"
                    >
                      <div className="flex items-center justify-between font-medium text-blue-900">
                        <span>{evt.title}</span>
                        <span className="text-[11px] text-blue-600 font-mono">
                          {new Date(evt.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        {evt.location || 'Online'} &middot; {evt.participants.length} attendee(s)
                      </p>
                      {evt.meetUrl && (
                        <a
                          href={evt.meetUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center space-x-1 text-[11px] text-blue-700 hover:underline pt-0.5"
                        >
                          <Video className="w-3 h-3" />
                          <span>Join Video Meeting</span>
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'contacts' && (
          <div className="space-y-4">
            {selectedEmail ? (
              <>
                <div className="rounded-lg border border-zinc-200 p-3 bg-zinc-50/50 space-y-2">
                  <div className="flex items-center space-x-2.5">
                    <div className="w-9 h-9 rounded-full bg-purple-600 text-white flex items-center justify-center font-semibold text-sm">
                      {selectedEmail.from.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-semibold text-zinc-900">{selectedEmail.from.name}</h4>
                      <p className="text-[11px] font-mono text-zinc-500 truncate">{selectedEmail.from.email}</p>
                    </div>
                  </div>

                  {matchedContact ? (
                    <div className="pt-2 border-t border-zinc-200/80 space-y-1 text-zinc-600 text-[11px]">
                      {matchedContact.company && (
                        <div className="flex items-center space-x-1.5">
                          <Building2 className="w-3.5 h-3.5 text-zinc-400" />
                          <span>{matchedContact.jobTitle ? `${matchedContact.jobTitle} · ` : ''}{matchedContact.company}</span>
                        </div>
                      )}
                      {matchedContact.phones?.[0] && (
                        <div className="flex items-center space-x-1.5">
                          <Phone className="w-3.5 h-3.5 text-zinc-400" />
                          <span>{matchedContact.phones[0].value}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-zinc-200/80">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          addContact({
                            name: { full: selectedEmail.from.name || selectedEmail.from.email },
                            emails: [{ type: 'work', value: selectedEmail.from.email, isPrimary: true }],
                            addressBook: 'personal',
                          });
                        }}
                        className="w-full h-7 text-xs gap-1 text-purple-700 border-purple-200 bg-white hover:bg-purple-50"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Add to Stalwart Contacts</span>
                      </Button>
                    </div>
                  )}
                </div>

                {/* Meetings with this sender */}
                {meetingsWithSender.length > 0 && (
                  <div className="space-y-1.5">
                    <h5 className="font-semibold text-zinc-900">
                      Meetings with {selectedEmail.from.name} ({meetingsWithSender.length})
                    </h5>
                    <div className="space-y-1">
                      {meetingsWithSender.map((m) => (
                        <div key={m.id} className="p-2 rounded border border-zinc-100 bg-zinc-50 space-y-0.5">
                          <p className="font-medium text-zinc-800">{m.title}</p>
                          <p className="text-[10px] text-zinc-500">{new Date(m.start).toLocaleDateString()}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Past Emails with this sender */}
                <div className="space-y-1.5">
                  <h5 className="font-semibold text-zinc-900">
                    Past Emails ({pastEmailsWithSender.length})
                  </h5>
                  <div className="space-y-1">
                    {pastEmailsWithSender.slice(0, 4).map((e) => (
                      <div
                        key={e.id}
                        className="p-2 rounded border border-zinc-100 hover:bg-zinc-50 space-y-0.5"
                      >
                        <p className="font-medium text-zinc-800 truncate">{e.subject}</p>
                        <p className="text-[10px] text-zinc-400">
                          {new Date(e.receivedAt).toLocaleDateString()}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <p className="text-zinc-500">Select an email to view sender details.</p>
            )}

            {/* Quick Scratchpad Notes */}
            <div className="space-y-1.5 pt-2 border-t border-zinc-100">
              <div className="flex items-center space-x-1 font-semibold text-zinc-800">
                <StickyNote className="w-3.5 h-3.5 text-amber-500" />
                <span>Private Notes</span>
              </div>
              <textarea
                value={notes}
                onChange={(e) => handleNotesChange(e.target.value)}
                placeholder="Jot down quick reminders, meeting notes or follow-up items..."
                className="w-full h-24 p-2 text-xs border border-zinc-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none"
              />
            </div>
          </div>
        )}

        {activeTab === 'files' && (
          <div className="space-y-3">
            <h4 className="font-semibold text-zinc-900">Recent Attachments</h4>
            {recentAttachments.length === 0 ? (
              <div className="py-8 text-center text-zinc-400">
                <Paperclip className="w-6 h-6 mx-auto mb-2 opacity-40" />
                <p>No recent attachments found.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {recentAttachments.map((file, i) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 flex items-center justify-between"
                  >
                    <div className="min-w-0 flex items-center space-x-2">
                      <FileText className="w-4 h-4 text-blue-500 shrink-0" />
                      <div className="truncate">
                        <p className="font-medium text-zinc-900 truncate">{file.name}</p>
                        <p className="text-[10px] text-zinc-400 truncate">{file.size} &middot; {file.emailSubject}</p>
                      </div>
                    </div>
                    <Button variant="ghost" size="sm" className="h-7 w-7 p-0 shrink-0">
                      <Download className="w-3.5 h-3.5 text-zinc-500" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
