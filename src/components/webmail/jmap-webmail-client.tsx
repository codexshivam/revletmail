"use client";

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useRevletMail } from '@/context/revlet-mail-context';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { StalwartAdminService } from '@/services/stalwart-admin';
import { JmapEmail, JmapFolderRole } from '@/types/schema';
import {
  Search,
  Plus,
  Inbox,
  Star,
  Send,
  FileEdit,
  AlertOctagon,
  Trash2,
  Archive,
  AtSign,
  Users,
  Settings,
  ShieldCheck,
  Clock,
  Paperclip,
  Reply,
  MailOpen,
  Mail,
  SlidersHorizontal,
  Sparkles,
  HardDrive,
  ArrowUpRight,
  X,
  Download,
  Zap,
  Building2,
  LogOut,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { FloatingComposeModal } from './floating-compose-modal';
import { IdentitiesSettingsModal } from './identities-settings-modal';

export function JmapWebmailClient({
  onSwitchToAdmin,
}: {
  onSwitchToAdmin?: () => void;
}) {
  const {
    currentUser,
    logout,
    organizations,
    activeOrg,
    setActiveOrgId,
    orgMailboxes,
    activeMailbox,
    setActiveMailboxId,
    activeMailboxAliases,
    activeMailboxGroups,
    sortedJmapIdentities,
    activeMailboxEmails,
    toggleEmailStar,
    toggleEmailRead,
    moveEmailToFolder,
    batchActionEmails,
    openComposeNew,
    openSmartReply,
    simulateInboundEmail,
  } = useRevletMail();
  const { toast } = useToast();

  const [activeFolder, setActiveFolder] = useState<JmapFolderRole | 'starred'>('inbox');
  const [selectedAliasFilter, setSelectedAliasFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [isIdentitiesModalOpen, setIsIdentitiesModalOpen] = useState(false);
  const [isInboundSimOpen, setIsInboundSimOpen] = useState(false);

  // Inbound Simulator Form
  const [simFromName, setSimFromName] = useState('External Partner');
  const [simFromEmail, setSimFromEmail] = useState('partner@global-edu.org');
  const [simToRecipient, setSimToRecipient] = useState(
    activeMailbox?.primary_email || activeMailboxAliases[0]?.alias_email || 'user@revlet.me'
  );

  useEffect(() => {
    if (activeMailbox?.primary_email) {
      setSimToRecipient(activeMailbox.primary_email);
    }
  }, [activeMailbox?.primary_email]);
  const [simSubject, setSimSubject] = useState(
    'Partnership Proposal for Spring 2027 Cohort'
  );
  const [simBody, setSimBody] = useState(
    'Hello Team,\n\nTesting multi-level inbound routing (1-to-1 alias, 1-to-Many group list, username+tag@ subaddressing, or @domain catch-all).'
  );

  // Parse search query (supports `from:`, `to:`, `subject:`, `has:attachment`, and free text)
  const filteredEmails = useMemo(() => {
    return activeMailboxEmails.filter((email) => {
      // Folder / Starred filter
      if (activeFolder === 'starred') {
        if (!email.isFlagged || email.folder === 'trash') return false;
      } else if (email.folder !== activeFolder) {
        return false;
      }

      // Alias View Filter (PRD 5.2.1 & 5.2.2)
      if (selectedAliasFilter) {
        const targetLower = selectedAliasFilter.toLowerCase();
        const deliveredMatch = email.deliveredTo.toLowerCase().includes(targetLower);
        const toMatch = email.to.some((t) =>
          t.email.toLowerCase().includes(targetLower)
        );
        const fromMatch = email.from.email.toLowerCase() === targetLower;
        if (!deliveredMatch && !toMatch && !fromMatch) return false;
      }

      // Search bar operators (`from:`, `to:`, `subject:`, `has:attachment`)
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;

      const tokens = q.split(/\s+/);
      for (const token of tokens) {
        if (token.startsWith('from:')) {
          const val = token.slice(5);
          if (
            !email.from.email.toLowerCase().includes(val) &&
            !email.from.name.toLowerCase().includes(val)
          ) {
            return false;
          }
        } else if (token.startsWith('to:')) {
          const val = token.slice(3);
          const inTo = email.to.some((t) => t.email.toLowerCase().includes(val));
          const inDeliv = email.deliveredTo.toLowerCase().includes(val);
          if (!inTo && !inDeliv) return false;
        } else if (token.startsWith('subject:')) {
          const val = token.slice(8);
          if (!email.subject.toLowerCase().includes(val)) return false;
        } else if (token === 'has:attachment') {
          if (!email.hasAttachment) return false;
        } else {
          const matchesAny =
            email.subject.toLowerCase().includes(token) ||
            email.snippet.toLowerCase().includes(token) ||
            email.from.name.toLowerCase().includes(token) ||
            email.from.email.toLowerCase().includes(token) ||
            email.deliveredTo.toLowerCase().includes(token);
          if (!matchesAny) return false;
        }
      }

      return true;
    });
  }, [activeMailboxEmails, activeFolder, selectedAliasFilter, searchQuery]);

  // Keep selected email in sync
  const selectedEmail: JmapEmail | null = useMemo(() => {
    if (!filteredEmails.length) return null;
    if (selectedEmailId) {
      const found = filteredEmails.find((e) => e.id === selectedEmailId);
      if (found) return found;
    }
    return filteredEmails[0];
  }, [filteredEmails, selectedEmailId]);

  // Matched Reply-From Identity for the currently open conversation (PRD 5.2.3)
  const matchedReplyIdentity = useMemo(() => {
    if (!selectedEmail || !sortedJmapIdentities.length) return null;
    return StalwartAdminService.matchReplyFromIdentity(
      sortedJmapIdentities,
      selectedEmail.deliveredTo,
      selectedEmail.to
    );
  }, [selectedEmail, sortedJmapIdentities]);

  // Keyboard shortcuts (`e` archive, `#` delete, `s` star, `c` compose, `r` smart reply)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'c') {
        e.preventDefault();
        openComposeNew();
      } else if (e.key === 'e' && selectedEmail) {
        e.preventDefault();
        moveEmailToFolder(selectedEmail.id, 'archive');
        toast({ title: 'Conversation Archived (JMAP Email/set)' });
      } else if (e.key === '#' && selectedEmail) {
        e.preventDefault();
        moveEmailToFolder(selectedEmail.id, 'trash');
        toast({ title: 'Moved to Trash (JMAP Email/set)' });
      } else if (e.key === 's' && selectedEmail) {
        e.preventDefault();
        toggleEmailStar(selectedEmail.id);
      } else if (e.key === 'r' && selectedEmail) {
        e.preventDefault();
        openSmartReply(selectedEmail);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectedEmail, openComposeNew, moveEmailToFolder, toggleEmailStar, openSmartReply, toast]);

  const folderCounts = useMemo(() => {
    const inboxUnread = activeMailboxEmails.filter(
      (e) => e.folder === 'inbox' && e.isUnread
    ).length;
    const starredCount = activeMailboxEmails.filter(
      (e) => e.isFlagged && e.folder !== 'trash'
    ).length;
    const sentCount = activeMailboxEmails.filter((e) => e.folder === 'sent').length;
    const draftsCount = activeMailboxEmails.filter((e) => e.folder === 'drafts').length;
    const spamCount = activeMailboxEmails.filter((e) => e.folder === 'spam').length;
    const trashCount = activeMailboxEmails.filter((e) => e.folder === 'trash').length;
    return { inboxUnread, starredCount, sentCount, draftsCount, spamCount, trashCount };
  }, [activeMailboxEmails]);

  const toggleSelectRow = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatch = (action: 'archive' | 'delete' | 'read' | 'unread' | 'star') => {
    const ids = Array.from(checkedIds);
    if (!ids.length) return;
    batchActionEmails(ids, action);
    setCheckedIds(new Set());
    toast({
      title: `JMAP Batch Update (${ids.length} messages)`,
      description: `Applied "${action}" optimistically via Stalwart JMAP Email/set.`,
    });
  };

  const handleTriggerInboundSimulation = () => {
    const res = simulateInboundEmail({
      fromName: simFromName,
      fromEmail: simFromEmail,
      toRecipient: simToRecipient,
      subject: simSubject,
      bodyText: simBody,
    });
    toast({
      title: res.ok ? 'Inbound Message Routed via Stalwart' : 'SMTP 550 Rejected',
      description: res.routedDescription,
      variant: res.ok ? 'default' : 'destructive',
    });
    if (res.ok) {
      setIsInboundSimOpen(false);
    }
  };

  const storageUsedMb = (activeOrg.storage_used_bytes / (1024 * 1024)).toFixed(0);
  const storageQuotaGb = (activeOrg.storage_quota_bytes / (1024 * 1024 * 1024)).toFixed(1);
  const storagePercent = Math.min(
    100,
    Math.round((activeOrg.storage_used_bytes / activeOrg.storage_quota_bytes) * 100)
  );

  const isExpiredMoreThan21Days = (iso: string) => {
    const ageDays = (Date.now() - new Date(iso).getTime()) / (1000 * 3600 * 24);
    return ageDays > 21;
  };

  return (
    <div className="h-screen w-full flex bg-white overflow-hidden select-none">
      {/* 1. LEFT NAVIGATION RAIL (256px expanded, Revlet recursive-sidebar style) */}
      <aside className="w-64 bg-slate-50 border-r border-slate-200 flex flex-col shrink-0 h-screen">
        {/* Brand Lockup + Primary Compose Button */}
        <div className="p-4 pb-3 border-b border-slate-200/80 space-y-3.5 shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-base tracking-tight text-slate-900">
                Revlet
              </span>
              <span className="text-[11px] font-medium tracking-wide uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200/80">
                Mail
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsIdentitiesModalOpen(true)}
              className="h-7 w-7 text-slate-500 hover:text-slate-900 hover:bg-slate-200/60"
              title="Aliases & JMAP Identities Settings"
            >
              <Settings className="w-3.5 h-3.5" />
            </Button>
          </div>

          <Button
            onClick={() => openComposeNew()}
            className="w-full h-10 bg-slate-900 hover:bg-black text-white font-bold text-xs gap-2 shadow-sm rounded-lg"
          >
            <Plus className="w-4 h-4" />
            <span>Compose</span>
            <kbd className="ml-auto text-[10px] font-mono bg-white/15 px-1.5 py-0.5 rounded text-slate-200">
              C
            </kbd>
          </Button>
        </div>

        {/* Scrollable Folders & Smart "Aliases / Views" Section (PRD 5.2.2) */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-3 py-3 space-y-5">
          {/* Core System Folders */}
          <div className="space-y-0.5">
            <div className="px-2.5 pb-1.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
              Mailboxes
            </div>
            {(
              [
                {
                  id: 'inbox',
                  label: 'Inbox',
                  icon: Inbox,
                  count: folderCounts.inboxUnread,
                  highlightCount: true,
                },
                {
                  id: 'starred',
                  label: 'Starred',
                  icon: Star,
                  count: folderCounts.starredCount,
                  highlightCount: false,
                },
                {
                  id: 'sent',
                  label: 'Sent',
                  icon: Send,
                  count: folderCounts.sentCount,
                  highlightCount: false,
                },
                {
                  id: 'drafts',
                  label: 'Drafts',
                  icon: FileEdit,
                  count: folderCounts.draftsCount,
                  highlightCount: false,
                },
                {
                  id: 'archive',
                  label: 'Archive',
                  icon: Archive,
                  count: 0,
                  highlightCount: false,
                },
                {
                  id: 'spam',
                  label: 'Spam',
                  icon: AlertOctagon,
                  count: folderCounts.spamCount,
                  highlightCount: false,
                },
                {
                  id: 'trash',
                  label: 'Trash',
                  icon: Trash2,
                  count: folderCounts.trashCount,
                  highlightCount: false,
                },
              ] as const
            ).map((folder) => {
              const isActive =
                activeFolder === folder.id && !selectedAliasFilter;
              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => {
                    setActiveFolder(folder.id);
                    setSelectedAliasFilter(null);
                  }}
                  className={cn(
                    'w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all group',
                    isActive
                      ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  )}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <folder.icon
                      className={cn(
                        'w-3.5 h-3.5 shrink-0',
                        isActive
                          ? 'text-slate-900'
                          : 'text-slate-400 group-hover:text-slate-600'
                      )}
                    />
                    <span className="truncate">{folder.label}</span>
                  </div>
                  {folder.count > 0 && (
                    <span
                      className={cn(
                        'text-[10px] font-mono px-1.5 py-0.2 rounded',
                        folder.highlightCount
                          ? 'bg-blue-600 text-white font-bold'
                          : 'text-slate-500 bg-slate-200/70'
                      )}
                    >
                      {folder.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Smart Section: 1-to-1 Aliases / Views (PRD 5.2.2) */}
          <div className="space-y-1">
            <div className="px-2.5 flex items-center justify-between">
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                Aliases / Views (1-to-1)
              </span>
              <button
                type="button"
                onClick={() => setIsIdentitiesModalOpen(true)}
                className="text-[10px] font-semibold text-blue-600 hover:underline"
              >
                Edit
              </button>
            </div>

            {activeMailboxAliases.length === 0 ? (
              <p className="px-2.5 py-1 text-[11px] text-slate-400">
                No 1-to-1 aliases assigned
              </p>
            ) : (
              activeMailboxAliases.map((alias) => {
                const isSelected = selectedAliasFilter === alias.alias_email;
                const count = activeMailboxEmails.filter(
                  (e) =>
                    e.deliveredTo.toLowerCase() ===
                      alias.alias_email.toLowerCase() && e.folder !== 'trash'
                ).length;

                return (
                  <button
                    key={alias.id}
                    type="button"
                    onClick={() => {
                      setActiveFolder('inbox');
                      setSelectedAliasFilter(
                        isSelected ? null : alias.alias_email
                      );
                    }}
                    className={cn(
                      'w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-all group',
                      isSelected
                        ? 'bg-blue-50 text-blue-900 border border-blue-200 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <AtSign
                        className={cn(
                          'w-3.5 h-3.5 shrink-0',
                          isSelected ? 'text-blue-600' : 'text-slate-400'
                        )}
                      />
                      <span className="font-mono text-[11px] truncate">
                        {alias.alias_email.split('@')[0]}@
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400">
                      {count}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {/* Smart Section: 1-to-Many Group Mailing Lists */}
          <div className="space-y-1">
            <div className="px-2.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
              Group Lists (1-to-Many)
            </div>
            {activeMailboxGroups.map((grp) => {
              const isSelected = selectedAliasFilter === grp.group_email;
              return (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => {
                    setActiveFolder('inbox');
                    setSelectedAliasFilter(isSelected ? null : grp.group_email);
                  }}
                  className={cn(
                    'w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-all group',
                    isSelected
                      ? 'bg-emerald-50 text-emerald-900 border border-emerald-200 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Users
                      className={cn(
                        'w-3.5 h-3.5 shrink-0',
                        isSelected ? 'text-emerald-600' : 'text-slate-400'
                      )}
                    />
                    <span className="font-mono text-[11px] truncate">
                      {grp.group_email.split('@')[0]}@
                    </span>
                  </div>
                  <Badge
                    variant="outline"
                    className="text-[9px] px-1 py-0 h-4 bg-white border-slate-200 text-slate-500"
                  >
                    {grp.member_emails.length}m
                  </Badge>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom Storage Bar & JMAP Identities Trigger (PRD 5.2.2) */}
        <div className="p-3.5 border-t border-slate-200 bg-slate-50 space-y-3 shrink-0">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                <HardDrive className="w-3 h-3 text-slate-400" />
                <span>Cloudflare R2 Pool</span>
              </span>
              <span className="font-mono text-slate-500">
                {storageUsedMb} MB / {storageQuotaGb} GB
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-slate-900 rounded-full transition-all"
                style={{ width: `${Math.max(6, storagePercent)}%` }}
              />
            </div>
            <p className="text-[10px] text-slate-400">
              SHA-256 content-addressable + LZ4 compression
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsIdentitiesModalOpen(true)}
            className="w-full h-8 text-xs font-semibold border-slate-200 bg-white hover:bg-slate-100 text-slate-700 justify-between"
          >
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
              <span>Aliases &amp; Identities</span>
            </span>
            <Badge
              variant="secondary"
              className="text-[10px] px-1.5 py-0 bg-slate-100 text-slate-700"
            >
              {sortedJmapIdentities.length}
            </Badge>
          </Button>
        </div>
      </aside>

      {/* 2. MAIN WORKSPACE: TOP SEARCH BAR + SPLIT THREAD LIST & CONVERSATION READER */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden bg-white">
        {/* TOP SEARCH & FILTER BAR (56px height, PRD 5.2.1) */}
        <header className="h-14 border-b border-slate-200 bg-white px-4 flex items-center justify-between gap-3 shrink-0">
          {/* Instant Search Input + Quick Alias Filter Chips */}
          <div className="flex items-center gap-2 flex-1 max-w-3xl">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search mail (from:, to:admissions@, subject:, has:attachment)..."
                className="w-full h-9 pl-8 pr-8 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Quick Alias Filter Chips in Top Bar */}
            <div className="hidden xl:flex items-center gap-1.5 overflow-x-auto">
              {activeMailboxAliases.slice(0, 3).map((alias) => {
                const isSelected = selectedAliasFilter === alias.alias_email;
                return (
                  <button
                    key={alias.id}
                    type="button"
                    onClick={() =>
                      setSelectedAliasFilter(
                        isSelected ? null : alias.alias_email
                      )
                    }
                    className={cn(
                      'px-2.5 py-1 rounded-full text-[11px] font-mono font-medium border transition-all shrink-0',
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    )}
                  >
                    To: {alias.alias_email.split('@')[0]}@
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Status Badges & Account Switcher (PRD 5.2.1) */}
          <div className="flex items-center gap-2 shrink-0">
            {/* 21-Day Ephemeral Inbox Policy Badge */}
            {activeOrg.retention_policy === 'EPHEMERAL_21D' ? (
              <div
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200/90 text-amber-900 text-[11px] font-semibold"
                title="Unstarred emails older than 21 days are automatically purged nightly at 02:00 UTC via Stalwart JMAP."
              >
                <Clock className="w-3 h-3 text-amber-600" />
                <span>21-Day Ephemeral Inbox</span>
              </div>
            ) : (
              <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                <span>Permanent Retention</span>
              </div>
            )}

            {/* Simulate Inbound Delivery Button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsInboundSimOpen(true)}
              className="h-8 text-xs font-semibold border-slate-200 bg-white hover:bg-slate-50 text-slate-700 gap-1.5"
            >
              <Zap className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden md:inline">Simulate Inbound</span>
            </Button>

            {/* Organization Badge */}
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium border border-slate-200/80">
              <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="truncate max-w-[140px]">{activeOrg.name}</span>
            </div>

            {/* Authenticated Account Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center gap-2 text-xs font-medium text-slate-800 transition-colors shadow-xs"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 shrink-0" />
                  <span className="font-mono text-xs truncate max-w-[170px]">
                    {activeMailbox?.primary_email}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-64 p-1.5 bg-white border border-slate-200 rounded-xl shadow-lg"
              >
                <div className="p-2.5 border-b border-slate-100 space-y-1">
                  <div className="text-xs font-semibold text-slate-900 truncate">
                    {activeMailbox?.display_name || 'Mailbox User'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    {activeMailbox?.primary_email}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {activeOrg.name} · Unit: {currentUser?.orgUnitPath || '/'}
                  </div>
                </div>

                {activeMailboxAliases.length > 0 && (
                  <div className="p-2 border-b border-slate-100 space-y-1">
                    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider px-1">
                      Send-As Aliases ({activeMailboxAliases.length})
                    </div>
                    <div className="space-y-0.5 max-h-28 overflow-y-auto">
                      {activeMailboxAliases.map((a) => (
                        <div
                          key={a.id}
                          className="text-[11px] font-mono text-slate-600 px-1 py-0.5 rounded hover:bg-slate-50 truncate"
                        >
                          {a.alias_email}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <DropdownMenuItem
                  onSelect={() => setIsIdentitiesModalOpen(true)}
                  className="text-xs gap-2 py-2 cursor-pointer rounded-lg text-slate-700"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                  <span>Aliases &amp; Identities</span>
                </DropdownMenuItem>

                <a
                  href="https://app.revlet.me/services/email"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-2 py-2 text-xs text-slate-700 hover:bg-slate-100 hover:text-slate-900 cursor-pointer rounded-lg transition-colors"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                  <span>Revlet Admin Center</span>
                </a>

                <DropdownMenuSeparator />

                <DropdownMenuItem
                  onSelect={() => logout()}
                  className="text-xs text-rose-600 focus:text-rose-700 gap-2 py-2 cursor-pointer rounded-lg"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* SUB-TOOLBAR: Batch Actions & Active Filter Pill */}
        <div className="h-10 border-b border-slate-200 bg-[#F8FAFC] px-4 flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-3">
            {checkedIds.size > 0 ? (
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-700 mr-1">
                  {checkedIds.size} selected
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleBatch('archive')}
                  className="h-7 px-2.5 text-[11px] bg-white border-slate-200 gap-1"
                >
                  <Archive className="w-3 h-3" />
                  Archive (E)
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleBatch('delete')}
                  className="h-7 px-2.5 text-[11px] bg-white border-slate-200 text-red-600 hover:text-red-700 gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  Delete (#)
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleBatch('read')}
                  className="h-7 px-2.5 text-[11px] bg-white border-slate-200 gap-1"
                >
                  <MailOpen className="w-3 h-3" />
                  Mark Read
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-slate-600">
                <span className="font-headline font-bold text-slate-900 capitalize">
                  {activeFolder}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-[11px] text-slate-500">
                  {filteredEmails.length} conversation
                  {filteredEmails.length === 1 ? '' : 's'}
                </span>
                {selectedAliasFilter && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-mono font-semibold">
                    <span>Delivered-To: {selectedAliasFilter}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedAliasFilter(null)}
                      className="hover:text-blue-950"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="hidden md:flex items-center gap-3 text-[11px] text-slate-400">
            <span>
              Shortcuts: <kbd className="font-mono text-slate-600">C</kbd> Compose ·{' '}
              <kbd className="font-mono text-slate-600">R</kbd> Smart Reply ·{' '}
              <kbd className="font-mono text-slate-600">E</kbd> Archive ·{' '}
              <kbd className="font-mono text-slate-600">S</kbd> Star ·{' '}
              <kbd className="font-mono text-slate-600">#</kbd> Trash
            </span>
          </div>
        </div>

        {/* 3. SPLIT PANE: COMPACT THREAD LIST + CONVERSATION READER */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
          {/* Left Pane: High-Density Thread List (PRD 5.2.3) */}
          <div className="lg:col-span-5 xl:col-span-5 border-r border-slate-200 overflow-y-auto custom-scrollbar divide-y divide-slate-200/70 bg-white">
            {filteredEmails.length === 0 ? (
              <div className="py-24 px-6 text-center space-y-2">
                <Mail className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="font-headline font-bold text-sm text-slate-800">
                  No messages match this view
                </p>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                  Try clearing your search or alias filter chip, or click{' '}
                  <strong>Simulate Inbound</strong> to test alias delivery.
                </p>
              </div>
            ) : (
              filteredEmails.map((email) => {
                const isSelected = selectedEmail?.id === email.id;
                const isChecked = checkedIds.has(email.id);
                const expiredUnstarred =
                  activeOrg.retention_policy === 'EPHEMERAL_21D' &&
                  isExpiredMoreThan21Days(email.receivedAt) &&
                  !email.isFlagged;

                return (
                  <div
                    key={email.id}
                    onClick={() => {
                      setSelectedEmailId(email.id);
                      if (email.isUnread) {
                        toggleEmailRead(email.id, true);
                      }
                    }}
                    className={cn(
                      'group px-3.5 py-2.5 flex items-start gap-2.5 cursor-pointer transition-colors relative',
                      isSelected
                        ? 'bg-blue-50/60 border-l-2 border-l-blue-600'
                        : email.isUnread
                        ? 'bg-[#F8FAFC] hover:bg-slate-100/80'
                        : 'bg-white hover:bg-slate-50'
                    )}
                  >
                    <div
                      className="pt-0.5 flex items-center gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={() => toggleSelectRow(email.id)}
                        className="h-3.5 w-3.5"
                      />
                      <button
                        type="button"
                        onClick={() => toggleEmailStar(email.id)}
                        className="text-slate-300 hover:text-amber-500 transition-colors"
                        title={
                          email.isFlagged
                            ? 'Starred (Protected from 21-Day Ephemeral Purge)'
                            : 'Star message'
                        }
                      >
                        <Star
                          className={cn(
                            'w-3.5 h-3.5',
                            email.isFlagged && 'fill-amber-400 text-amber-500'
                          )}
                        />
                      </button>
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      {/* Row 1: Sender + Alias Pill Badge + Timestamp */}
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            'text-xs truncate',
                            email.isUnread
                              ? 'font-bold text-slate-900'
                              : 'font-medium text-slate-700'
                          )}
                        >
                          {email.from.name}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {email.hasAttachment && (
                            <Paperclip className="w-3 h-3 text-slate-400" />
                          )}
                          <span className="text-[10px] font-mono text-slate-400">
                            {new Date(email.receivedAt).toLocaleDateString(
                              undefined,
                              { month: 'short', day: 'numeric' }
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Row 2: Alias Pill Badge + Subject */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {email.aliasBadge && (
                          <span
                            className={cn(
                              'text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded border shrink-0',
                              email.aliasBadge.type === 'ALIAS_1TO1' &&
                                'bg-blue-50 text-blue-700 border-blue-200',
                              email.aliasBadge.type === 'GROUP_LIST' &&
                                'bg-emerald-50 text-emerald-700 border-emerald-200',
                              email.aliasBadge.type === 'PLUS_TAG' &&
                                'bg-purple-50 text-purple-700 border-purple-200',
                              email.aliasBadge.type === 'CATCH_ALL' &&
                                'bg-amber-50 text-amber-800 border-amber-200'
                            )}
                          >
                            [{email.aliasBadge.label}]
                          </span>
                        )}
                        {expiredUnstarred && (
                          <span className="text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded bg-red-50 text-red-700 border border-red-200 shrink-0">
                            &gt;21d Purge Queue
                          </span>
                        )}
                        <span
                          className={cn(
                            'text-xs truncate',
                            email.isUnread
                              ? 'font-semibold text-slate-900'
                              : 'font-medium text-slate-800'
                          )}
                        >
                          {email.subject}
                        </span>
                      </div>

                      {/* Row 3: Muted 1-line snippet */}
                      <p className="text-[11px] text-slate-500 truncate">
                        {email.snippet}
                      </p>
                    </div>

                    {/* Hover Quick Actions (Archive, Delete, Smart Reply) */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="hidden group-hover:flex items-center gap-1 bg-white/95 backdrop-blur-xs px-1.5 py-1 rounded-md border border-slate-200 shadow-xs absolute right-2 top-2"
                    >
                      <button
                        type="button"
                        onClick={() => openSmartReply(email)}
                        className="p-1 text-slate-500 hover:text-blue-600 rounded hover:bg-slate-100"
                        title="Smart Reply (auto-selects matching alias)"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveEmailToFolder(email.id, 'archive')}
                        className="p-1 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                        title="Archive (E)"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveEmailToFolder(email.id, 'trash')}
                        className="p-1 text-slate-500 hover:text-red-600 rounded hover:bg-slate-100"
                        title="Delete (#)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Right Pane: Split Conversation Reader (PRD 5.2.3) */}
          <div className="lg:col-span-7 xl:col-span-7 flex flex-col h-full overflow-y-auto custom-scrollbar bg-white">
            {!selectedEmail ? (
              <div className="flex-1 flex flex-col items-center justify-center p-12 text-center">
                <MailOpen className="w-10 h-10 text-slate-200 mb-3" />
                <p className="font-headline font-bold text-slate-800 text-sm">
                  Select a conversation to read
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Stalwart JMAP full-text search &amp; Cloudflare R2 blob streaming ready.
                </p>
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-between p-6 space-y-6">
                <div className="space-y-5">
                  {/* Message Header & Action Bar */}
                  <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {selectedEmail.aliasBadge && (
                          <Badge
                            variant="outline"
                            className="font-mono text-[11px] bg-blue-50 text-blue-700 border-blue-200"
                          >
                            [{selectedEmail.aliasBadge.label}]
                          </Badge>
                        )}
                        {selectedEmail.isFlagged && (
                          <Badge
                            variant="outline"
                            className="text-[11px] bg-amber-50 text-amber-800 border-amber-200"
                          >
                            Starred · Protected from 21d Purge
                          </Badge>
                        )}
                      </div>
                      <h1 className="font-headline font-bold text-lg sm:text-xl text-slate-900 leading-snug">
                        {selectedEmail.subject}
                      </h1>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        onClick={() => openSmartReply(selectedEmail)}
                        className="h-8 px-3 bg-slate-900 hover:bg-black text-white font-bold text-xs gap-1.5"
                      >
                        <Reply className="w-3.5 h-3.5" />
                        <span>Reply</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => toggleEmailStar(selectedEmail.id)}
                        className="h-8 w-8 border-slate-200"
                        title="Toggle Star (S)"
                      >
                        <Star
                          className={cn(
                            'w-3.5 h-3.5',
                            selectedEmail.isFlagged
                              ? 'fill-amber-400 text-amber-500'
                              : 'text-slate-500'
                          )}
                        />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => moveEmailToFolder(selectedEmail.id, 'archive')}
                        className="h-8 w-8 border-slate-200"
                        title="Archive (E)"
                      >
                        <Archive className="w-3.5 h-3.5 text-slate-600" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => moveEmailToFolder(selectedEmail.id, 'trash')}
                        className="h-8 w-8 border-slate-200 hover:text-red-600"
                        title="Delete (#)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Envelope Metadata Card */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">
                          {selectedEmail.from.name}
                        </span>
                        <span className="font-mono text-slate-500">
                          &lt;{selectedEmail.from.email}&gt;
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 flex-wrap">
                        <span>
                          Delivered-To:{' '}
                          <code className="font-mono font-semibold text-slate-800">
                            {selectedEmail.deliveredTo}
                          </code>
                        </span>
                        <span>·</span>
                        <span>
                          {new Date(selectedEmail.receivedAt).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-mono font-semibold">
                        <ShieldCheck className="w-3 h-3" />
                        DKIM: {selectedEmail.headers?.dkimResult || 'PASS'}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-mono font-semibold">
                        SPF: {selectedEmail.headers?.spfResult || 'PASS'}
                      </span>
                    </div>
                  </div>

                  {/* Email Body Content */}
                  <div
                    className="prose prose-slate max-w-none text-sm text-slate-800 leading-relaxed space-y-3 py-2 select-text"
                    dangerouslySetInnerHTML={{ __html: selectedEmail.bodyHtml }}
                  />

                  {/* Cloudflare R2 Attachments */}
                  {selectedEmail.attachments.length > 0 && (
                    <div className="pt-4 border-t border-slate-200 space-y-2">
                      <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Attachments ({selectedEmail.attachments.length}) · Stored in Cloudflare R2
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {selectedEmail.attachments.map((att) => (
                          <div
                            key={att.blobId}
                            className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {att.name}
                              </p>
                              <p className="text-[10px] font-mono text-slate-500 truncate">
                                {(att.size / 1024).toFixed(0)} KB · Blob {att.blobId}
                              </p>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                toast({
                                  title: 'Streaming Blob from Cloudflare R2',
                                  description: `GET /jmap/download/${activeMailbox.id}/${att.blobId}/${att.name}`,
                                })
                              }
                              className="h-7 px-2.5 text-[11px] bg-white border-slate-200 gap-1 shrink-0"
                            >
                              <Download className="w-3 h-3" />
                              <span>Download</span>
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Smart Reply-From Footer Box (PRD 5.2.3 Critical Alias UX) */}
                {matchedReplyIdentity && (
                  <div className="pt-4 border-t border-slate-200">
                    <div className="p-4 rounded-xl border border-slate-200 bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                          <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                          <span>
                            Smart Reply-From Matching Ready
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">
                          Replying will automatically pre-select{' '}
                          <span className="font-semibold text-slate-900">
                            {matchedReplyIdentity.name}
                          </span>{' '}
                          <code className="font-mono text-blue-700 font-semibold">
                            &lt;{matchedReplyIdentity.email}&gt;
                          </code>{' '}
                          {!matchedReplyIdentity.isPrimary
                            ? '(matched from Delivered-To alias)'
                            : '(Primary Identity)'}
                        </p>
                      </div>
                      <Button
                        onClick={() => openSmartReply(selectedEmail)}
                        className="bg-slate-900 hover:bg-black text-white font-bold text-xs h-9 px-4 gap-2 shrink-0"
                      >
                        <Reply className="w-3.5 h-3.5" />
                        <span>Reply as {matchedReplyIdentity.email.split('@')[0]}@</span>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* FLOATING COMPOSE MODAL (PRD 5.2.4) */}
      <FloatingComposeModal />

      {/* USER SETTINGS: ALIASES & JMAP IDENTITIES MODAL (PRD 5.2.5) */}
      <IdentitiesSettingsModal
        open={isIdentitiesModalOpen}
        onOpenChange={setIsIdentitiesModalOpen}
      />

      {/* INBOUND ROUTING SIMULATOR MODAL (Test 1-to-1 Alias, 1-to-Many List, +Tag, Catch-All) */}
      <Dialog open={isInboundSimOpen} onOpenChange={setIsInboundSimOpen}>
        <DialogContent className="max-w-lg bg-white border-slate-200">
          <DialogHeader>
            <DialogTitle className="font-headline font-bold text-slate-900">
              Simulate Inbound Stalwart MX Delivery
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Test how Stalwart routes incoming mail addressed to a 1-to-1 Alias, a 1-to-Many Group
              Distribution List, a <code className="font-mono">username+tag@</code> Plus-Address, or
              an unmatched <code className="font-mono">@domain</code> Catch-All address.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">External Sender Name</Label>
                <Input
                  value={simFromName}
                  onChange={(e) => setSimFromName(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">External Sender Email</Label>
                <Input
                  value={simFromEmail}
                  onChange={(e) => setSimFromEmail(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">
                Target Recipient Address (Click a preset below or type any address)
              </Label>
              <Input
                value={simToRecipient}
                onChange={(e) => setSimToRecipient(e.target.value)}
                className="h-8 text-xs font-mono"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  { label: '1-to-1 Alias', addr: 'admissions@apex.edu.np' },
                  { label: '1-to-Many List', addr: 'faculty@apex.edu.np' },
                  { label: 'Plus-Tag (+urgent)', addr: 'shivam+urgent@apex.edu.np' },
                  { label: 'Domain Catch-All', addr: 'unmatched-desk@apex.edu.np' },
                ].map((preset) => (
                  <button
                    key={preset.addr}
                    type="button"
                    onClick={() => setSimToRecipient(preset.addr)}
                    className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200"
                  >
                    {preset.label}: {preset.addr}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Subject</Label>
              <Input
                value={simSubject}
                onChange={(e) => setSimSubject(e.target.value)}
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Message Body</Label>
              <Textarea
                value={simBody}
                onChange={(e) => setSimBody(e.target.value)}
                rows={3}
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsInboundSimOpen(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleTriggerInboundSimulation}
              className="bg-slate-900 hover:bg-black text-white font-bold text-xs"
            >
              Deliver Inbound Message
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
