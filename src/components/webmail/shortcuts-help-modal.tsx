"use client";

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ShortcutsHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ShortcutsHelpModal({ isOpen, onClose }: ShortcutsHelpModalProps) {
  const shortcutSections = [
    {
      title: 'Thread navigation',
      items: [
        { key: 'j', desc: 'Navigate to next email thread' },
        { key: 'k', desc: 'Navigate to previous email thread' },
        { key: 'x', desc: 'Select or deselect active thread' },
        { key: 'u', desc: 'Return to thread list' },
      ],
    },
    {
      title: 'Email actions',
      items: [
        { key: 'e', desc: 'Archive active thread(s)' },
        { key: '#', desc: 'Delete or trash thread(s)' },
        { key: 's', desc: 'Star or unstar active thread' },
        { key: 'r', desc: 'Reply to open conversation' },
      ],
    },
    {
      title: 'Search & tools',
      items: [
        { key: '/', desc: 'Focus email search bar' },
        { key: '⌘ / Ctrl + K', desc: 'Open Command Palette' },
        { key: '?', desc: 'Toggle keyboard shortcuts guide' },
      ],
    },
  ];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-4xl h-[75vh] max-h-[75vh] flex flex-col p-0 overflow-hidden bg-card text-foreground border border-border shadow-2xl rounded-panel [&>button]:hidden">
        <div className="px-6 py-4 border-b border-border bg-card flex items-center justify-between shrink-0">
          <div className="text-left">
            <DialogTitle className="text-base font-semibold text-foreground">
              Keyboard shortcuts
            </DialogTitle>
            <p className="text-xs text-muted-foreground font-normal mt-0.5">
              Navigate and manage mail without leaving the keyboard.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close shortcuts"
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6 bg-background">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {shortcutSections.map((section) => (
              <div key={section.title} className="space-y-2 text-left">
                <h4 className="text-xs font-semibold text-foreground px-1">
                  {section.title}
                </h4>
                <div className="rounded-panel border border-border divide-y divide-border bg-card overflow-hidden">
                  {section.items.map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 p-3 text-xs hover:bg-muted/60 transition-colors"
                    >
                      <span className="text-muted-foreground font-medium leading-tight">
                        {item.desc}
                      </span>
                      <kbd className="px-2 py-1 text-xs font-mono font-semibold bg-muted text-foreground border border-border rounded shrink-0">
                        {item.key}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="px-6 py-3 border-t border-border bg-card flex items-center justify-between text-xs text-muted-foreground shrink-0">
          <span>Press <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-xs font-mono font-semibold text-foreground">?</kbd> anytime to open this guide</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
