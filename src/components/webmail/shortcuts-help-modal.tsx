"use client";

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Keyboard, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ShortcutsHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ShortcutsHelpModal({ isOpen, onClose }: ShortcutsHelpModalProps) {
  const shortcutSections = [
    {
      title: 'Thread Navigation',
      items: [
        { key: 'j', desc: 'Navigate to next email thread' },
        { key: 'k', desc: 'Navigate to previous email thread' },
        { key: 'x', desc: 'Select or deselect active thread' },
        { key: 'u', desc: 'Return to thread list' },
      ],
    },
    {
      title: 'Email Actions',
      items: [
        { key: 'e', desc: 'Archive active thread(s)' },
        { key: '#', desc: 'Delete / Trash thread(s)' },
        { key: 's', desc: 'Star or unstar active thread' },
        { key: 'r', desc: 'Reply to open conversation' },
        { key: 'c', desc: 'Compose new email' },
      ],
    },
    {
      title: 'Search & Tools',
      items: [
        { key: '/', desc: 'Focus email search bar' },
        { key: '⌘ / Ctrl + K', desc: 'Open Command Palette' },
        { key: '?', desc: 'Toggle keyboard shortcuts guide' },
      ],
    },
  ];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[92vw] max-w-4xl h-[75vh] max-h-[75vh] flex flex-col p-0 overflow-hidden bg-white text-zinc-900 border border-slate-200 shadow-2xl rounded-2xl [&>button]:hidden">
        {/* Header with Title and Prominent X Close Button */}
        <div className="px-6 py-4 border-b border-slate-200/80 bg-white flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-blue-50 text-blue-600 rounded-lg border border-blue-100">
              <Keyboard className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900 font-headline">
                Keyboard Shortcuts
              </DialogTitle>
              <p className="text-xs text-slate-500 font-normal">
                Speed up your workflow using rapid single-key Gmail shortcuts.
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

        {/* Wide 3-Column Shortcuts Grid */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {shortcutSections.map((section) => (
              <div key={section.title} className="space-y-2.5">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider px-1">
                  {section.title}
                </h4>
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white shadow-2xs overflow-hidden">
                  {section.items.map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between p-3 text-xs hover:bg-slate-50/60 transition-colors"
                    >
                      <span className="text-slate-600 font-medium pr-2 leading-tight">
                        {item.desc}
                      </span>
                      <kbd className="px-2 py-1 text-[11px] font-mono font-semibold bg-slate-100 text-slate-800 border border-slate-300 rounded shadow-2xs shrink-0">
                        {item.key}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <span>Press <kbd className="px-1.5 py-0.5 bg-slate-200 border border-slate-300 rounded text-[10px] font-mono font-semibold text-slate-700">?</kbd> anytime to open this guide</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-8 text-xs font-medium border-slate-300 text-slate-700 hover:bg-slate-100"
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
