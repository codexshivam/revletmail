'use client';

import { normalizeAddresses, sharedMailboxAddresses } from '@/lib/mail-address-access';
import React from 'react';
import { ScrollArea } from '@/components/ui/scroll-area';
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

function countUnreadForAddress(emails: JmapEmail[], addresses: string | string[]): number {
  const match = new Set(Array.isArray(addresses) ? addresses : [addresses]);
  return emails.filter(
    (e) =>
      e.isUnread &&
      normalizeAddresses([e.deliveredTo, ...(e.to ?? []).map(item => item.email),
        ...(e.cc ?? []).map(item => item.email)]).some(address => match.has(address)) &&
      e.folder !== 'trash' &&
      e.folder !== 'spam' &&
      e.folder !== 'drafts' &&
      e.folder !== 'sent'
  ).length;
}

export const MailSidebar = React.memo(function MailSidebar({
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
  const [showSharedMailboxes, setShowSharedMailboxes] = React.useState(false);
  const visibleSharedMailboxes = sharedMailboxes.filter(mailbox => mailbox.accessLevel !== 'SEND_AS');
  const selectedSharedMailbox = visibleSharedMailboxes.some(mailbox => sharedMailboxAddresses(mailbox).includes(selectedAliasFilter?.toLowerCase() ?? ''));
  React.useEffect(() => {
    if (selectedSharedMailbox) setShowSharedMailboxes(true);
  }, [selectedSharedMailbox]);
  const sharedExpanded = showSharedMailboxes;
  const itemHeight = isMobileDrawer ? 'min-h-control-lg' : 'h-control';
  const folderItem =
    'relative flex w-full min-w-0 items-center justify-between gap-3 rounded-control px-3 text-sm transition-colors duration-150 group text-left';
  const folderActive = 'bg-accent text-accent-foreground font-semibold border border-ring/40';
  const folderIdle =
    'text-muted-foreground hover:bg-muted hover:text-foreground font-medium border border-transparent';

  return (
    <div className="flex h-full flex-col bg-background text-foreground select-none">
      {/* Brand Lockup — Sovereign Obsidian & Architectural Slate */}
      <div className="flex shrink-0 items-center justify-between px-4 pt-6 pb-4">
        <div className="inline-flex items-center gap-2">
          <img src="/brand/revletmail-mark.svg" alt="" className="w-6 h-6 shrink-0 dark:invert" />
          <span className="font-bold text-lg tracking-tight text-foreground">
            Revlet<span className="font-medium text-muted-foreground">Mail</span>
          </span>
        </div>
        {isMobileDrawer && (
          <button
            type="button"
            onClick={onCloseMobileDrawer}
            className="grid size-control place-items-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Close folders"
          >
            <X className="size-4" />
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
            'flex w-full items-center justify-start gap-2 rounded-control bg-primary px-4 text-sm font-medium text-primary-foreground shadow-xs transition-colors duration-150 hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            isMobileDrawer ? 'min-h-control-lg' : 'h-control'
          )}
        >
          <Plus className="size-4 shrink-0" aria-hidden="true" />
          <span>Compose</span>
        </button>
      </div>

      {/* Scrollable Folders & Navigation */}
      <ScrollArea className="min-h-0 flex-1">
      <nav aria-label="Mail folders" className="space-y-4 px-4 pb-4">
        {/* Primary Folders Region */}
        <div className="rounded-panel border border-border bg-card p-2 space-y-1">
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
                    ? 'bg-accent text-accent-foreground border border-border'
                    : isActive
                    ? folderActive
                    : folderIdle
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <folder.icon
                    className={cn(
                      'size-4 shrink-0 transition-colors duration-150',
                      isActive ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground'
                    )}
                    aria-hidden="true"
                  />
                  <span className="truncate">{folder.label}</span>
                </div>

                {showBadge && (
                  <span
                    className={cn(
                      'min-w-5 rounded-md px-1.5 py-0.5 text-center text-xs font-medium tabular-nums border border-border',
                      isActive
                        ? 'bg-background text-foreground'
                        : 'bg-muted text-muted-foreground'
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
        </div>

        {/* Aliases Section */}
        {activeMailboxAliases.length > 0 && (
          <div className="rounded-panel border border-border bg-card p-2 space-y-1">
            <button
              type="button"
              onClick={() => setIsAliasesExpanded(!isAliasesExpanded)}
              className="flex h-8 w-full items-center gap-2 rounded-control px-2 text-left text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              aria-expanded={isAliasesExpanded}
            >
              <ChevronRight
                className={cn(
                  'size-4 shrink-0 transition-transform duration-150',
                  isAliasesExpanded && 'rotate-90'
                )}
              />
              <span>Other addresses</span>
            </button>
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
                    <div className="flex items-center gap-3 min-w-0">
                      <AtSign
                        className={cn(
                          'size-4 shrink-0 transition-colors',
                          isSelected ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground'
                        )}
                      />
                      <span className="min-w-0 truncate" title={cleanAliasEmail}>
                        {cleanAliasEmail}
                      </span>
                    </div>
                    {unreadCount > 0 && (
                      <span className="text-xs tabular-nums text-muted-foreground shrink-0">{unreadCount}</span>
                    )}
                  </button>
                );
              })}
          </div>
        )}

        {/* Groups Section */}
        {activeMailboxGroups.length > 0 && (
          <div className="rounded-panel border border-border bg-card p-2 space-y-1">
            <button
              type="button"
              onClick={() => setIsGroupsExpanded(!isGroupsExpanded)}
              className="flex h-8 w-full items-center gap-2 rounded-control px-2 text-left text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              aria-expanded={isGroupsExpanded}
            >
              <ChevronRight
                className={cn(
                  'size-4 shrink-0 transition-transform duration-150',
                  isGroupsExpanded && 'rotate-90'
                )}
              />
              <span>Groups</span>
            </button>
            {isGroupsExpanded &&
              activeMailboxGroups.map((grp) => {
                const cleanGroupEmail = normalizeAddress(grp.group_email);
                const isSelected = selectedAliasFilter?.toLowerCase() === cleanGroupEmail;
                const unreadCount = countUnreadForAddress(activeMailboxEmails, normalizeAddresses([cleanGroupEmail, ...(grp.aliases ?? [])]));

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
                    <div className="flex items-center gap-3 min-w-0">
                      <Users
                        className={cn(
                          'size-4 shrink-0 transition-colors',
                          isSelected ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground'
                        )}
                      />
                      <div className="min-w-0 text-left">
                        <div className="text-xs font-medium truncate leading-tight">
                          {grp.name || cleanGroupEmail}
                        </div>
                        {grp.name && (
                          <div className="truncate text-xs leading-tight text-muted-foreground">
                            {cleanGroupEmail}
                          </div>
                        )}
                      </div>
                    </div>
                    {unreadCount > 0 && (
                      <span className="text-xs tabular-nums text-muted-foreground shrink-0">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
          </div>
        )}

        {/* Shared Mailboxes Section */}
        {visibleSharedMailboxes.length > 0 && (
          <div className="rounded-panel border border-border bg-card p-2 space-y-1">
            <button type="button" className={cn(folderItem, itemHeight, folderIdle, 'justify-start gap-2')}
              aria-expanded={sharedExpanded} onClick={() => setShowSharedMailboxes(!sharedExpanded)}>
              <ChevronRight className={cn('size-4', sharedExpanded && 'rotate-90')} aria-hidden="true" />
              Shared mailboxes
              <span className="ml-auto tabular-nums text-muted-foreground">{visibleSharedMailboxes.length}</span>
            </button>
            {sharedExpanded && visibleSharedMailboxes.map((sm) => {
                const cleanSharedEmail = normalizeAddress(sm.email);
                const addresses = sharedMailboxAddresses(sm);
                const isSelected = addresses.includes(selectedAliasFilter?.toLowerCase() ?? '');
                const unreadCount = countUnreadForAddress(activeMailboxEmails, addresses);
                const aliasCount = addresses.length - 1;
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
                    <div className="flex items-center gap-3 min-w-0">
                      <Inbox
                        className={cn(
                          'size-4 shrink-0 transition-colors',
                          isSelected ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground'
                        )}
                      />
                      <span className="min-w-0 truncate" title={sm.displayName}>
                        {cleanSharedEmail}
                      </span>
                    </div>
                    {aliasCount > 0 && <span title={addresses.slice(1).join(', ')} className="shrink-0 text-xs text-muted-foreground">
                      +{aliasCount}<span className="sr-only"> aliases</span>
                    </span>}
                    {unreadCount > 0 && <span className="shrink-0 text-xs tabular-nums">{unreadCount}<span className="sr-only"> unread</span></span>}
                    {sm.accessLevel === 'READ_ONLY'  && (
                      <span className="shrink-0 text-xs text-muted-foreground">Read only</span>
                    )}
                  </button>
                );
              })}
          </div>
        )}
      </nav>
      </ScrollArea>

      {/* Bottom Pinned Items */}
      <div className="mt-auto shrink-0 space-y-1 border-t border-border bg-background p-3">
        {isMobileDrawer && (
          <button
            type="button"
            className={cn(folderItem, itemHeight, folderIdle, 'justify-start gap-3')}
            disabled={isRefreshing}
            onClick={() => {
              onCloseMobileDrawer();
              onManualRefresh();
            }}
          >
            <RefreshCw
              className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
              aria-hidden="true"
            />
            <span>Refresh mail</span>
          </button>
        )}
        {!isMobileDrawer && keyboardShortcutsEnabled && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            className={cn(folderItem, itemHeight, folderIdle, 'justify-start gap-3')}
            title="Keyboard shortcuts cheat sheet"
          >
            <Keyboard
              className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
              aria-hidden="true"
            />
            <span>Shortcuts</span>
            <kbd className="ml-auto rounded border border-border bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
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
          className={cn(folderItem, itemHeight, folderIdle, 'justify-start gap-3')}
          title="RevletMail Settings"
        >
          <Settings
            className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
            aria-hidden="true"
          />
          <span>Settings</span>
        </button>
      </div>
    </div>
  );
});
