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
import { JmapFolderRole } from '@/types/schema';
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
  Calendar,
  User,
} from 'lucide-react';
import { useRouter } from 'next/navigation';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectFolder: (folder: JmapFolderRole) => void;
  onOpenCompose: () => void;
  onOpenRules: () => void;
  onOpenShortcuts: () => void;
  onRefresh: () => void;
  onEmptyTrash: () => void;
  aliases: string[];
  onSelectAlias: (alias: string | null) => void;
}

export function CommandPalette({
  isOpen,
  onClose,
  onSelectFolder,
  onOpenCompose,
  onOpenRules,
  onOpenShortcuts,
  onRefresh,
  onEmptyTrash,
  aliases,
  onSelectAlias,
}: CommandPaletteProps) {
  const router = useRouter();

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
      <CommandInput placeholder="Type a command or jump to folder (Cmd+K)..." />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>

        {/* Quick Actions */}
        <CommandGroup heading="Actions & Apps">
          <CommandItem
            onSelect={() => {
              router.push('/calendar');
              onClose();
            }}
            className="cursor-pointer"
          >
            <Calendar className="mr-2 h-4 w-4 text-emerald-600" />
            <span>Open Calendar</span>
          </CommandItem>
          <CommandItem
            onSelect={() => {
              router.push('/contacts');
              onClose();
            }}
            className="cursor-pointer"
          >
            <User className="mr-2 h-4 w-4 text-purple-600" />
            <span>Open Contacts</span>
          </CommandItem>
          <CommandItem onSelect={handleCompose} className="cursor-pointer">
            <Plus className="mr-2 h-4 w-4 text-blue-600" />
            <span>Compose New Message</span>
            <span className="ml-auto text-[10px] font-mono text-zinc-400 bg-zinc-100 px-1.5 py-0.5 rounded">
              C
            </span>
          </CommandItem>
          <CommandItem onSelect={handleRefresh} className="cursor-pointer">
            <RefreshCw className="mr-2 h-4 w-4 text-emerald-600" />
            <span>Synchronize Mailbox</span>
          </CommandItem>
          <CommandItem onSelect={handleRules} className="cursor-pointer">
            <Sliders className="mr-2 h-4 w-4 text-purple-600" />
            <span>Visual Sieve Filter Rules</span>
          </CommandItem>
          <CommandItem onSelect={handleShortcuts} className="cursor-pointer">
            <Keyboard className="mr-2 h-4 w-4 text-amber-600" />
            <span>Keyboard Shortcuts Help</span>
            <span className="ml-auto text-[10px] font-mono text-zinc-400 bg-zinc-100 px-1.5 py-0.5 rounded">
              ?
            </span>
          </CommandItem>
          <CommandItem onSelect={handleEmptyTrash} className="cursor-pointer text-red-600">
            <Trash2 className="mr-2 h-4 w-4 text-red-500" />
            <span>Empty Trash Now</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        {/* Folder Navigation */}
        <CommandGroup heading="Jump to Folder">
          <CommandItem onSelect={() => handleFolderSelect('inbox')} className="cursor-pointer">
            <Inbox className="mr-2 h-4 w-4 text-zinc-600" />
            <span>Inbox</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('starred')} className="cursor-pointer">
            <Star className="mr-2 h-4 w-4 text-amber-500" />
            <span>Starred</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('snoozed')} className="cursor-pointer">
            <Clock className="mr-2 h-4 w-4 text-indigo-500" />
            <span>Snoozed</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('sent')} className="cursor-pointer">
            <Send className="mr-2 h-4 w-4 text-zinc-600" />
            <span>Sent</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('drafts')} className="cursor-pointer">
            <FileEdit className="mr-2 h-4 w-4 text-zinc-600" />
            <span>Drafts</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('archive')} className="cursor-pointer">
            <Archive className="mr-2 h-4 w-4 text-zinc-600" />
            <span>Archive</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('spam')} className="cursor-pointer">
            <AlertOctagon className="mr-2 h-4 w-4 text-zinc-600" />
            <span>Spam</span>
          </CommandItem>
          <CommandItem onSelect={() => handleFolderSelect('trash')} className="cursor-pointer">
            <Trash2 className="mr-2 h-4 w-4 text-zinc-600" />
            <span>Trash</span>
          </CommandItem>
        </CommandGroup>

        {aliases.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Filter by Alias / Identity">
              <CommandItem onSelect={() => handleAlias(null)} className="cursor-pointer">
                <AtSign className="mr-2 h-4 w-4 text-blue-500" />
                <span>Show All Inboxes (Unified View)</span>
              </CommandItem>
              {aliases.map((alias) => (
                <CommandItem
                  key={alias}
                  onSelect={() => handleAlias(alias)}
                  className="cursor-pointer"
                >
                  <AtSign className="mr-2 h-4 w-4 text-zinc-500" />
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
