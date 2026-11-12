"use client";

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { useRevletMail } from '@/context/revlet-mail-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { StalwartContact } from '@/types/schema';
import { ExternalSyncModal } from '@/components/webmail/external-sync-modal';
import {
  Users,
  Search,
  Plus,
  Mail,
  Calendar,
  Phone,
  Building2,
  Briefcase,
  FileText,
  Share2,
  Download,
  Trash2,
  Edit2,
  ExternalLink,
  ChevronRight,
  Globe,
  Github,
  Linkedin,
  Smartphone,
  Layers,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export default function ContactsPage() {
  const {
    currentUser,
    activeMailbox,
    contacts,
    addContact,
    updateContact,
    deleteContact,
    openComposeNew,
    calendarEvents,
    activeMailboxEmails,
  } = useRevletMail();
  const { toast } = useToast();

  const [activeBook, setActiveBook] = useState<'all' | 'personal' | 'collected' | 'directory'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<StalwartContact | null>(null);

  // Form State for Create/Edit
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formCompany, setFormCompany] = useState('');
  const [formJobTitle, setFormJobTitle] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formBook, setFormBook] = useState<'personal' | 'collected' | 'directory'>('personal');

  const filteredContacts = useMemo(() => {
    return contacts.filter((c) => {
      if (activeBook !== 'all' && c.addressBook !== activeBook) return false;
      const q = searchQuery.toLowerCase().trim();
      if (!q) return true;
      return (
        c.name.full.toLowerCase().includes(q) ||
        c.emails.some((e) => e.value.toLowerCase().includes(q)) ||
        (c.company && c.company.toLowerCase().includes(q)) ||
        (c.jobTitle && c.jobTitle.toLowerCase().includes(q))
      );
    });
  }, [contacts, activeBook, searchQuery]);

  const selectedContact: StalwartContact | null = useMemo(() => {
    if (!filteredContacts.length) return null;
    if (selectedContactId) {
      const found = filteredContacts.find((c) => c.id === selectedContactId);
      if (found) return found;
    }
    return filteredContacts[0];
  }, [filteredContacts, selectedContactId]);

  // Meeting history with selected contact
  const meetingHistory = useMemo(() => {
    if (!selectedContact) return [];
    const contactEmails = new Set(selectedContact.emails.map((e) => e.value.toLowerCase()));
    return calendarEvents.filter((evt) =>
      evt.participants.some((p) => contactEmails.has(p.email.toLowerCase()))
    );
  }, [calendarEvents, selectedContact]);

  // Email history with selected contact
  const emailHistory = useMemo(() => {
    if (!selectedContact) return [];
    const contactEmails = new Set(selectedContact.emails.map((e) => e.value.toLowerCase()));
    return activeMailboxEmails.filter(
      (m) =>
        contactEmails.has(m.from.email.toLowerCase()) ||
        m.to.some((t) => contactEmails.has(t.email.toLowerCase()))
    );
  }, [activeMailboxEmails, selectedContact]);

  const handleOpenCreate = () => {
    setEditingContact(null);
    setFormName('');
    setFormEmail('');
    setFormPhone('');
    setFormCompany('');
    setFormJobTitle('');
    setFormNotes('');
    setFormBook('personal');
    setIsCreateModalOpen(true);
  };

  const handleOpenEdit = (contact: StalwartContact) => {
    setEditingContact(contact);
    setFormName(contact.name.full);
    setFormEmail(contact.emails[0]?.value || '');
    setFormPhone(contact.phones?.[0]?.value || '');
    setFormCompany(contact.company || '');
    setFormJobTitle(contact.jobTitle || '');
    setFormNotes(contact.notes || '');
    setFormBook(contact.addressBook);
    setIsCreateModalOpen(true);
  };

  const handleSaveContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formEmail.trim()) {
      toast({
        title: 'Validation Error',
        description: 'Name and email are required.',
        variant: 'destructive',
      });
      return;
    }

    if (editingContact) {
      updateContact(editingContact.id, {
        name: { full: formName.trim() },
        emails: [{ type: 'work', value: formEmail.trim(), isPrimary: true }],
        phones: formPhone ? [{ type: 'mobile', value: formPhone.trim() }] : [],
        company: formCompany.trim(),
        jobTitle: formJobTitle.trim(),
        notes: formNotes.trim(),
        addressBook: formBook,
      });
      toast({ title: 'Contact updated' });
    } else {
      const created = addContact({
        name: { full: formName.trim() },
        emails: [{ type: 'work', value: formEmail.trim(), isPrimary: true }],
        phones: formPhone ? [{ type: 'mobile', value: formPhone.trim() }] : [],
        company: formCompany.trim(),
        jobTitle: formJobTitle.trim(),
        notes: formNotes.trim(),
        addressBook: formBook,
      });
      setSelectedContactId(created.id);
      toast({ title: 'Contact saved to Stalwart Address Book' });
    }

    setIsCreateModalOpen(false);
  };

  const handleDelete = (id: string) => {
    deleteContact(id);
    toast({ title: 'Contact deleted' });
  };

  const handleExportVCard = (contact: StalwartContact) => {
    const vCard = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${contact.name.full}`,
      contact.company ? `ORG:${contact.company}` : '',
      contact.jobTitle ? `TITLE:${contact.jobTitle}` : '',
      contact.emails.map((e) => `EMAIL;TYPE=${e.type || 'INTERNET'}:${e.value}`).join('\n'),
      contact.phones ? contact.phones.map((p) => `TEL;TYPE=${p.type || 'CELL'}:${p.value}`).join('\n') : '',
      contact.notes ? `NOTE:${contact.notes}` : '',
      'END:VCARD',
    ]
      .filter(Boolean)
      .join('\n');

    const blob = new Blob([vCard], { type: 'text/vcard;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${contact.name.full.replace(/\s+/g, '_')}.vcf`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast({ title: 'vCard exported' });
  };

  return (
    <div className="flex h-screen bg-[#F8FAFC] text-slate-900 overflow-hidden font-sans">
      {/* 1. Global Left Navigation Rail */}
      <aside className="w-16 border-r border-zinc-200 bg-white flex flex-col items-center py-4 space-y-6 shrink-0 z-20 select-none shadow-xs">
        {/* Brand Logo */}
        <Link
          href="/mail"
          className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-lg shadow-sm hover:scale-105 transition"
          title="Revlet Workspace"
        >
          R
        </Link>

        {/* Global Product Switcher Links */}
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
            className="p-2.5 rounded-xl text-zinc-500 hover:text-blue-600 hover:bg-blue-50 transition"
            title="Calendar"
          >
            <Calendar className="w-5 h-5" />
          </Link>
          <Link
            href="/contacts"
            className="p-2.5 rounded-xl bg-blue-50 text-blue-600 shadow-xs transition"
            title="Contacts"
          >
            <Users className="w-5 h-5" />
          </Link>
        </nav>

        {/* CardDAV Sync Button */}
        <div className="mt-auto">
          <button
            onClick={() => setIsSyncModalOpen(true)}
            title="CardDAV Mobile Sync"
            className="p-2.5 rounded-xl text-zinc-500 hover:text-purple-600 hover:bg-purple-50 transition"
          >
            <Smartphone className="w-5 h-5" />
          </button>
        </div>
      </aside>

      {/* 2. Contacts Sidebar (Address Books) */}
      <div className="w-64 border-r border-zinc-200 bg-slate-50 flex flex-col h-full shrink-0">
        <div className="p-4 border-b border-zinc-200 flex items-center justify-between">
          <h2 className="font-semibold text-sm text-zinc-900 flex items-center space-x-2">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Contacts</span>
          </h2>
          <Button
            size="sm"
            onClick={handleOpenCreate}
            className="h-7 text-xs bg-blue-600 hover:bg-blue-700 text-white gap-1 shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create</span>
          </Button>
        </div>

        <nav className="p-3 space-y-1 overflow-y-auto flex-1 text-xs">
          {[
            { id: 'all', label: 'All Contacts', count: contacts.length },
            { id: 'personal', label: 'Personal Address Book', count: contacts.filter((c) => c.addressBook === 'personal').length },
            { id: 'collected', label: 'Collected Contacts', count: contacts.filter((c) => c.addressBook === 'collected').length },
            { id: 'directory', label: 'Organization Directory', count: contacts.filter((c) => c.addressBook === 'directory').length },
          ].map((book) => {
            const isActive = activeBook === book.id;
            return (
              <button
                key={book.id}
                onClick={() => setActiveBook(book.id as any)}
                className={cn(
                  'w-full flex items-center justify-between px-3 h-8 rounded-lg transition-colors font-medium',
                  isActive
                    ? 'bg-white text-zinc-900 shadow-xs border border-zinc-200/80 font-semibold'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                )}
              >
                <span>{book.label}</span>
                <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                  {book.count}
                </span>
              </button>
            );
          })}

          <div className="pt-4 border-t border-zinc-200 mt-4 space-y-2">
            <div className="px-3 text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
              Stalwart CardDAV Status
            </div>
            <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Native JMAP &amp; CardDAV active</span>
            </div>
            <button
              onClick={() => setIsSyncModalOpen(true)}
              className="w-full text-left px-3 py-1.5 text-xs text-blue-600 hover:text-blue-800 font-medium flex items-center space-x-1"
            >
              <span>Set up phone sync</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </nav>
      </div>

      {/* 3. Middle Column: Contact Directory List */}
      <div className="w-80 sm:w-96 border-r border-zinc-200 bg-white flex flex-col h-full shrink-0">
        {/* Search header */}
        <div className="p-3 border-b border-zinc-200">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search contacts by name, email, company..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-zinc-200 bg-zinc-50 focus:bg-white text-xs text-zinc-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>

        {/* Contact rows list */}
        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
          {filteredContacts.length === 0 ? (
            <div className="p-8 text-center text-zinc-400 text-xs">
              No contacts found matching criteria.
            </div>
          ) : (
            filteredContacts.map((contact) => {
              const isSelected = selectedContact?.id === contact.id;
              const primaryEmail = contact.emails[0]?.value || '';
              return (
                <div
                  key={contact.id}
                  onClick={() => setSelectedContactId(contact.id)}
                  className={cn(
                    'p-3 flex items-center justify-between cursor-pointer transition-colors',
                    isSelected ? 'bg-blue-50/70 border-l-2 border-blue-600' : 'hover:bg-zinc-50'
                  )}
                >
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                      {contact.name.full.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-semibold text-zinc-900 truncate">
                        {contact.name.full}
                      </h4>
                      <p className="text-[11px] text-zinc-500 truncate font-mono">
                        {primaryEmail}
                      </p>
                      {contact.company && (
                        <p className="text-[10px] text-zinc-400 truncate">
                          {contact.jobTitle ? `${contact.jobTitle} · ` : ''}{contact.company}
                        </p>
                      )}
                    </div>
                  </div>

                  {contact.addressBook === 'collected' && (
                    <Badge variant="outline" className="text-[10px] text-zinc-400 shrink-0">
                      Collected
                    </Badge>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 4. Right Detail Pane: Full Contact Profile Card */}
      <div className="flex-1 flex flex-col h-full overflow-y-auto bg-white p-6 lg:p-8">
        {!selectedContact ? (
          <div className="flex-1 flex items-center justify-center text-zinc-400 text-xs">
            Select a contact to view complete profile and interaction history.
          </div>
        ) : (
          <div className="max-w-2xl space-y-6">
            {/* Header with avatar, actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-zinc-200">
              <div className="flex items-center space-x-4">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold text-2xl shadow-sm">
                  {selectedContact.name.full.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h1 className="text-xl font-bold text-zinc-900">{selectedContact.name.full}</h1>
                  <p className="text-xs text-zinc-500 flex items-center space-x-1 mt-0.5">
                    {selectedContact.jobTitle && <span>{selectedContact.jobTitle}</span>}
                    {selectedContact.jobTitle && selectedContact.company && <span>·</span>}
                    {selectedContact.company && <span className="font-medium text-zinc-700">{selectedContact.company}</span>}
                  </p>
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center space-x-2">
                <Button
                  size="sm"
                  onClick={() => openComposeNew(undefined, selectedContact.emails[0]?.value)}
                  className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Send Email</span>
                </Button>
                <Link href={`/calendar?prefillEmail=${selectedContact.emails[0]?.value}`}>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs gap-1.5"
                  >
                    <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Schedule</span>
                  </Button>
                </Link>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleOpenEdit(selectedContact)}
                  className="h-8 w-8 p-0 text-zinc-500 hover:text-zinc-900"
                  title="Edit contact"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleExportVCard(selectedContact)}
                  className="h-8 w-8 p-0 text-zinc-500 hover:text-zinc-900"
                  title="Export vCard (.vcf)"
                >
                  <Download className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleDelete(selectedContact.id)}
                  className="h-8 w-8 p-0 text-zinc-400 hover:text-red-600"
                  title="Delete contact"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>

            {/* Contact Details Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              {/* Emails */}
              <div className="rounded-xl border border-zinc-200 p-4 bg-zinc-50/50 space-y-2">
                <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center space-x-1.5">
                  <Mail className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Email Addresses</span>
                </span>
                <div className="space-y-1">
                  {selectedContact.emails.map((e, idx) => (
                    <div key={idx} className="flex justify-between items-center text-zinc-800">
                      <span className="font-mono text-zinc-900 font-medium">{e.value}</span>
                      <span className="text-[10px] uppercase text-zinc-400">{e.type || 'work'}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Phone & Office */}
              <div className="rounded-xl border border-zinc-200 p-4 bg-zinc-50/50 space-y-2">
                <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center space-x-1.5">
                  <Phone className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Phone &amp; Office</span>
                </span>
                <div className="space-y-1 text-zinc-800">
                  {selectedContact.phones && selectedContact.phones.length > 0 ? (
                    selectedContact.phones.map((p, idx) => (
                      <div key={idx} className="flex justify-between items-center">
                        <span className="font-mono">{p.value}</span>
                        <span className="text-[10px] uppercase text-zinc-400">{p.type}</span>
                      </div>
                    ))
                  ) : (
                    <span className="text-zinc-400 italic">No phone recorded</span>
                  )}
                </div>
              </div>
            </div>

            {/* Notes & Context */}
            {selectedContact.notes && (
              <div className="rounded-xl border border-zinc-200 p-4 bg-zinc-50/50 space-y-1.5 text-xs">
                <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center space-x-1.5">
                  <FileText className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Notes &amp; Relationship Context</span>
                </span>
                <p className="text-zinc-700 leading-relaxed">{selectedContact.notes}</p>
              </div>
            )}

            {/* Email & Meeting History */}
            <div className="space-y-4 pt-2">
              <h3 className="font-semibold text-sm text-zinc-900 flex items-center space-x-2">
                <Clock className="w-4 h-4 text-blue-600" />
                <span>Interaction History</span>
              </h3>

              {/* Recent Meetings */}
              <div className="space-y-2">
                <h4 className="text-xs font-medium text-zinc-600">
                  Upcoming &amp; Past Meetings ({meetingHistory.length})
                </h4>
                {meetingHistory.length === 0 ? (
                  <p className="text-xs text-zinc-400 italic">No scheduled meetings on Stalwart Calendar.</p>
                ) : (
                  <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white">
                    {meetingHistory.map((m) => (
                      <div key={m.id} className="p-3 text-xs flex justify-between items-center">
                        <div>
                          <p className="font-medium text-zinc-900">{m.title}</p>
                          <p className="text-[11px] text-zinc-500">
                            {new Date(m.start).toLocaleString()} · {m.location || 'Online'}
                          </p>
                        </div>
                        <Badge variant="outline" className="text-[10px]">
                          Calendar
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Emails */}
              <div className="space-y-2">
                <h4 className="text-xs font-medium text-zinc-600">
                  Recent Email Threads ({emailHistory.length})
                </h4>
                {emailHistory.length === 0 ? (
                  <p className="text-xs text-zinc-400 italic">No correspondence records.</p>
                ) : (
                  <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white">
                    {emailHistory.slice(0, 4).map((em) => (
                      <div key={em.id} className="p-3 text-xs flex justify-between items-center">
                        <div className="min-w-0 pr-2">
                          <p className="font-medium text-zinc-900 truncate">{em.subject}</p>
                          <p className="text-[11px] text-zinc-500 truncate">{em.snippet}</p>
                        </div>
                        <span className="text-[10px] text-zinc-400 whitespace-nowrap">
                          {new Date(em.receivedAt).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Create / Edit Contact Modal */}
      <Dialog open={isCreateModalOpen} onOpenChange={setIsCreateModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">
              {editingContact ? 'Edit Contact' : 'Create New Contact'}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Saves to Stalwart Address Book over JMAP ContactCard and syncs via CardDAV.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveContact} className="space-y-3 py-2 text-xs">
            <div>
              <Label className="text-xs">Full Name *</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Jane Doe"
                className="h-8 text-xs mt-1"
                required
              />
            </div>

            <div>
              <Label className="text-xs">Primary Email *</Label>
              <Input
                type="email"
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                placeholder="jane@company.com"
                className="h-8 text-xs mt-1"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Company</Label>
                <Input
                  value={formCompany}
                  onChange={(e) => setFormCompany(e.target.value)}
                  placeholder="Acme Corp"
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <Label className="text-xs">Job Title</Label>
                <Input
                  value={formJobTitle}
                  onChange={(e) => setFormJobTitle(e.target.value)}
                  placeholder="Solutions Architect"
                  className="h-8 text-xs mt-1"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs">Phone Number</Label>
              <Input
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder="+1 (555) 000-0000"
                className="h-8 text-xs mt-1"
              />
            </div>

            <div>
              <Label className="text-xs">Private Notes</Label>
              <Textarea
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                placeholder="Add meeting notes, context, or relationship details..."
                className="h-20 text-xs mt-1 resize-none"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setIsCreateModalOpen(false)}
                className="h-8 text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white">
                Save Contact
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* External Sync Modal */}
      <ExternalSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        userEmail={currentUser?.email || activeMailbox.primary_email}
      />
    </div>
  );
}
