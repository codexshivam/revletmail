'use client';

import React from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface PreviewAttachmentState {
  name: string;
  url: string;
  type: string;
}

export function PermanentDeleteDialog({
  pendingDeleteCount,
  isDeleting,
  onCancel,
  onConfirm,
}: {
  pendingDeleteCount: number;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={pendingDeleteCount > 0}
      onOpenChange={(open) => {
        if (!open && !isDeleting) onCancel();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-xl">
        <DialogHeader>
          <DialogTitle>
            {pendingDeleteCount === 1
              ? 'Delete this message?'
              : `Delete ${pendingDeleteCount} messages?`}
          </DialogTitle>
          <DialogDescription>Deleted messages can’t be recovered.</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <button
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className="min-h-11 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onConfirm}
            className="min-h-11 rounded-lg bg-red-700 px-4 text-sm font-medium text-primary-foreground hover:bg-red-800 disabled:opacity-50"
          >
            {isDeleting ? 'Deleting…' : 'Delete forever'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SignOutConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm bg-card border border-border">
        <DialogHeader>
          <DialogTitle className="font-headline text-base font-semibold text-foreground">
            Sign out of RevletMail?
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
            You will need to sign in again to access your mailbox.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="h-8 text-xs"
            onClick={onConfirm}
          >
            Sign Out
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AttachmentPreviewDialog({
  previewAttachment,
  onClose,
}: {
  previewAttachment: PreviewAttachmentState | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={Boolean(previewAttachment)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-4xl w-[94vw] max-h-[88vh] flex flex-col p-0 overflow-hidden bg-card">
        <DialogHeader className="min-h-12 pl-4 pr-12 py-2.5 border-b border-border flex flex-row items-center justify-between gap-3 space-y-0">
          <DialogTitle className="text-sm font-semibold text-foreground truncate">
            {previewAttachment?.name}
          </DialogTitle>
          {previewAttachment && (
            <a
              href={previewAttachment.url.replace(/&inline=1$/, '')}
              download={previewAttachment.name}
              className="h-7 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium inline-flex items-center gap-1.5 hover:bg-primary/90 shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </a>
          )}
        </DialogHeader>
        <div className="flex-1 overflow-auto bg-muted flex items-center justify-center p-4 min-h-[320px]">
          {previewAttachment &&
          (/svg/i.test(previewAttachment.type) || /\.svg$/i.test(previewAttachment.name)) ? (
            <p className="p-4 text-sm">Download this SVG to view it.</p>
          ) : previewAttachment &&
            (/^image\//i.test(previewAttachment.type) ||
              /\.(png|jpe?g|gif|webp|svg)$/i.test(previewAttachment.name)) ? (
            <img
              src={previewAttachment.url}
              alt={previewAttachment.name}
              className="max-w-full max-h-[72vh] object-contain rounded shadow-sm bg-card"
            />
          ) : previewAttachment ? (
            <iframe
              src={previewAttachment.url}
              title={previewAttachment.name}
              className="w-full h-[72vh] border-0 rounded bg-card"
            />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
