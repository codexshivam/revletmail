"use client";

import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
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
  RefreshCw,
  AtSign,
  Settings,
} from 'lucide-react';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectFolder: (folder: JmapFolderRole | 'scheduled') => void;
  onOpenCompose: () => void;
  onOpenRules: () => void;
  onOpenShortcuts: () => void;
  onOpenSettings?: () => void;
  onRefresh: () => void;
  aliases: string[];
  onSelectAlias: (alias: string | null) => void;
}

const RECENT_COMMANDS_KEY = 'revletmail_command_palette_recent';

interface CommandDef {
  id: string;
  label: string;
  shortcut?: string | null;
  icon: React.ReactNode;
  iconClassName?: string;
  onSelect: () => void;
  group: 'actions' | 'folders' | 'aliases';
  folder?: JmapFolderRole | 'scheduled';
  alias?: string | null;
  disabled?: boolean;
}

function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 0;
  if (t.includes(q)) return 100 + q.length - Math.min(t.indexOf(q), 99);
  let score = 0;
  let j = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === q[j]) {
      score += 1;
      j++;
      if (j === q.length) break;
    }
  }
  return j === q.length ? score : -1;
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
  aliases,
  onSelectAlias,
}: CommandPaletteProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [recentCommands, setRecentCommands] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_COMMANDS_KEY);
      const stored = raw ? JSON.parse(raw) : [];
      if (Array.isArray(stored)) return stored.filter(id => typeof id === 'string').slice(0, 3);
    } catch {}
    return [];
  });

  const addRecent = useCallback((id: string) => {
    setRecentCommands((prev) => {
      const next = [id, ...prev.filter((x) => x !== id)].slice(0, 3);
      try {
        localStorage.setItem(RECENT_COMMANDS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const allCommands: CommandDef[] = useMemo(() => [
    { id: 'compose', label: 'Compose New Message', shortcut: '⌘N', icon: <Plus className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onOpenCompose(); onClose(); addRecent('compose'); }, group: 'actions' },
    { id: 'settings', label: 'Open Settings', shortcut: '⌘,', icon: <Settings className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { if (onOpenSettings) { onOpenSettings(); onClose(); } addRecent('settings'); }, group: 'actions', disabled: !onOpenSettings },
    { id: 'refresh', label: 'Synchronize Mailbox', shortcut: null, icon: <RefreshCw className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onRefresh(); onClose(); addRecent('refresh'); }, group: 'actions' },
    { id: 'rules', label: 'Email Filter Rules', shortcut: null, icon: <Sliders className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onOpenRules(); onClose(); addRecent('rules'); }, group: 'actions' },
    { id: 'shortcuts', label: 'Keyboard Shortcuts Help', shortcut: '?', icon: <Keyboard className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onOpenShortcuts(); onClose(); addRecent('shortcuts'); }, group: 'actions' },
    { id: 'inbox', label: 'Inbox', shortcut: null, icon: <Inbox className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onSelectFolder('inbox'); onClose(); addRecent('inbox'); }, group: 'folders', folder: 'inbox' },
    { id: 'starred', label: 'Starred', shortcut: null, icon: <Star className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onSelectFolder('starred'); onClose(); addRecent('starred'); }, group: 'folders', folder: 'starred' },
    { id: 'snoozed', label: 'Snoozed', shortcut: null, icon: <Clock className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onSelectFolder('snoozed'); onClose(); addRecent('snoozed'); }, group: 'folders', folder: 'snoozed' },
    { id: 'sent', label: 'Sent', shortcut: null, icon: <Send className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onSelectFolder('sent'); onClose(); addRecent('sent'); }, group: 'folders', folder: 'sent' },
    { id: 'scheduled', label: 'Scheduled', shortcut: null, icon: <Clock className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onSelectFolder('scheduled'); onClose(); addRecent('scheduled'); }, group: 'folders', folder: 'scheduled' },
    { id: 'drafts', label: 'Drafts', shortcut: null, icon: <FileEdit className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onSelectFolder('drafts'); onClose(); addRecent('drafts'); }, group: 'folders', folder: 'drafts' },
    { id: 'archive', label: 'Archive', shortcut: null, icon: <Archive className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onSelectFolder('archive'); onClose(); addRecent('archive'); }, group: 'folders', folder: 'archive' },
    { id: 'spam', label: 'Spam', shortcut: null, icon: <AlertOctagon className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onSelectFolder('spam'); onClose(); addRecent('spam'); }, group: 'folders', folder: 'spam' },
    { id: 'trash', label: 'Trash', shortcut: null, icon: <Trash2 className="size-4 text-muted-foreground" />, iconClassName: 'text-muted-foreground', onSelect: () => { onSelectFolder('trash'); onClose(); addRecent('trash'); }, group: 'folders', folder: 'trash' },
  ], [onOpenCompose, onClose, onOpenSettings, onRefresh, onOpenRules, onOpenShortcuts, onSelectFolder, addRecent]);

  const aliasCommands: CommandDef[] = useMemo(() =>
    (aliases.length ? [{ id: 'alias-all', label: 'Show all inboxes', icon: <AtSign className="size-4 text-muted-foreground" />, group: 'aliases' as const,
      onSelect: () => { onSelectAlias(null); onClose(); addRecent('alias-all'); },
    }] as CommandDef[] : []).concat(aliases.map((alias): CommandDef => ({
      id: `alias-${alias}`,
      label: alias,
      shortcut: null,
      icon: <AtSign className="size-4 text-muted-foreground" />,
      iconClassName: 'text-muted-foreground',
      onSelect: () => { onSelectAlias(alias); onClose(); addRecent(`alias-${alias}`); },
      group: 'aliases',
      alias,
    }))), [aliases, onSelectAlias, onClose, addRecent]);

  const commands = [...allCommands, ...aliasCommands].filter(command => !command.disabled);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const query = deferredSearchQuery.trim();
  const recent = query ? [] : recentCommands.flatMap(id => commands.filter(command => command.id === id));
  const matches = query ? commands.map(command => ({
    command,
    score: Math.max(fuzzyScore(query, command.label), fuzzyScore(query, command.shortcut ?? '')),
  })).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.command.label.localeCompare(b.command.label))
    .map(item => item.command) : [];
  const groups = [
    { heading: 'Recent', items: recent },
    ...(['actions', 'folders', 'aliases'] as const).map(group => ({
      heading: { actions: 'Actions', folders: 'Folders', aliases: 'Aliases' }[group],
      items: commands.filter(command => command.group === group && !recent.includes(command)),
    })),
  ];

  useEffect(() => { if (!isOpen) setSearchQuery(''); }, [isOpen]);

  const renderCommand = (command: CommandDef) => (
    <CommandItem key={command.id} value={command.id} onSelect={command.onSelect}
      className="group cursor-pointer gap-2 [&_svg]:!mr-0 [&_svg]:!size-4 [&_svg]:!text-current">
      {command.icon}
      <span className="min-w-0 truncate">{command.label}</span>
      {command.shortcut && <kbd className="ml-auto shrink-0 font-mono text-xs opacity-75">{command.shortcut}</kbd>}
    </CommandItem>
  );

  return (
    <CommandDialog open={isOpen} onOpenChange={open => { if (!open) onClose(); }} shouldFilter={false}>
      <CommandInput placeholder="Search commands and folders…" aria-label="Search commands" value={searchQuery} onValueChange={setSearchQuery} />
      <CommandList>
        <CommandEmpty>No matching commands. Try a folder name, “compose”, or “settings”.</CommandEmpty>
        {query ? matches.map(renderCommand) : groups.filter(group => group.items.length > 0).map(group => (
          <CommandGroup key={group.heading} heading={group.heading}>{group.items.map(renderCommand)}</CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
