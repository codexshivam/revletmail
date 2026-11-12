"use client";

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Keyboard } from 'lucide-react';

interface ShortcutsHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ShortcutsHelpModal({ isOpen, onClose }: ShortcutsHelpModalProps) {
  const shortcutSections = [
    {
      title: 'Thread Navigation',
      items: [
        { key: 'j', desc: 'Navigate to next email thread in list' },
        { key: 'k', desc: 'Navigate to previous email thread in list' },
        { key: 'x', desc: 'Select or deselect active thread checkbox' },
        { key: 'u', desc: 'Deselect thread / Return to conversation list' },
      ],
    },
    {
      title: 'Email Actions',
      items: [
        { key: 'e', desc: 'Archive active or selected thread(s)' },
        { key: '#', desc: 'Delete / Trash active or selected thread(s)' },
        { key: 's', desc: 'Star or unstar active thread' },
        { key: 'r', desc: 'Reply to open conversation' },
        { key: 'c', desc: 'Open compose window for a new email' },
      ],
    },
    {
      title: 'Application & Search',
      items: [
        { key: '/', desc: 'Focus email search bar' },
        { key: 'Cmd / Ctrl + K', desc: 'Open Command Palette' },
        { key: '?', desc: 'Show this keyboard shortcuts guide' },
      ],
    },
  ];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-blue-100 rounded-lg text-blue-700">
              <Keyboard className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold text-zinc-900">
                Gmail-Parity Keyboard Shortcuts
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-500">
                Speed up your workflow using rapid single-key shortcuts.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {shortcutSections.map((section) => (
            <div key={section.title} className="space-y-2">
              <h4 className="text-xs font-semibold text-zinc-700 uppercase tracking-wider">
                {section.title}
              </h4>
              <div className="rounded-lg border border-zinc-200 divide-y divide-zinc-100 bg-white">
                {section.items.map((item) => (
                  <div key={item.key} className="flex items-center justify-between p-2.5 text-xs">
                    <span className="text-zinc-600">{item.desc}</span>
                    <kbd className="px-2 py-1 text-[11px] font-mono font-semibold bg-zinc-100 text-zinc-800 border border-zinc-300 rounded shadow-sm">
                      {item.key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
