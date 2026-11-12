"use client";

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { useRevletMail } from '@/context/revlet-mail-context';
import {
  Settings,
  Mail,
  User,
  Shield,
  Sliders,
  Radio,
  Check,
  Globe,
  Clock,
  Bell,
  Keyboard,
  FileText,
  Lock,
  HardDrive,
  ExternalLink,
  Plus,
  Trash2,
  Tag,
  Server,
  Layers,
  Sparkles,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface GmailSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenRules?: () => void;
}

type SettingsTab =
  | 'general'
  | 'accounts'
  | 'filters'
  | 'protocols'
  | 'labels'
  | 'security';

export function GmailSettingsModal({
  isOpen,
  onClose,
  onOpenRules,
}: GmailSettingsModalProps) {
  const {
    currentUser,
    activeOrg,
    activeMailbox,
    sortedJmapIdentities,
    updateIdentityProfile,
  } = useRevletMail();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  // General Settings State
  const [language, setLanguage] = useState('en-US');
  const [pageSize, setPageSize] = useState('50');
  const [undoSendSeconds, setUndoSendSeconds] = useState('10');
  const [defaultReplyBehavior, setDefaultReplyBehavior] = useState<'reply' | 'reply_all'>('reply');
  const [keyboardShortcuts, setKeyboardShortcuts] = useState(true);
  const [desktopNotifications, setDesktopNotifications] = useState<'all' | 'important' | 'off'>('all');

  // Signature State
  const [selectedIdentityId, setSelectedIdentityId] = useState<string>('');
  const [signatureName, setSignatureName] = useState('');
  const [signatureHtml, setSignatureHtml] = useState('');

  // Vacation Responder (Out of Office) State
  const [vacationActive, setVacationActive] = useState(false);
  const [vacationStartDate, setVacationStartDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [vacationEndDate, setVacationEndDate] = useState('');
  const [vacationHasEndDate, setVacationHasEndDate] = useState(false);
  const [vacationSubject, setVacationSubject] = useState('');
  const [vacationMessage, setVacationMessage] = useState('');
  const [vacationOnlyContacts, setVacationOnlyContacts] = useState(true);

  // Security & Tracker Blocking
  const [blockTrackingPixels, setBlockTrackingPixels] = useState(true);

  // Blocked Senders State
  const [blockedSenders, setBlockedSenders] = useState<string[]>([
    'noreply@promotions-tracker.com',
    'spammer@marketing-leads-network.xyz',
  ]);
  const [newBlockedSender, setNewBlockedSender] = useState('');

  // Forwarding Address State
  const [forwardingAddress, setForwardingAddress] = useState('');
  const [isForwardingEnabled, setIsForwardingEnabled] = useState(false);

  // Sync identities selection
  useEffect(() => {
    if (sortedJmapIdentities.length > 0 && !selectedIdentityId) {
      const first = sortedJmapIdentities[0];
      setSelectedIdentityId(first.id);
      setSignatureName(first.name || '');
      setSignatureHtml(first.htmlSignature || '');
    }
  }, [sortedJmapIdentities, selectedIdentityId]);

  // Load persisted user preferences from localStorage
  useEffect(() => {
    try {
      const savedLang = localStorage.getItem('revlet_setting_language');
      if (savedLang) setLanguage(savedLang);

      const savedPageSize = localStorage.getItem('revlet_setting_pagesize');
      if (savedPageSize) setPageSize(savedPageSize);

      const savedUndo = localStorage.getItem('revlet_setting_undosend');
      if (savedUndo) setUndoSendSeconds(savedUndo);

      const savedReply = localStorage.getItem('revlet_setting_default_reply');
      if (savedReply === 'reply' || savedReply === 'reply_all') setDefaultReplyBehavior(savedReply);

      const savedShortcuts = localStorage.getItem('revlet_setting_shortcuts');
      if (savedShortcuts !== null) setKeyboardShortcuts(savedShortcuts === 'true');

      const savedNotifs = localStorage.getItem('revlet_setting_notifications');
      if (savedNotifs === 'all' || savedNotifs === 'important' || savedNotifs === 'off') {
        setDesktopNotifications(savedNotifs);
      }

      const savedVacation = localStorage.getItem('revlet_setting_vacation');
      if (savedVacation) {
        const v = JSON.parse(savedVacation);
        setVacationActive(v.active || false);
        setVacationStartDate(v.startDate || '');
        setVacationEndDate(v.endDate || '');
        setVacationHasEndDate(v.hasEndDate || false);
        setVacationSubject(v.subject || '');
        setVacationMessage(v.message || '');
        setVacationOnlyContacts(v.onlyContacts ?? true);
      }

      const savedBlockPixels = localStorage.getItem('revlet_setting_block_trackers');
      if (savedBlockPixels !== null) setBlockTrackingPixels(savedBlockPixels === 'true');
    } catch {
      // ignore
    }
  }, []);

  const handleIdentityChange = (id: string) => {
    setSelectedIdentityId(id);
    const found = sortedJmapIdentities.find((i) => i.id === id);
    if (found) {
      setSignatureName(found.name || '');
      setSignatureHtml(found.htmlSignature || '');
    }
  };

  const handleSaveAll = async () => {
    try {
      // 1. Save preferences to localStorage
      localStorage.setItem('revlet_setting_language', language);
      localStorage.setItem('revlet_setting_pagesize', pageSize);
      localStorage.setItem('revlet_setting_undosend', undoSendSeconds);
      localStorage.setItem('revlet_setting_default_reply', defaultReplyBehavior);
      localStorage.setItem('revlet_setting_shortcuts', String(keyboardShortcuts));
      localStorage.setItem('revlet_setting_notifications', desktopNotifications);
      localStorage.setItem('revlet_setting_block_trackers', String(blockTrackingPixels));
      localStorage.setItem(
        'revlet_setting_vacation',
        JSON.stringify({
          active: vacationActive,
          startDate: vacationStartDate,
          endDate: vacationEndDate,
          hasEndDate: vacationHasEndDate,
          subject: vacationSubject,
          message: vacationMessage,
          onlyContacts: vacationOnlyContacts,
        })
      );

      // 2. Save identity signature to Stalwart JMAP
      if (selectedIdentityId) {
        const found = sortedJmapIdentities.find((i) => i.id === selectedIdentityId);
        await updateIdentityProfile({
          identityId: selectedIdentityId,
          isPrimary: found?.isPrimary ?? false,
          aliasId: found?.aliasId,
          displayName: signatureName.trim(),
          signatureHtml: signatureHtml.trim(),
        });
      }

      toast({
        title: 'Settings saved',
        description: 'Your preferences have been successfully updated.',
      });
      onClose();
    } catch {
      toast({
        title: 'Error saving settings',
        description: 'Could not save some preferences to server.',
        variant: 'destructive',
      });
    }
  };

  const handleAddBlockedSender = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newBlockedSender.trim().toLowerCase();
    if (!clean || !clean.includes('@')) return;
    if (!blockedSenders.includes(clean)) {
      setBlockedSenders([...blockedSenders, clean]);
      setNewBlockedSender('');
      toast({ title: `Blocked ${clean}` });
    }
  };

  const handleUnblock = (email: string) => {
    setBlockedSenders(blockedSenders.filter((s) => s !== email));
    toast({ title: `Unblocked ${email}` });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0 overflow-hidden bg-white text-zinc-900 border border-slate-200 shadow-2xl">
        {/* Header */}
        <DialogHeader className="px-6 py-4 border-b border-slate-200 flex flex-row items-center justify-between space-y-0 shrink-0 bg-slate-50/80">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-blue-100 rounded-lg text-blue-700">
              <Settings className="w-5 h-5 stroke-[2.25]" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-950 font-headline">
                Settings
              </DialogTitle>
              <p className="text-xs text-slate-500 font-medium">
                Customize your RevletMail experience, accounts, and server options.
              </p>
            </div>
          </div>
        </DialogHeader>

        {/* Tab Strip */}
        <div className="px-6 border-b border-slate-200 bg-slate-100/60 shrink-0 flex items-center space-x-1 overflow-x-auto text-xs font-semibold">
          {[
            { id: 'general', label: 'General', icon: Sliders },
            { id: 'accounts', label: 'Accounts & Send As', icon: User },
            { id: 'filters', label: 'Filters & Blocked', icon: Shield },
            { id: 'protocols', label: 'Forwarding & POP/IMAP', icon: Server },
            { id: 'labels', label: 'Labels & Folders', icon: Tag },
            { id: 'security', label: 'Security & Privacy', icon: Lock },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as SettingsTab)}
                className={cn(
                  'px-3.5 py-2.5 border-b-2 transition-all flex items-center gap-1.5 whitespace-nowrap',
                  isActive
                    ? 'border-blue-600 text-blue-700 bg-white font-bold shadow-2xs'
                    : 'border-transparent text-slate-600 hover:text-slate-950 hover:bg-white/50'
                )}
              >
                <tab.icon className={cn('w-3.5 h-3.5', isActive ? 'text-blue-600' : 'text-slate-400')} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Main Tab Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 text-xs text-slate-800 space-y-6">
          {/* 1. GENERAL TAB */}
          {activeTab === 'general' && (
            <div className="space-y-6 divide-y divide-slate-100">
              {/* Language */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center">
                <div className="font-semibold text-slate-900">Language:</div>
                <div className="md:col-span-3 flex items-center gap-3">
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                  >
                    <option value="en-US">English (United States)</option>
                    <option value="en-GB">English (United Kingdom)</option>
                    <option value="es">Español</option>
                    <option value="fr">Français</option>
                    <option value="de">Deutsch</option>
                    <option value="hi">हिन्दी (Hindi)</option>
                    <option value="ja">日本語 (Japanese)</option>
                  </select>
                  <span className="text-[11px] text-slate-500">
                    Changes date formats and localized timestamps.
                  </span>
                </div>
              </div>

              {/* Maximum Page Size */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center pt-4">
                <div className="font-semibold text-slate-900">Maximum page size:</div>
                <div className="md:col-span-3 flex items-center gap-2">
                  <span>Show</span>
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(e.target.value)}
                    className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-500 font-semibold"
                  >
                    <option value="25">25</option>
                    <option value="50">50</option>
                    <option value="100">100</option>
                  </select>
                  <span>conversations per page</span>
                </div>
              </div>

              {/* Undo Send */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center pt-4">
                <div className="font-semibold text-slate-900">Undo Send:</div>
                <div className="md:col-span-3 flex items-center gap-2">
                  <span>Send cancellation period:</span>
                  <select
                    value={undoSendSeconds}
                    onChange={(e) => setUndoSendSeconds(e.target.value)}
                    className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-500 font-semibold"
                  >
                    <option value="5">5 seconds</option>
                    <option value="10">10 seconds</option>
                    <option value="20">20 seconds</option>
                    <option value="30">30 seconds</option>
                  </select>
                </div>
              </div>

              {/* Default Reply Behavior */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center pt-4">
                <div className="font-semibold text-slate-900">Default reply behavior:</div>
                <div className="md:col-span-3 flex items-center gap-6">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="replyBehavior"
                      checked={defaultReplyBehavior === 'reply'}
                      onChange={() => setDefaultReplyBehavior('reply')}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <span>Reply</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="replyBehavior"
                      checked={defaultReplyBehavior === 'reply_all'}
                      onChange={() => setDefaultReplyBehavior('reply_all')}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <span>Reply all</span>
                  </label>
                </div>
              </div>

              {/* Keyboard Shortcuts */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center pt-4">
                <div className="font-semibold text-slate-900">Keyboard shortcuts:</div>
                <div className="md:col-span-3 flex items-center gap-6">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="shortcutsToggle"
                      checked={keyboardShortcuts}
                      onChange={() => setKeyboardShortcuts(true)}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <span>Keyboard shortcuts on</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="shortcutsToggle"
                      checked={!keyboardShortcuts}
                      onChange={() => setKeyboardShortcuts(false)}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <span>Keyboard shortcuts off</span>
                  </label>
                </div>
              </div>

              {/* Desktop Notifications */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start pt-4">
                <div className="font-semibold text-slate-900 pt-1">Desktop Notifications:</div>
                <div className="md:col-span-3 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="notifToggle"
                      checked={desktopNotifications === 'all'}
                      onChange={() => setDesktopNotifications('all')}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <span>New mail notifications on &mdash; Notify me when any new message arrives</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="notifToggle"
                      checked={desktopNotifications === 'important'}
                      onChange={() => setDesktopNotifications('important')}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <span>Important mail notifications on &mdash; Notify me only when an important message arrives</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="notifToggle"
                      checked={desktopNotifications === 'off'}
                      onChange={() => setDesktopNotifications('off')}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <span>Mail notifications off</span>
                  </label>
                </div>
              </div>

              {/* Signature Section */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start pt-4">
                <div className="space-y-1">
                  <div className="font-semibold text-slate-900">Signature:</div>
                  <div className="text-[11px] text-slate-500">
                    Appended at the end of all outgoing messages.
                  </div>
                </div>
                <div className="md:col-span-3 space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-600 font-medium">For address:</span>
                    <select
                      value={selectedIdentityId}
                      onChange={(e) => handleIdentityChange(e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs font-semibold text-slate-900"
                    >
                      {sortedJmapIdentities.map((id) => (
                        <option key={id.id} value={id.id}>
                          {id.email} {id.name ? `(${id.name})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-slate-700">Display Name:</label>
                    <Input
                      value={signatureName}
                      onChange={(e) => setSignatureName(e.target.value)}
                      placeholder="e.g. Shivam Yadav"
                      className="h-8 text-xs max-w-md"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-slate-700">HTML / Text Signature:</label>
                    <Textarea
                      rows={4}
                      value={signatureHtml}
                      onChange={(e) => setSignatureHtml(e.target.value)}
                      placeholder="e.g. Best regards,&#10;Shivam Yadav&#10;Revlet Engineering"
                      className="text-xs font-mono leading-relaxed"
                    />
                  </div>
                </div>
              </div>

              {/* Vacation Responder (Out of Office) */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start pt-4">
                <div className="space-y-1">
                  <div className="font-semibold text-slate-900">Vacation responder:</div>
                  <div className="text-[11px] text-slate-500">
                    Sends an automated reply to incoming messages when away.
                  </div>
                </div>
                <div className="md:col-span-3 space-y-3">
                  <div className="flex items-center gap-6">
                    <label className="flex items-center gap-2 cursor-pointer font-medium">
                      <input
                        type="radio"
                        name="vacationToggle"
                        checked={!vacationActive}
                        onChange={() => setVacationActive(false)}
                        className="text-blue-600 focus:ring-blue-500"
                      />
                      <span>Vacation responder off</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer font-medium">
                      <input
                        type="radio"
                        name="vacationToggle"
                        checked={vacationActive}
                        onChange={() => setVacationActive(true)}
                        className="text-blue-600 focus:ring-blue-500"
                      />
                      <span>Vacation responder on</span>
                    </label>
                  </div>

                  {vacationActive && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-700">First day:</label>
                          <input
                            type="date"
                            value={vacationStartDate}
                            onChange={(e) => setVacationStartDate(e.target.value)}
                            className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-slate-700">Ends:</label>
                            <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={vacationHasEndDate}
                                onChange={(e) => setVacationHasEndDate(e.target.checked)}
                                className="rounded text-blue-600"
                              />
                              <span>Last day</span>
                            </label>
                          </div>
                          <input
                            type="date"
                            disabled={!vacationHasEndDate}
                            value={vacationEndDate}
                            onChange={(e) => setVacationEndDate(e.target.value)}
                            className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs disabled:opacity-40"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-700">Subject:</label>
                        <Input
                          value={vacationSubject}
                          onChange={(e) => setVacationSubject(e.target.value)}
                          placeholder="Automatic reply: Out of office"
                          className="h-8 text-xs bg-white"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-700">Message:</label>
                        <Textarea
                          rows={3}
                          value={vacationMessage}
                          onChange={(e) => setVacationMessage(e.target.value)}
                          placeholder="I am currently away from my desk with limited access to email..."
                          className="text-xs bg-white"
                        />
                      </div>

                      <label className="flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                        <input
                          type="checkbox"
                          checked={vacationOnlyContacts}
                          onChange={(e) => setVacationOnlyContacts(e.target.checked)}
                          className="rounded text-blue-600"
                        />
                        <span>Only send a response to people in my contacts or organization</span>
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. ACCOUNTS & SEND AS TAB */}
          {activeTab === 'accounts' && (
            <div className="space-y-6 divide-y divide-slate-100">
              {/* Mailbox Storage Quota */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 text-xs">Storage Quota:</span>
                  <span className="text-[11px] font-mono text-slate-500">245 MB of 5,120 MB (5% used)</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div className="bg-blue-600 h-full rounded-full" style={{ width: '5%' }} />
                </div>
                <p className="text-[11px] text-slate-500">
                  Powered by Stalwart distributed mail storage on Amazon S3 / Cloudflare R2.
                </p>
              </div>

              {/* Send Mail As */}
              <div className="pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-900 text-xs">Send mail as:</div>
                    <div className="text-[11px] text-slate-500">
                      Use RevletMail to send from your other email addresses and client domains.
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white overflow-hidden shadow-2xs">
                  {sortedJmapIdentities.map((id, idx) => (
                    <div
                      key={id.id}
                      className="p-3 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900 text-xs">
                            {id.name || activeMailbox?.display_name || 'Account'}
                          </span>
                          <span className="font-mono text-slate-600 text-[11px]">
                            &lt;{id.email}&gt;
                          </span>
                          {idx === 0 && (
                            <span className="bg-blue-100 text-blue-700 text-[10px] font-bold px-1.5 py-0.5 rounded uppercase">
                              default
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Reply-to: {id.replyTo?.[0]?.email || id.email}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedIdentityId(id.id);
                            setActiveTab('general');
                          }}
                          className="text-xs text-blue-600 hover:text-blue-800 font-medium"
                        >
                          edit info
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 3. FILTERS & BLOCKED ADDRESSES TAB */}
          {activeTab === 'filters' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <h4 className="font-bold text-slate-950 text-xs">Visual Sieve Filters</h4>
                  <p className="text-[11px] text-slate-500">
                    The following filters are applied to all incoming mail on Stalwart Mail Server.
                  </p>
                </div>
                {onOpenRules && (
                  <Button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenRules();
                    }}
                    className="h-8 px-3 text-xs bg-blue-600 hover:bg-blue-700 text-white font-medium"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Create a new filter
                  </Button>
                )}
              </div>

              {/* Blocked Senders Section */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="space-y-0.5">
                  <h4 className="font-bold text-slate-950 text-xs">Blocked Senders</h4>
                  <p className="text-[11px] text-slate-500">
                    Messages from these addresses will be marked as spam automatically.
                  </p>
                </div>

                <form onSubmit={handleAddBlockedSender} className="flex gap-2">
                  <Input
                    type="email"
                    value={newBlockedSender}
                    onChange={(e) => setNewBlockedSender(e.target.value)}
                    placeholder="Block sender email (e.g. spam@domain.com)"
                    className="h-8 text-xs max-w-sm"
                  />
                  <Button type="submit" variant="outline" className="h-8 text-xs">
                    Block
                  </Button>
                </form>

                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white overflow-hidden shadow-2xs">
                  {blockedSenders.map((email) => (
                    <div key={email} className="p-2.5 px-3 flex items-center justify-between">
                      <span className="font-mono text-xs text-slate-800">{email}</span>
                      <button
                        type="button"
                        onClick={() => handleUnblock(email)}
                        className="text-xs text-blue-600 hover:text-blue-800 font-medium"
                      >
                        unblock
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 4. FORWARDING & POP/IMAP TAB */}
          {activeTab === 'protocols' && (
            <div className="space-y-6 divide-y divide-slate-100">
              {/* Forwarding */}
              <div className="space-y-3">
                <h4 className="font-bold text-slate-950 text-xs">Forwarding</h4>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isForwardingEnabled}
                      onChange={(e) => setIsForwardingEnabled(e.target.checked)}
                      className="rounded text-blue-600"
                    />
                    <span>Forward a copy of incoming mail to:</span>
                  </label>
                  <Input
                    disabled={!isForwardingEnabled}
                    value={forwardingAddress}
                    onChange={(e) => setForwardingAddress(e.target.value)}
                    placeholder="forward@example.com"
                    className="h-8 text-xs max-w-xs"
                  />
                </div>
              </div>

              {/* IMAP / JMAP Server Details */}
              <div className="pt-4 space-y-3">
                <h4 className="font-bold text-slate-950 text-xs">Stalwart Server Endpoints &amp; Access</h4>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5 font-mono text-xs text-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-sans">JMAP API Endpoint:</span>
                    <span className="font-semibold text-slate-950">https://mail.revlet.me/api/jmap</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-sans">IMAP Server:</span>
                    <span className="font-semibold text-slate-950">mail.revlet.me (Port 993, SSL/TLS)</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-sans">SMTP Outgoing:</span>
                    <span className="font-semibold text-slate-950">mail.revlet.me (Port 465 SSL, 587 STARTTLS)</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-sans">Authentication:</span>
                    <span className="text-emerald-700 font-semibold font-sans">Active (Stalwart SASL / PLAIN)</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 5. LABELS & FOLDERS TAB */}
          {activeTab === 'labels' && (
            <div className="space-y-4">
              <div className="space-y-0.5">
                <h4 className="font-bold text-slate-950 text-xs">System Folders</h4>
                <p className="text-[11px] text-slate-500">
                  Manage which mail folders are visible in the left rail.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white overflow-hidden shadow-2xs">
                {[
                  { name: 'Inbox', role: 'inbox', alwaysShow: true },
                  { name: 'Starred', role: 'starred', alwaysShow: false },
                  { name: 'Snoozed', role: 'snoozed', alwaysShow: false },
                  { name: 'Sent', role: 'sent', alwaysShow: true },
                  { name: 'Drafts', role: 'drafts', alwaysShow: true },
                  { name: 'Archive', role: 'archive', alwaysShow: false },
                  { name: 'Spam', role: 'spam', alwaysShow: false },
                  { name: 'Trash', role: 'trash', alwaysShow: true },
                ].map((folder) => (
                  <div key={folder.role} className="p-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 font-medium text-slate-900">
                      <span>{folder.name}</span>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      {folder.alwaysShow ? (
                        <span className="text-[11px] text-slate-400 font-medium">always visible</span>
                      ) : (
                        <span className="text-[11px] text-emerald-700 font-semibold">show</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 6. SECURITY & PRIVACY TAB */}
          {activeTab === 'security' && (
            <div className="space-y-6 divide-y divide-slate-100">
              <div className="space-y-3">
                <h4 className="font-bold text-slate-950 text-xs">Remote Content &amp; Tracking Protection</h4>
                <div className="space-y-2">
                  <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 cursor-pointer">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-900 text-xs">
                        Block Tracking Pixels Automatically
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Sanitize incoming HTML and hide 1x1 tracking beacons until you explicitly choose to load images.
                      </div>
                    </div>
                    <Switch
                      checked={blockTrackingPixels}
                      onCheckedChange={setBlockTrackingPixels}
                    />
                  </label>
                </div>
              </div>

              <div className="pt-4 space-y-2">
                <h4 className="font-bold text-slate-950 text-xs">Encryption &amp; Transport</h4>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  RevletMail enforces strict TLS 1.3 encryption across all inbound and outbound Stalwart mail streams, backed by Amazon SES automated SPF, DKIM 2048-bit signing, and DMARC enforcement.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/80 flex items-center justify-end gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-8 text-xs font-medium text-slate-700"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSaveAll}
            className="h-8 px-5 text-xs bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-xs"
          >
            Save Changes
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
