"use client";

import React from 'react';
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
} from '@/components/ui/command';
import { JmapEmail, JmapFolderRole } from '@/types/schema';
import {
  Inbox,
  Star,
  Clock,
  Send,
  FileEdit,
  Archive,
  AlertOctagon,
  Trash2,
  Plus,
  Sliders,
  Keyboard,
  ShieldCheck,
  RefreshCw,
  AtSign,
  Settings,
  Mail,
} from 'lucide-react';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectFolder: (folder: JmapFolderRole) => void;
  onOpenCompose: () => void;
  onOpenRules: () => void;
  onOpenShortcuts: () => void;
  onOpenSettings?: () => void;
  onRefresh: () => void;
  onEmptyTrash: () => void;
  aliases: string[];
  onSelectAlias: (alias: string | null) => void;
  emails?: JmapEmail[];
  onSelectEmail?: (email: JmapEmail) => void;
}

export function CommandPalette({
  isOpen,
  onClose,
  onSelectFolder,
  onOpenCompose,
  onOpenRules,
  onOpenShortcuts,
  onOpenSettings,
  onRefresh,
  onEmptyTrash,
  aliases,
  onSelectAlias,
  emails = [],
  onSelectEmail,
}: CommandPaletteProps) {
  const handleFolderSelect = (folder: JmapFolderRole) => {
    onSelectFolder(folder);
    onClose();
  };

  const handleCompose = () => {
    onOpenCompose();
    onClose();
  };

  const handleRules = () => {
    onOpenRules();
    onClose();
  };

  const handleShortcuts = () => {
    onOpenShortcuts();
    onClose();
  };

  const handleRefresh = () => {
    onRefresh();
    onClose();
  };

  const handleEmptyTrash = () => {
    onEmptyTrash();
    onClose();
  };

  const handleAlias = (alias: string | null) => {
    onSelectAlias(alias);
    onClose();
  };

  return (
    <CommandDialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <CommandInput placeholder="Type a command, search emails, or jump to folder (Cmd+K)..." />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>

        {emails.length > 0 && onSelectEmail && (
          <>
            <CommandGroup heading="Messages">
              {emails.slice(0, 30).map((em) => (
                <CommandItem
                  key={em.id}
                  value={`${em.subject || '(No subject)'} ${em.from?.name || ''} ${em.from?.email || ''} ${em.snippet || ''}`}
                  onSelect={() => {
                    onSelectEmail(em);
                    onClose();
                  }}
                  className="cursor-pointer"
                >
                  <Mail className="mr-2 h-4 w-4 shrink-0 text-blue-500 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="truncate font-medium text-xs">
                      {em.subject || '(No subject)'}
                    </span>
                    <span className="truncate text-[10px] text-zinc-400 group-data-[selected=true]:text-blue-100">
                      {em.from?.name || em.from?.email} — {em.snippet}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {/* Quick Actions */}
        <CommandGroup heading="Actions">
          <CommandItem onSelect={handleCompose} className="cursor-pointer">
            <Plus className="mr-2 h-4 w-4 text-blue-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Compose New Message</span>
          </CommandItem>
          {onOpenSettings && (
            <CommandItem
              onSelect={() => {
                onOpenSettings();
                onClose();
              }}
              className="cursor-pointer"
            >
              <Settings className="mr-2 h-4 w-4 text-slate-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
              <span>Open Settings</span>
              <span className="ml-auto text-[10px] font-mono text-zinc-400 bg-zinc-100 group-data-[selected=true]:bg-blue-700 group-data-[selected=true]:text-white group-hover:bg-blue-700 group-hover:text-white px-1.5 py-0.5 rounded transition-colors">
                ⌘,
              </span>
            </CommandItem>
          )}
          <CommandItem onSelect={handleRefresh} className="cursor-pointer">
            <RefreshCw className="mr-2 h-4 w-4 text-emerald-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Synchronize Mailbox</span>
          </CommandItem>
          <CommandItem onSelect={handleRules} className="cursor-pointer">
            <Sliders className="mr-2 h-4 w-4 text-purple-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Email Filter Rules</span>
          </CommandItem>
          <CommandItem onSelect={handleShortcuts} className="cursor-pointer">
            <Keyboard className="mr-2 h-4 w-4 text-amber-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Keyboard Shortcuts Help</span>
            <span className="ml-auto text-[10px] font-mono text-zinc-400 bg-zinc-100 group-data-[selected=true]:bg-blue-700 group-data-[selected=true]:text-white group-hover:bg-blue-700 group-hover:text-white px-1.5 py-0.5 rounded transition-colors">
              ?
            </span>
          </CommandItem>
          <CommandItem onSelect={handleEmptyTrash} className="cursor-pointer">
            <Trash2 className="mr-2 h-4 w-4 text-red-500 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span className="text-red-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors">Empty Trash Now</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        {/* Folder Navigation */}
        <CommandGroup heading="Jump to Folder">
          <CommandItem onSelect={() => handleFolderSelect('inbox')} className="cursor-pointer">
            <Inbox className="mr-2 h-4 w-4 text-zinc-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Inbox</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('starred')} className="cursor-pointer">
            <Star className="mr-2 h-4 w-4 text-amber-500 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Starred</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('snoozed')} className="cursor-pointer">
            <Clock className="mr-2 h-4 w-4 text-indigo-500 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Snoozed</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('sent')} className="cursor-pointer">
            <Send className="mr-2 h-4 w-4 text-zinc-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Sent</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('drafts')} className="cursor-pointer">
            <FileEdit className="mr-2 h-4 w-4 text-zinc-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Drafts</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('archive')} className="cursor-pointer">
            <Archive className="mr-2 h-4 w-4 text-zinc-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Archive</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('spam')} className="cursor-pointer">
            <AlertOctagon className="mr-2 h-4 w-4 text-zinc-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Spam</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('trash')} className="cursor-pointer">
            <Trash2 className="mr-2 h-4 w-4 text-zinc-600 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
            <span>Trash</span>
          </CommandItem>
        </CommandGroup>

        {aliases.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Filter by Alias / Identity">
              <CommandItem onSelect={() => handleAlias(null)} className="cursor-pointer">
                <AtSign className="mr-2 h-4 w-4 text-blue-500 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
                <span>Show All Inboxes (Unified View)</span>
              </CommandItem>
              {aliases.map((alias) => (
                <CommandItem
                  key={alias}
                  onSelect={() => handleAlias(alias)}
                  className="cursor-pointer"
                >
                  <AtSign className="mr-2 h-4 w-4 text-zinc-500 group-data-[selected=true]:text-white group-hover:text-white transition-colors" />
                  <span>{alias}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}
