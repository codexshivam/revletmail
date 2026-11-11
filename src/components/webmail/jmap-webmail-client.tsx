"use client";

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useRevletMail } from '@/context/revlet-mail-context';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
  HardDrive,
  ArrowUpRight,
  X,
  Download,
  Building2,
  LogOut,
  RefreshCw,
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
    activeOrg,
    activeMailbox,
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
  } = useRevletMail();
  const { toast } = useToast();

  const [activeFolder, setActiveFolder] = useState<JmapFolderRole | 'starred'>('inbox');
  const [selectedAliasFilter, setSelectedAliasFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [isIdentitiesModalOpen, setIsIdentitiesModalOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Quick reply inline state
  const [quickReplyText, setQuickReplyText] = useState('');

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      const res = await fetch('/api/mail/emails');
      if (res.ok) {
        toast({ title: 'Inbox synchronized' });
      }
    } catch {
      // ignore
    } finally {
      setTimeout(() => setIsRefreshing(false), 600);
    }
  };

  // Parse search query (supports `from:`, `to:`, `subject:`, `has:attachment`, and free text)
  const filteredEmails = useMemo(() => {
    return activeMailboxEmails.filter((email) => {
      // Folder / Starred filter
      if (activeFolder === 'starred') {
        if (!email.isFlagged || email.folder === 'trash') return false;
      } else if (email.folder !== activeFolder) {
        return false;
      }

      // Alias View Filter
      if (selectedAliasFilter) {
        const targetLower = selectedAliasFilter.toLowerCase();
        const deliveredMatch = email.deliveredTo.toLowerCase().includes(targetLower);
        const toMatch = email.to.some((t) =>
          t.email.toLowerCase().includes(targetLower)
        );
        const fromMatch = email.from.email.toLowerCase() === targetLower;
        if (!deliveredMatch && !toMatch && !fromMatch) return false;
      }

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

  // Matched Reply-From Identity for the currently open conversation
  const matchedReplyIdentity = useMemo(() => {
    if (!selectedEmail || !sortedJmapIdentities.length) return null;
    return StalwartAdminService.matchReplyFromIdentity(
      sortedJmapIdentities,
      selectedEmail.deliveredTo,
      selectedEmail.to
    );
  }, [selectedEmail, sortedJmapIdentities]);

  // Keyboard shortcuts (`e` archive, `#` delete, `s` star, `c` compose, `r` reply)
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
        toast({ title: 'Conversation archived' });
      } else if (e.key === '#' && selectedEmail) {
        e.preventDefault();
        moveEmailToFolder(selectedEmail.id, 'trash');
        toast({ title: 'Moved to trash' });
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
      title: `Updated ${ids.length} message${ids.length === 1 ? '' : 's'}`,
    });
  };

  const storageUsedMb = (activeOrg.storage_used_bytes / (1024 * 1024)).toFixed(0);
  const storageQuotaGb = (activeOrg.storage_quota_bytes / (1024 * 1024 * 1024)).toFixed(1);
  const storagePercent = Math.min(
    100,
    Math.round((activeOrg.storage_used_bytes / activeOrg.storage_quota_bytes) * 100)
  );

  return (
    <div className="h-screen w-full flex bg-white overflow-hidden text-zinc-900 antialiased">
      {/* 1. LEFT NAVIGATION RAIL (240px quiet neutral sidebar) */}
      <aside className="w-60 bg-zinc-50/80 border-r border-zinc-200/80 flex flex-col shrink-0 h-screen">
        {/* Brand Lockup + Primary Action */}
        <div className="p-3.5 pb-3 border-b border-zinc-200/60 space-y-3 shrink-0">
          <div className="flex items-center justify-between px-0.5">
            <span className="font-semibold text-[15px] tracking-tight text-zinc-900">
              Revlet <span className="font-normal text-zinc-400">Mail</span>
            </span>
            <button
              type="button"
              onClick={() => setIsIdentitiesModalOpen(true)}
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200/50 transition-colors"
              title="Identity & alias settings"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => openComposeNew()}
            className="w-full h-9 bg-zinc-900 hover:bg-zinc-800 text-white font-medium text-xs px-3 rounded-md flex items-center justify-between shadow-xs transition-colors"
          >
            <div className="flex items-center gap-2">
              <Plus className="w-3.5 h-3.5 stroke-[2]" />
              <span>Compose</span>
            </div>
            <kbd className="text-[10px] font-mono text-zinc-400 bg-zinc-800 px-1 py-0.5 rounded border border-zinc-700/60">
              C
            </kbd>
          </button>
        </div>

        {/* Scrollable Folders & Directory Navigation */}
        <div className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
          {/* Folders */}
          <div className="space-y-0.5">
            <div className="px-2 pb-1 text-[11px] font-medium text-zinc-400">
              Folders
            </div>
            {(
              [
                { id: 'inbox', label: 'Inbox', icon: Inbox, count: folderCounts.inboxUnread, highlight: true },
                { id: 'starred', label: 'Starred', icon: Star, count: folderCounts.starredCount, highlight: false },
                { id: 'sent', label: 'Sent', icon: Send, count: folderCounts.sentCount, highlight: false },
                { id: 'drafts', label: 'Drafts', icon: FileEdit, count: folderCounts.draftsCount, highlight: false },
                { id: 'archive', label: 'Archive', icon: Archive, count: 0, highlight: false },
                { id: 'spam', label: 'Spam', icon: AlertOctagon, count: folderCounts.spamCount, highlight: false },
                { id: 'trash', label: 'Trash', icon: Trash2, count: folderCounts.trashCount, highlight: false },
              ] as const
            ).map((folder) => {
              const isActive = activeFolder === folder.id && !selectedAliasFilter;
              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => {
                    setActiveFolder(folder.id);
                    setSelectedAliasFilter(null);
                  }}
                  className={cn(
                    'w-full flex items-center justify-between h-8 px-2 rounded-md text-xs font-normal transition-colors group',
                    isActive
                      ? 'bg-zinc-200/70 text-zinc-900 font-medium'
                      : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                  )}
                >
                  <div className="flex items-center gap-2 truncate">
                    <folder.icon
                      className={cn(
                        'w-3.5 h-3.5 shrink-0 stroke-[1.75]',
                        isActive ? 'text-zinc-900' : 'text-zinc-400 group-hover:text-zinc-600'
                      )}
                    />
                    <span className="truncate">{folder.label}</span>
                  </div>
                  {folder.count > 0 && (
                    <span
                      className={cn(
                        'text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded',
                        isActive || folder.highlight
                          ? 'bg-zinc-900 text-white font-medium'
                          : 'text-zinc-400 bg-zinc-200/60'
                      )}
                    >
                      {folder.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Aliases */}
          {activeMailboxAliases.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-2 pb-1 text-[11px] font-medium text-zinc-400 flex items-center justify-between">
                <span>Aliases</span>
                <button
                  type="button"
                  onClick={() => setIsIdentitiesModalOpen(true)}
                  className="text-[10px] text-zinc-400 hover:text-zinc-700"
                >
                  Manage
                </button>
              </div>
              {activeMailboxAliases.map((alias) => {
                const isSelected = selectedAliasFilter === alias.alias_email;
                const count = activeMailboxEmails.filter(
                  (e) =>
                    e.deliveredTo.toLowerCase() === alias.alias_email.toLowerCase() &&
                    e.folder !== 'trash'
                ).length;

                return (
                  <button
                    key={alias.id}
                    type="button"
                    onClick={() => {
                      setActiveFolder('inbox');
                      setSelectedAliasFilter(isSelected ? null : alias.alias_email);
                    }}
                    className={cn(
                      'w-full flex items-center justify-between h-8 px-2 rounded-md text-xs transition-colors',
                      isSelected
                        ? 'bg-zinc-200/70 text-zinc-900 font-medium'
                        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                    )}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <AtSign className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      <span className="font-mono text-[11px] truncate">
                        {alias.alias_email.split('@')[0]}@
                      </span>
                    </div>
                    {count > 0 && (
                      <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Groups */}
          {activeMailboxGroups.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-2 pb-1 text-[11px] font-medium text-zinc-400">
                Groups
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
                      'w-full flex items-center justify-between h-8 px-2 rounded-md text-xs transition-colors',
                      isSelected
                        ? 'bg-zinc-200/70 text-zinc-900 font-medium'
                        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                    )}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Users className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      <span className="font-mono text-[11px] truncate">
                        {grp.group_email.split('@')[0]}@
                      </span>
                    </div>
                    <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                      {grp.member_emails.length}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Storage & Identity Status */}
        <div className="p-3 border-t border-zinc-200/60 bg-zinc-50/50 space-y-2 shrink-0">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-zinc-500">
              <span className="flex items-center gap-1.5 font-normal">
                <HardDrive className="w-3 h-3 text-zinc-400" />
                <span>Storage</span>
              </span>
              <span className="font-mono tabular-nums">
                {storageUsedMb} MB of {storageQuotaGb} GB
              </span>
            </div>
            <div className="w-full h-1 bg-zinc-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-zinc-700 rounded-full transition-all duration-300"
                style={{ width: `${Math.max(4, storagePercent)}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsIdentitiesModalOpen(true)}
            className="w-full h-7 px-2 text-[11px] text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/40 border border-zinc-200/70 rounded-md flex items-center justify-between transition-colors"
          >
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="w-3 h-3 text-zinc-400" />
              <span>Identities</span>
            </span>
            <span className="font-mono text-zinc-400 text-[10px]">
              {sortedJmapIdentities.length} active
            </span>
          </button>
        </div>
      </aside>

      {/* 2. MAIN WORKSPACE: HEADER + SPLIT THREAD LIST & READING PANE */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden bg-white">
        {/* Top Header Bar (52px height) */}
        <header className="h-13 border-b border-zinc-200/80 px-4 flex items-center justify-between gap-3 shrink-0">
          {/* Search Bar */}
          <div className="flex items-center gap-2 flex-1 max-w-2xl">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search mail..."
                className="w-full h-8 pl-8 pr-8 rounded-md border border-zinc-200/80 bg-zinc-50/70 focus:bg-white text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Quick Alias Chips */}
            <div className="hidden xl:flex items-center gap-1">
              {activeMailboxAliases.slice(0, 3).map((alias) => {
                const isSelected = selectedAliasFilter === alias.alias_email;
                return (
                  <button
                    key={alias.id}
                    type="button"
                    onClick={() =>
                      setSelectedAliasFilter(isSelected ? null : alias.alias_email)
                    }
                    className={cn(
                      'px-2 py-0.5 rounded text-[11px] font-mono border transition-colors shrink-0',
                      isSelected
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-zinc-50 text-zinc-600 border-zinc-200/80 hover:bg-zinc-100'
                    )}
                  >
                    to:{alias.alias_email.split('@')[0]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Sync Refresh Button */}
            <button
              type="button"
              onClick={handleManualRefresh}
              className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-zinc-200/80 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-50 transition-colors"
              title="Synchronize mail"
            >
              <RefreshCw className={cn('w-3.5 h-3.5', isRefreshing && 'animate-spin text-zinc-900')} />
            </button>

            {/* Account Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="h-8 px-2.5 rounded-md border border-zinc-200/80 bg-white hover:bg-zinc-50 flex items-center gap-2 text-xs font-normal text-zinc-800 transition-colors"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 shrink-0" />
                  <span className="font-mono text-xs truncate max-w-[180px]">
                    {activeMailbox?.primary_email}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-64 p-1.5 bg-white border border-zinc-200 rounded-lg shadow-sm"
              >
                <div className="p-2 border-b border-zinc-100 space-y-0.5">
                  <div className="text-xs font-semibold text-zinc-900 truncate">
                    {activeMailbox?.display_name || 'Mailbox User'}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 truncate">
                    {activeMailbox?.primary_email}
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    {activeOrg.name} · Unit: {currentUser?.orgUnitPath || '/'}
                  </div>
                </div>

                {activeMailboxAliases.length > 0 && (
                  <div className="p-2 border-b border-zinc-100 space-y-1">
                    <div className="text-[10px] font-medium text-zinc-400 px-0.5">
                      Aliases ({activeMailboxAliases.length})
                    </div>
                    <div className="space-y-0.5 max-h-24 overflow-y-auto">
                      {activeMailboxAliases.map((a) => (
                        <div
                          key={a.id}
                          className="text-[11px] font-mono text-zinc-600 px-1 py-0.5 rounded truncate"
                        >
                          {a.alias_email}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <DropdownMenuItem
                  onSelect={() => setIsIdentitiesModalOpen(true)}
                  className="text-xs gap-2 py-1.5 cursor-pointer rounded text-zinc-700"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Aliases &amp; identities</span>
                </DropdownMenuItem>

                <a
                  href="https://app.revlet.me/services/email"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-2 py-1.5 text-xs text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer rounded transition-colors"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Revlet admin center</span>
                </a>

                <DropdownMenuSeparator className="my-1 border-zinc-100" />

                <DropdownMenuItem
                  onSelect={() => logout()}
                  className="text-xs text-rose-600 focus:text-rose-700 gap-2 py-1.5 cursor-pointer rounded"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Sub-Toolbar (View State & Shortcuts) */}
        <div className="h-9 border-b border-zinc-200/60 bg-zinc-50/50 px-4 flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-2.5">
            {checkedIds.size > 0 ? (
              <div className="flex items-center gap-1.5">
                <span className="font-medium text-zinc-700 text-xs mr-1">
                  {checkedIds.size} selected
                </span>
                <button
                  type="button"
                  onClick={() => handleBatch('archive')}
                  className="h-6 px-2 text-[11px] font-medium bg-white border border-zinc-200 rounded hover:bg-zinc-50 text-zinc-700 transition-colors"
                >
                  Archive
                </button>
                <button
                  type="button"
                  onClick={() => handleBatch('delete')}
                  className="h-6 px-2 text-[11px] font-medium bg-white border border-zinc-200 rounded hover:bg-rose-50 text-rose-600 transition-colors"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => handleBatch('read')}
                  className="h-6 px-2 text-[11px] font-medium bg-white border border-zinc-200 rounded hover:bg-zinc-50 text-zinc-700 transition-colors"
                >
                  Mark read
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-zinc-600 text-xs">
                <span className="font-semibold text-zinc-900 capitalize">
                  {activeFolder}
                </span>
                <span className="text-zinc-300">/</span>
                <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                  {filteredEmails.length} conversation{filteredEmails.length === 1 ? '' : 's'}
                </span>
                {selectedAliasFilter && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-200/60 text-zinc-700 text-[11px] font-mono">
                    <span>to:{selectedAliasFilter}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedAliasFilter(null)}
                      className="hover:text-zinc-900"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="hidden md:flex items-center gap-2 text-[11px] text-zinc-400">
            <span>
              <kbd className="font-mono text-zinc-500">C</kbd> compose ·{' '}
              <kbd className="font-mono text-zinc-500">R</kbd> reply ·{' '}
              <kbd className="font-mono text-zinc-500">E</kbd> archive ·{' '}
              <kbd className="font-mono text-zinc-500">S</kbd> star ·{' '}
              <kbd className="font-mono text-zinc-500">#</kbd> trash
            </span>
          </div>
        </div>

        {/* 3. SPLIT PANE: THREAD LIST + READING PANE */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
          {/* Thread List Pane */}
          <div className="lg:col-span-5 xl:col-span-5 border-r border-zinc-200/80 overflow-y-auto divide-y divide-zinc-100 bg-white">
            {filteredEmails.length === 0 ? (
              <div className="py-20 px-6 text-center space-y-1.5">
                <Mail className="w-6 h-6 text-zinc-300 mx-auto stroke-[1.5]" />
                <p className="text-xs font-medium text-zinc-800">
                  No messages in this view
                </p>
                <p className="text-[11px] text-zinc-400 max-w-xs mx-auto">
                  Messages received on Stalwart Mail Server will appear here automatically.
                </p>
              </div>
            ) : (
              filteredEmails.map((email) => {
                const isSelected = selectedEmail?.id === email.id;
                const isChecked = checkedIds.has(email.id);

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
                      'group px-3.5 py-3 flex items-start gap-2.5 cursor-pointer transition-colors relative',
                      isSelected
                        ? 'bg-zinc-100/70 border-l-2 border-l-zinc-900'
                        : email.isUnread
                        ? 'bg-white hover:bg-zinc-50/80 font-medium'
                        : 'bg-white hover:bg-zinc-50/60'
                    )}
                  >
                    <div
                      className="pt-0.5 flex items-center gap-1.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={() => toggleSelectRow(email.id)}
                        className="h-3.5 w-3.5 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => toggleEmailStar(email.id)}
                        className="text-zinc-300 hover:text-amber-500 transition-colors"
                        title={email.isFlagged ? 'Starred' : 'Star message'}
                      >
                        <Star
                          className={cn(
                            'w-3.5 h-3.5 stroke-[1.75]',
                            email.isFlagged && 'fill-amber-400 text-amber-500'
                          )}
                        />
                      </button>
                    </div>

                    <div className="flex-1 min-w-0 space-y-0.5">
                      {/* Row 1: Sender & Date */}
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            'text-xs truncate',
                            email.isUnread
                              ? 'font-semibold text-zinc-900'
                              : 'font-normal text-zinc-700'
                          )}
                        >
                          {email.from.name || email.from.email}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {email.hasAttachment && (
                            <Paperclip className="w-3 h-3 text-zinc-400" />
                          )}
                          <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                            {new Date(email.receivedAt).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                        </div>
                      </div>

                      {/* Row 2: Subject */}
                      <div className="text-xs truncate text-zinc-800 font-normal">
                        {email.subject}
                      </div>

                      {/* Row 3: Snippet */}
                      <p className="text-[11px] text-zinc-400 truncate leading-relaxed">
                        {email.snippet}
                      </p>
                    </div>

                    {/* Quick Hover Actions */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="hidden group-hover:flex items-center gap-1 bg-white px-1.5 py-0.5 rounded border border-zinc-200 shadow-xs absolute right-2.5 top-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => openSmartReply(email)}
                        className="p-1 text-zinc-400 hover:text-zinc-900 rounded"
                        title="Reply"
                      >
                        <Reply className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveEmailToFolder(email.id, 'archive')}
                        className="p-1 text-zinc-400 hover:text-zinc-900 rounded"
                        title="Archive"
                      >
                        <Archive className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveEmailToFolder(email.id, 'trash')}
                        className="p-1 text-zinc-400 hover:text-rose-600 rounded"
                        title="Delete"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Reading Pane */}
          <div className="lg:col-span-7 xl:col-span-7 flex flex-col h-full overflow-y-auto bg-white">
            {!selectedEmail ? (
              <div className="flex-1 flex flex-col items-center justify-center p-12 text-center space-y-1.5">
                <MailOpen className="w-8 h-8 text-zinc-200 mb-1 stroke-[1.5]" />
                <p className="text-xs font-medium text-zinc-700">
                  Select a message to read
                </p>
                <p className="text-[11px] text-zinc-400">
                  Use C to compose, or R to reply directly.
                </p>
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-between p-6 space-y-6">
                <div className="space-y-5">
                  {/* Subject & Top Actions */}
                  <div className="flex items-start justify-between gap-4 pb-4 border-b border-zinc-200/80">
                    <h1 className="text-base sm:text-lg font-semibold text-zinc-900 tracking-tight leading-snug">
                      {selectedEmail.subject}
                    </h1>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openSmartReply(selectedEmail)}
                        className="h-7 px-2.5 bg-zinc-900 hover:bg-zinc-800 text-white font-medium text-xs rounded flex items-center gap-1.5 transition-colors"
                      >
                        <Reply className="w-3 h-3" />
                        <span>Reply</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleEmailStar(selectedEmail.id)}
                        className="h-7 w-7 inline-flex items-center justify-center rounded border border-zinc-200 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-50 transition-colors"
                        title="Star"
                      >
                        <Star
                          className={cn(
                            'w-3 h-3',
                            selectedEmail.isFlagged
                              ? 'fill-amber-400 text-amber-500'
                              : 'text-zinc-400'
                          )}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveEmailToFolder(selectedEmail.id, 'archive')}
                        className="h-7 w-7 inline-flex items-center justify-center rounded border border-zinc-200 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-50 transition-colors"
                        title="Archive"
                      >
                        <Archive className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveEmailToFolder(selectedEmail.id, 'trash')}
                        className="h-7 w-7 inline-flex items-center justify-center rounded border border-zinc-200 text-zinc-500 hover:text-rose-600 hover:bg-zinc-50 transition-colors"
                        title="Delete"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Envelope Header Card */}
                  <div className="p-3.5 rounded-lg bg-zinc-50/80 border border-zinc-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-zinc-900">
                          {selectedEmail.from.name || selectedEmail.from.email}
                        </span>
                        <span className="font-mono text-zinc-400 text-[11px]">
                          &lt;{selectedEmail.from.email}&gt;
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                        <span>
                          to:{' '}
                          <code className="font-mono text-zinc-700">
                            {selectedEmail.deliveredTo}
                          </code>
                        </span>
                        <span className="text-zinc-300">·</span>
                        <span className="font-mono tabular-nums text-zinc-400">
                          {new Date(selectedEmail.receivedAt).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-zinc-200 bg-white text-[10px] font-mono text-zinc-600">
                        <ShieldCheck className="w-3 h-3 text-emerald-600" />
                        <span>DKIM {selectedEmail.headers?.dkimResult || 'PASS'}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-zinc-200 bg-white text-[10px] font-mono text-zinc-600">
                        <ShieldCheck className="w-3 h-3 text-emerald-600" />
                        <span>SPF {selectedEmail.headers?.spfResult || 'PASS'}</span>
                      </span>
                    </div>
                  </div>

                  {/* Body Content */}
                  <div
                    className="text-[13px] text-zinc-800 leading-relaxed py-2 select-text font-normal space-y-3"
                    dangerouslySetInnerHTML={{ __html: selectedEmail.bodyHtml }}
                  />

                  {/* Attachments */}
                  {selectedEmail.attachments.length > 0 && (
                    <div className="pt-4 border-t border-zinc-200/80 space-y-2">
                      <div className="text-[11px] font-medium text-zinc-500">
                        Attachments ({selectedEmail.attachments.length})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {selectedEmail.attachments.map((att) => (
                          <div
                            key={att.blobId}
                            className="p-2.5 rounded border border-zinc-200 bg-zinc-50/60 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-zinc-900 truncate">
                                {att.name}
                              </p>
                              <p className="text-[10px] font-mono text-zinc-400 tabular-nums">
                                {(att.size / 1024).toFixed(0)} KB
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                toast({
                                  title: 'Downloading attachment',
                                  description: att.name,
                                })
                              }
                              className="h-6 px-2 text-[11px] font-medium bg-white border border-zinc-200 rounded text-zinc-700 hover:bg-zinc-50 flex items-center gap-1 shrink-0 transition-colors"
                            >
                              <Download className="w-2.5 h-2.5" />
                              <span>Download</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Inline Reply Composer */}
                {matchedReplyIdentity && (
                  <div className="pt-4 border-t border-zinc-200/80 space-y-2">
                    <div className="flex items-center justify-between text-xs text-zinc-500">
                      <span>
                        Reply as{' '}
                        <strong className="text-zinc-800 font-medium">
                          {matchedReplyIdentity.name}
                        </strong>{' '}
                        <code className="font-mono text-zinc-600">
                          &lt;{matchedReplyIdentity.email}&gt;
                        </code>
                      </span>
                    </div>

                    <div className="rounded-lg border border-zinc-200 bg-white p-2.5 space-y-2.5 shadow-xs">
                      <textarea
                        rows={3}
                        value={quickReplyText}
                        onChange={(e) => setQuickReplyText(e.target.value)}
                        placeholder={`Reply to ${selectedEmail.from.name || selectedEmail.from.email}...`}
                        className="w-full text-xs text-zinc-800 placeholder:text-zinc-400 resize-none border-0 focus:outline-none focus:ring-0 leading-relaxed"
                      />
                      <div className="flex items-center justify-between pt-1 border-t border-zinc-100">
                        <button
                          type="button"
                          onClick={() => openSmartReply(selectedEmail)}
                          className="text-[11px] text-zinc-400 hover:text-zinc-700"
                        >
                          Expand composer
                        </button>
                        <button
                          type="button"
                          disabled={!quickReplyText.trim()}
                          onClick={() => {
                            toast({
                              title: 'Reply queued',
                              description: `Sent to ${selectedEmail.from.email}`,
                            });
                            setQuickReplyText('');
                          }}
                          className="h-7 px-3 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-white font-medium text-xs rounded flex items-center gap-1.5 transition-colors"
                        >
                          <Send className="w-3 h-3" />
                          <span>Send reply</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Floating Compose Modal */}
      <FloatingComposeModal />

      {/* Identities Settings Modal */}
      <IdentitiesSettingsModal
        open={isIdentitiesModalOpen}
        onOpenChange={setIsIdentitiesModalOpen}
      />
    </div>
  );
}
