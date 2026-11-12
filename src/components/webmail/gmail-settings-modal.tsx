"use client";

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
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
  User,
  Sliders,
  Shield,
  Plus,
  Trash2,
  X,
  Check,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface GmailSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenRules?: () => void;
}

type SettingsTab = 'general' | 'accounts' | 'filters';

export function GmailSettingsModal({
  isOpen,
  onClose,
  onOpenRules,
}: GmailSettingsModalProps) {
  const {
    sortedJmapIdentities,
    updateIdentityProfile,
  } = useRevletMail();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  // General Settings State
  const [pageSize, setPageSize] = useState('25');
  const [undoSendSeconds, setUndoSendSeconds] = useState('10');
  const [defaultReplyBehavior, setDefaultReplyBehavior] = useState<'reply' | 'reply_all'>('reply');
  const [keyboardShortcuts, setKeyboardShortcuts] = useState(true);

  // Identity & Signature State
  const [selectedIdentityId, setSelectedIdentityId] = useState<string>('');
  const [signatureName, setSignatureName] = useState('');
  const [signatureHtml, setSignatureHtml] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Blocked Senders State
  const [blockedSenders, setBlockedSenders] = useState<string[]>([]);
  const [newBlockedSender, setNewBlockedSender] = useState('');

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
      const savedPageSize = localStorage.getItem('revlet_setting_pagesize');
      if (savedPageSize) setPageSize(savedPageSize);

      const savedUndo = localStorage.getItem('revlet_setting_undosend');
      if (savedUndo) setUndoSendSeconds(savedUndo);

      const savedReply = localStorage.getItem('revlet_setting_default_reply');
      if (savedReply === 'reply' || savedReply === 'reply_all') setDefaultReplyBehavior(savedReply);

      const savedShortcuts = localStorage.getItem('revlet_setting_shortcuts');
      if (savedShortcuts !== null) setKeyboardShortcuts(savedShortcuts === 'true');

      const savedBlocked = localStorage.getItem('revlet_blocked_senders');
      if (savedBlocked) {
        try {
          const parsed = JSON.parse(savedBlocked);
          if (Array.isArray(parsed)) setBlockedSenders(parsed);
        } catch {
          // ignore
        }
      }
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
    setIsSaving(true);
    try {
      // 1. Save general preferences to localStorage
      localStorage.setItem('revlet_setting_pagesize', pageSize);
      localStorage.setItem('revlet_setting_undosend', undoSendSeconds);
      localStorage.setItem('revlet_setting_default_reply', defaultReplyBehavior);
      localStorage.setItem('revlet_setting_shortcuts', String(keyboardShortcuts));
      localStorage.setItem('revlet_blocked_senders', JSON.stringify(blockedSenders));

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
        description: 'Your preferences and signatures have been successfully updated.',
      });
      onClose();
    } catch {
      toast({
        title: 'Error saving settings',
        description: 'Could not save signature to mail server.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddBlockedSender = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newBlockedSender.trim().toLowerCase();
    if (!clean || !clean.includes('@')) return;
    if (!blockedSenders.includes(clean)) {
      const updated = [...blockedSenders, clean];
      setBlockedSenders(updated);
      localStorage.setItem('revlet_blocked_senders', JSON.stringify(updated));
      setNewBlockedSender('');
      toast({ title: `Blocked ${clean}` });
    }
  };

  const handleUnblock = (email: string) => {
    const updated = blockedSenders.filter((s) => s !== email);
    setBlockedSenders(updated);
    localStorage.setItem('revlet_blocked_senders', JSON.stringify(updated));
    toast({ title: `Unblocked ${email}` });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[92vw] max-w-4xl h-[75vh] max-h-[75vh] flex flex-col p-0 overflow-hidden bg-white text-zinc-900 border border-slate-200 shadow-2xl rounded-2xl [&>button]:hidden">
        {/* Header with Title and Prominent X Close Button */}
        <div className="px-6 py-4 border-b border-slate-200 bg-white flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-blue-50 text-blue-600 rounded-lg border border-blue-100">
              <Settings className="w-5 h-5 stroke-[2.25]" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900 font-headline">
                Settings
              </DialogTitle>
              <p className="text-xs text-slate-500 font-normal">
                Manage your mail preferences, signatures, and filters.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            title="Close (Esc)"
          >
            <X className="w-5 h-5" />
            <span className="sr-only">Close</span>
          </button>
        </div>

        {/* Tab Strip */}
        <div className="px-6 border-b border-slate-200 bg-slate-50/80 shrink-0 flex items-center space-x-1 text-xs font-semibold">
          {[
            { id: 'general', label: 'General', icon: Sliders },
            { id: 'accounts', label: 'Signatures & Accounts', icon: User },
            { id: 'filters', label: 'Filters & Blocked', icon: Shield },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as SettingsTab)}
                className={cn(
                  'px-4 py-3 border-b-2 transition-all flex items-center gap-2 whitespace-nowrap',
                  isActive
                    ? 'border-blue-600 text-blue-700 bg-white font-bold shadow-2xs'
                    : 'border-transparent text-slate-600 hover:text-slate-950 hover:bg-white/50'
                )}
              >
                <tab.icon className={cn('w-4 h-4', isActive ? 'text-blue-600' : 'text-slate-400')} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Main Tab Content */}
        <div className="flex-1 overflow-y-auto px-6 py-6 text-xs text-slate-800 space-y-6">
          {/* 1. GENERAL TAB */}
          {activeTab === 'general' && (
            <div className="space-y-6 divide-y divide-slate-100 max-w-2xl">
              {/* Maximum Page Size */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <div className="font-semibold text-slate-900">Conversations per page:</div>
                <div className="sm:col-span-2 flex items-center gap-2">
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(e.target.value)}
                    className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-500 font-semibold cursor-pointer"
                  >
                    <option value="25">25 conversations</option>
                    <option value="50">50 conversations</option>
                    <option value="100">100 conversations</option>
                  </select>
                </div>
              </div>

              {/* Undo Send */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-5">
                <div className="font-semibold text-slate-900">Undo Send:</div>
                <div className="sm:col-span-2 flex items-center gap-3">
                  <select
                    value={undoSendSeconds}
                    onChange={(e) => setUndoSendSeconds(e.target.value)}
                    className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-500 font-semibold cursor-pointer"
                  >
                    <option value="5">5 seconds</option>
                    <option value="10">10 seconds</option>
                    <option value="20">20 seconds</option>
                    <option value="30">30 seconds</option>
                  </select>
                  <span className="text-[11px] text-slate-500">
                    Window to cancel an email after clicking send.
                  </span>
                </div>
              </div>

              {/* Default Reply Behavior */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-5">
                <div className="font-semibold text-slate-900">Default reply behavior:</div>
                <div className="sm:col-span-2 flex items-center gap-6">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="defaultReply"
                      value="reply"
                      checked={defaultReplyBehavior === 'reply'}
                      onChange={() => setDefaultReplyBehavior('reply')}
                      className="text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <span className="font-medium text-slate-800">Reply</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="defaultReply"
                      value="reply_all"
                      checked={defaultReplyBehavior === 'reply_all'}
                      onChange={() => setDefaultReplyBehavior('reply_all')}
                      className="text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <span className="font-medium text-slate-800">Reply all</span>
                  </label>
                </div>
              </div>

              {/* Keyboard Shortcuts */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-5">
                <div className="font-semibold text-slate-900">Keyboard shortcuts:</div>
                <div className="sm:col-span-2 flex items-center justify-between">
                  <div className="space-y-0.5">
                    <div className="font-medium text-slate-800">
                      {keyboardShortcuts ? 'Shortcuts enabled' : 'Shortcuts disabled'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Use rapid single-key shortcuts (j/k to navigate, e to archive, c to compose, ? for guide).
                    </div>
                  </div>
                  <Switch
                    checked={keyboardShortcuts}
                    onCheckedChange={setKeyboardShortcuts}
                  />
                </div>
              </div>
            </div>
          )}

          {/* 2. ACCOUNTS & SIGNATURES TAB */}
          {activeTab === 'accounts' && (
            <div className="space-y-6 max-w-3xl">
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200/80 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Send Mail As</h3>
                    <p className="text-[11px] text-slate-500">
                      Select which address to configure display name and signature for.
                    </p>
                  </div>
                  <select
                    value={selectedIdentityId}
                    onChange={(e) => handleIdentityChange(e.target.value)}
                    className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    {sortedJmapIdentities.map((id) => (
                      <option key={id.id} value={id.id}>
                        {id.email} {id.isPrimary ? '(Default)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Display Name */}
                <div className="space-y-1.5 pt-2">
                  <Label className="text-xs font-semibold text-slate-800">
                    Sender Display Name:
                  </Label>
                  <Input
                    type="text"
                    value={signatureName}
                    onChange={(e) => setSignatureName(e.target.value)}
                    placeholder="e.g. John Doe"
                    className="h-8 text-xs bg-white"
                  />
                </div>

                {/* Signature Editor */}
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-slate-800">
                      Email Signature:
                    </Label>
                    <span className="text-[11px] text-slate-400">
                      Automatically appended to outgoing emails
                    </span>
                  </div>
                  <Textarea
                    value={signatureHtml}
                    onChange={(e) => setSignatureHtml(e.target.value)}
                    placeholder="Enter your email signature or HTML..."
                    rows={5}
                    className="text-xs font-mono bg-white resize-y"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 3. FILTERS & BLOCKED SENDERS TAB */}
          {activeTab === 'filters' && (
            <div className="space-y-6 max-w-3xl">
              {/* Blocked Senders Section */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Blocked Senders</h3>
                    <p className="text-[11px] text-slate-500">
                      Messages from these addresses will be automatically moved to Spam or Trash.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleAddBlockedSender} className="flex gap-2">
                  <Input
                    type="email"
                    value={newBlockedSender}
                    onChange={(e) => setNewBlockedSender(e.target.value)}
                    placeholder="Enter email to block (e.g. spammer@domain.com)..."
                    className="h-8 text-xs bg-white flex-1"
                  />
                  <Button type="submit" size="sm" className="h-8 px-3 text-xs gap-1.5 bg-slate-900 hover:bg-slate-800 text-white">
                    <Plus className="w-3.5 h-3.5" />
                    Block
                  </Button>
                </form>

                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white overflow-hidden shadow-2xs">
                  {blockedSenders.length === 0 ? (
                    <div className="p-4 text-center text-slate-400 text-xs">
                      No blocked senders. You can block senders above.
                    </div>
                  ) : (
                    blockedSenders.map((email) => (
                      <div
                        key={email}
                        className="flex items-center justify-between p-2.5 text-xs hover:bg-slate-50 transition-colors"
                      >
                        <span className="font-mono text-slate-700 font-medium">{email}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleUnblock(email)}
                          className="h-7 px-2 text-rose-600 hover:text-rose-800 hover:bg-rose-50 text-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1" />
                          Unblock
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Filtering Rules Section */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-slate-900 text-xs">Email Filter Rules</h4>
                  <p className="text-[11px] text-slate-500">
                    Automatically label, star, or archive incoming emails matching conditions.
                  </p>
                </div>
                {onOpenRules && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenRules();
                    }}
                    className="h-8 text-xs font-semibold border-slate-300 text-slate-700 hover:bg-slate-100"
                  >
                    Open Rule Builder
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="h-8 text-xs text-slate-600 hover:text-slate-900"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleSaveAll}
            disabled={isSaving}
            className="h-8 px-6 text-xs bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg shadow-xs"
          >
            {isSaving ? 'Saving...' : 'Save Changes'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
