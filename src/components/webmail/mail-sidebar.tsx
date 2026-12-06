'use client';

import React from 'react';
import {
  Inbox,
  Star,
  Clock,
  Send,
  SquarePen,
  Archive,
  AlertOctagon,
  Trash2,
  ChevronRight,
  Plus,
  X,
  AtSign,
  Users,
  RefreshCw,
  Keyboard,
  Settings,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { JmapEmail, JmapFolderRole, EmailAlias, GroupAlias } from '@/types/schema';
import { SharedMailboxAccess } from '@/lib/session';

export interface MailSidebarProps {
  isMobileDrawer?: boolean;
  activeFolder: JmapFolderRole;
  selectedAliasFilter: string | null;
  dragOverFolder: JmapFolderRole | null;
  setDragOverFolder: (folder: JmapFolderRole | null) => void;
  folderCounts: {
    inboxUnread: number;
    snoozedCount: number;
    draftsCount: number;
    spamCount: number;
    trashCount: number;
  };
  activeMailboxAliases: EmailAlias[];
  activeMailboxGroups: GroupAlias[];
  sharedMailboxes: SharedMailboxAccess[];
  activeMailboxEmails: JmapEmail[];
  isAliasesExpanded: boolean;
  setIsAliasesExpanded: (expanded: boolean) => void;
  isGroupsExpanded: boolean;
  setIsGroupsExpanded: (expanded: boolean) => void;
  isReadOnlySharedView: boolean;
  isRefreshing: boolean;
  keyboardShortcutsEnabled: boolean;
  normalizeAddress: (raw: string) => string;
  onCloseMobileDrawer: () => void;
  onCompose: (aliasFilter?: string) => void;
  onSelectFolder: (folder: JmapFolderRole) => void;
  onSelectAliasOrGroup: (address: string) => void;
  onDropOnFolder: (folder: JmapFolderRole, message: JmapEmail) => Promise<void>;
  onManualRefresh: () => void;
  onOpenShortcuts: () => void;
  onOpenSettings: () => void;
}

function countUnreadForAddress(emails: JmapEmail[], cleanAddress: string): number {
  return emails.filter(
    (e) =>
      e.isUnread &&
      ((e.deliveredTo || '').trim().toLowerCase() === cleanAddress ||
        e.to?.some((t) => (t.email || '').trim().toLowerCase() === cleanAddress) ||
        e.cc?.some((c) => (c.email || '').trim().toLowerCase() === cleanAddress)) &&
      e.folder !== 'trash' &&
      e.folder !== 'spam' &&
      e.folder !== 'drafts' &&
      e.folder !== 'sent'
  ).length;
}

export function MailSidebar({
  isMobileDrawer = false,
  activeFolder,
  selectedAliasFilter,
  dragOverFolder,
  setDragOverFolder,
  folderCounts,
  activeMailboxAliases,
  activeMailboxGroups,
  sharedMailboxes,
  activeMailboxEmails,
  isAliasesExpanded,
  setIsAliasesExpanded,
  isGroupsExpanded,
  setIsGroupsExpanded,
  isReadOnlySharedView,
  isRefreshing,
  keyboardShortcutsEnabled,
  normalizeAddress,
  onCloseMobileDrawer,
  onCompose,
  onSelectFolder,
  onSelectAliasOrGroup,
  onDropOnFolder,
  onManualRefresh,
  onOpenShortcuts,
  onOpenSettings,
}: MailSidebarProps) {
  const itemHeight = isMobileDrawer ? 'min-h-11' : 'h-[34px]';
  const folderItem =
    'relative flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 text-xs transition-all duration-150 active:scale-[0.98] group';
  const folderActive = 'bg-white text-zinc-950 font-semibold border border-zinc-200 shadow-xs';
  const folderIdle =
    'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 font-medium border border-transparent';

  return (
    <div className="flex h-full flex-col bg-zinc-50 text-zinc-950 select-none">
      {/* Brand Lockup — Sovereign Obsidian & Architectural Slate */}
      <div className="flex shrink-0 items-center justify-between px-5 pt-5 pb-4">
        <div className="inline-flex items-center gap-2.5">
          <img src="/brand/revletmail-mark.svg" alt="" className="w-6 h-6 shrink-0" />
          <span className="font-bold text-[18px] tracking-tight text-zinc-950 font-headline">
            Revlet<span className="font-medium text-zinc-600">Mail</span>
          </span>
        </div>
        {isMobileDrawer && (
          <button
            type="button"
            onClick={onCloseMobileDrawer}
            className="grid size-10 place-items-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-700"
            aria-label="Close folders"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Compose Action */}
      <div className="shrink-0 px-3 pb-3">
        <button
          type="button"
          onClick={() => {
            onCompose(selectedAliasFilter || undefined);
            if (isMobileDrawer) onCloseMobileDrawer();
          }}
          className={cn(
            'flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-950 px-3 text-xs font-semibold text-white shadow-xs transition-all duration-150 hover:bg-zinc-800 active:scale-[0.98]',
            isMobileDrawer ? 'min-h-11' : 'h-9'
          )}
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Compose</span>
        </button>
      </div>

      {/* Scrollable Folders & Navigation */}
      <nav
        aria-label="Mail folders"
        className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain px-3 pb-3 custom-scrollbar"
      >
        {(
          [
            { id: 'inbox', label: 'Inbox', icon: Inbox, count: folderCounts.inboxUnread },
            { id: 'starred', label: 'Starred', icon: Star, count: 0 },
            { id: 'snoozed', label: 'Snoozed', icon: Clock, count: folderCounts.snoozedCount },
            { id: 'sent', label: 'Sent', icon: Send, count: 0 },
            { id: 'drafts', label: 'Drafts', icon: SquarePen, count: folderCounts.draftsCount },
            { id: 'archive', label: 'Archive', icon: Archive, count: 0 },
            { id: 'spam', label: 'Spam', icon: AlertOctagon, count: folderCounts.spamCount },
            { id: 'trash', label: 'Trash', icon: Trash2, count: folderCounts.trashCount },
          ] as const
        ).map((folder) => {
          const isActive = activeFolder === folder.id && !selectedAliasFilter;
          const canDrop = folder.id !== 'drafts' && folder.id !== 'snoozed';
          const showBadge = folder.id !== 'sent' && folder.count > 0;

          return (
            <button
              key={folder.id}
              type="button"
              onDragOver={(e) => {
                if (!canDrop) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverFolder !== folder.id) setDragOverFolder(folder.id);
              }}
              onDragLeave={() => {
                if (dragOverFolder === folder.id) setDragOverFolder(null);
              }}
              onDrop={async (e) => {
                if (!canDrop) return;
                e.preventDefault();
                setDragOverFolder(null);
                const droppedId = e.dataTransfer.getData('text/plain');
                const message = activeMailboxEmails.find((item) => item.id === droppedId);
                if (!message || isReadOnlySharedView) return;
                await onDropOnFolder(folder.id, message);
              }}
              onClick={() => {
                onSelectFolder(folder.id);
                if (isMobileDrawer) onCloseMobileDrawer();
              }}
              data-mail-icon-motion
              aria-label={folder.label}
              aria-describedby={
                folder.id === 'inbox' && showBadge
                  ? `inbox-count-${isMobileDrawer ? 'drawer' : 'sidebar'}`
                  : undefined
              }
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                folderItem,
                itemHeight,
                dragOverFolder === folder.id
                  ? 'bg-zinc-200 text-zinc-950'
                  : isActive
                  ? folderActive
                  : folderIdle
              )}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <folder.icon
                  className={cn(
                    'w-4 h-4 shrink-0 transition-all duration-150 group-hover:scale-110',
                    isActive ? 'text-zinc-950 stroke-[2]' : 'text-zinc-500 group-hover:text-zinc-800'
                  )}
                  aria-hidden="true"
                />
                <span className="truncate">{folder.label}</span>
              </div>

              {showBadge && (
                <span
                  className={cn(
                    'min-w-5 rounded-md px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums',
                    isActive
                      ? 'bg-zinc-100 text-zinc-950 border border-zinc-200'
                      : 'bg-white text-zinc-700 border border-zinc-200'
                  )}
                  key={folder.count}
                >
                  {folder.count}
                  {folder.id === 'inbox' && <span className="sr-only"> unread</span>}
                </span>
              )}
            </button>
          );
        })}

        {/* Aliases Section with Expand / Collapse */}
        {activeMailboxAliases.length > 0 && (
          <div className="mt-4 space-y-0.5 border-t border-zinc-200 pt-3">
            <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-zinc-500">
              <button
                type="button"
                onClick={() => setIsAliasesExpanded(!isAliasesExpanded)}
                className="flex min-h-8 w-full items-center gap-1.5 rounded-md px-1.5 text-left hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
                aria-expanded={isAliasesExpanded}
              >
                <ChevronRight
                  className={cn(
                    'w-3.5 h-3.5 transition-transform duration-150',
                    isAliasesExpanded && 'rotate-90'
                  )}
                />
                <span>Other addresses</span>
              </button>
            </div>
            {isAliasesExpanded &&
              activeMailboxAliases.map((alias) => {
                const cleanAliasEmail = normalizeAddress(alias.alias_email);
                const isSelected = selectedAliasFilter?.toLowerCase() === cleanAliasEmail;
                const unreadCount = countUnreadForAddress(activeMailboxEmails, cleanAliasEmail);

                return (
                  <button
                    key={alias.id}
                    type="button"
                    onClick={() => {
                      onSelectAliasOrGroup(cleanAliasEmail);
                      if (isMobileDrawer) onCloseMobileDrawer();
                    }}
                    className={cn(folderItem, itemHeight, 'text-xs', isSelected ? folderActive : folderIdle)}
                    aria-pressed={isSelected}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <AtSign
                        className={cn(
                          'w-4 h-4 shrink-0 transition-colors',
                          isSelected ? 'text-zinc-950' : 'text-zinc-500'
                        )}
                      />
                      <span className="min-w-0 truncate text-xs" title={cleanAliasEmail}>
                        {cleanAliasEmail}
                      </span>
                    </div>
                    {unreadCount > 0 && (
                      <span className="text-xs tabular-nums text-zinc-600">{unreadCount}</span>
                    )}
                  </button>
                );
              })}
          </div>
        )}

        {/* Groups Section with Expand / Collapse */}
        {activeMailboxGroups.length > 0 && (
          <div className="mt-4 space-y-0.5 border-t border-zinc-200 pt-3">
            <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-zinc-500">
              <button
                type="button"
                onClick={() => setIsGroupsExpanded(!isGroupsExpanded)}
                className="flex min-h-8 w-full items-center gap-1.5 rounded-md px-1.5 text-left hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
                aria-expanded={isGroupsExpanded}
              >
                <ChevronRight
                  className={cn(
                    'w-3.5 h-3.5 transition-transform duration-150',
                    isGroupsExpanded && 'rotate-90'
                  )}
                />
                <span>Groups</span>
              </button>
            </div>
            {isGroupsExpanded &&
              activeMailboxGroups.map((grp) => {
                const cleanGroupEmail = normalizeAddress(grp.group_email);
                const isSelected = selectedAliasFilter?.toLowerCase() === cleanGroupEmail;
                const unreadCount = countUnreadForAddress(activeMailboxEmails, cleanGroupEmail);

                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => {
                      onSelectAliasOrGroup(cleanGroupEmail);
                      if (isMobileDrawer) onCloseMobileDrawer();
                    }}
                    className={cn(folderItem, itemHeight, 'text-xs', isSelected ? folderActive : folderIdle)}
                    aria-pressed={isSelected}
                    title={`${grp.name || cleanGroupEmail} (${cleanGroupEmail}) · ${grp.memberCount ?? grp.member_emails.length} member(s)`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Users
                        className={cn(
                          'w-4 h-4 shrink-0 transition-colors',
                          isSelected ? 'text-zinc-950' : 'text-zinc-500'
                        )}
                      />
                      <div className="min-w-0 text-left">
                        <div className="text-[11px] font-medium truncate leading-tight">
                          {grp.name || cleanGroupEmail}
                        </div>
                        {grp.name && (
                          <div className="truncate text-xs leading-tight text-zinc-500">
                            {cleanGroupEmail}
                          </div>
                        )}
                      </div>
                    </div>
                    {unreadCount > 0 && (
                      <span className="text-xs tabular-nums text-zinc-600 shrink-0">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
          </div>
        )}

        {/* Shared Mailboxes Section */}
        {sharedMailboxes.some((mailbox) => mailbox.accessLevel !== 'SEND_AS') && (
          <div className="mt-4 space-y-0.5 border-t border-zinc-200 pt-3">
            <div className="px-2.5 pb-1 text-[11px] font-semibold text-zinc-500">
              Shared mailboxes
            </div>
            {sharedMailboxes
              .filter((mailbox) => mailbox.accessLevel !== 'SEND_AS')
              .map((sm) => {
                const cleanSharedEmail = normalizeAddress(sm.email);
                const isSelected = selectedAliasFilter?.toLowerCase() === cleanSharedEmail;
                return (
                  <button
                    key={sm.id}
                    type="button"
                    onClick={() => {
                      onSelectAliasOrGroup(cleanSharedEmail);
                      if (isMobileDrawer) onCloseMobileDrawer();
                    }}
                    className={cn(folderItem, itemHeight, 'text-xs', isSelected ? folderActive : folderIdle)}
                    aria-pressed={isSelected}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <Inbox
                        className={cn(
                          'w-4 h-4 shrink-0 transition-colors',
                          isSelected ? 'text-zinc-950' : 'text-zinc-500'
                        )}
                      />
                      <span className="min-w-0 truncate text-xs" title={sm.displayName}>
                        {cleanSharedEmail}
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px] text-zinc-500">
                      {sm.accessLevel === 'READ_ONLY' ? 'Read only' : ''}
                    </span>
                  </button>
                );
              })}
          </div>
        )}
      </nav>

      {/* Bottom Pinned Items */}
      <div className="mt-auto shrink-0 space-y-1 border-t border-zinc-200 bg-zinc-50 p-3">
        {isMobileDrawer && (
          <button
            type="button"
            className={cn(folderItem, itemHeight, folderIdle, 'justify-start gap-2.5')}
            disabled={isRefreshing}
            onClick={() => {
              onCloseMobileDrawer();
              onManualRefresh();
            }}
          >
            <RefreshCw
              className="w-4 h-4 shrink-0 text-zinc-500 group-hover:text-zinc-800"
              aria-hidden="true"
            />
            <span>Refresh mail</span>
          </button>
        )}
        {!isMobileDrawer && keyboardShortcutsEnabled && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            className={cn(folderItem, itemHeight, folderIdle, 'justify-start gap-2.5')}
            title="Keyboard shortcuts cheat sheet"
          >
            <Keyboard
              className="w-4 h-4 shrink-0 text-zinc-500 group-hover:text-zinc-800"
              aria-hidden="true"
            />
            <span>Shortcuts</span>
            <kbd className="ml-auto rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-zinc-600">
              ?
            </kbd>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            if (isMobileDrawer) onCloseMobileDrawer();
          }}
          className={cn(folderItem, itemHeight, folderIdle, 'justify-start gap-2.5')}
          title="RevletMail Settings"
        >
          <Settings
            className="w-4 h-4 shrink-0 text-zinc-500 group-hover:text-zinc-800"
            aria-hidden="true"
          />
          <span>Settings</span>
        </button>
      </div>
    </div>
  );
}
