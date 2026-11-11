"use client";

import React, { useState, useEffect } from 'react';
import { useRevletMail } from '@/context/revlet-mail-context';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { Check, AtSign, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export function IdentitiesSettingsModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { sortedJmapIdentities, updateIdentityProfile } = useRevletMail();
  const { toast } = useToast();

  const [selectedId, setSelectedId] = useState<string>('');
  const [displayName, setDisplayName] = useState('');
  const [signatureHtml, setSignatureHtml] = useState('');

  // Track original values to detect unsaved edits
  const [initialDisplayName, setInitialDisplayName] = useState('');
  const [initialSignatureHtml, setInitialSignatureHtml] = useState('');
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  useEffect(() => {
    if (sortedJmapIdentities.length > 0 && !selectedId) {
      const first = sortedJmapIdentities[0];
      setSelectedId(first.id);
      setDisplayName(first.name || '');
      setSignatureHtml(first.htmlSignature || '');
      setInitialDisplayName(first.name || '');
      setInitialSignatureHtml(first.htmlSignature || '');
    }
  }, [sortedJmapIdentities, selectedId]);

  const currentIdentity =
    sortedJmapIdentities.find((i) => i.id === selectedId) ||
    sortedJmapIdentities[0];

  const hasUnsavedChanges =
    displayName !== initialDisplayName || signatureHtml !== initialSignatureHtml;

  const handleSelectIdentity = (id: string) => {
    if (hasUnsavedChanges) {
      // Prompt before switching if changes exist
      if (!window.confirm('You have unsaved changes. Switch mailbox without saving?')) {
        return;
      }
    }
    setSelectedId(id);
    const found = sortedJmapIdentities.find((i) => i.id === id);
    if (found) {
      setDisplayName(found.name || '');
      setSignatureHtml(found.htmlSignature || '');
      setInitialDisplayName(found.name || '');
      setInitialSignatureHtml(found.htmlSignature || '');
    }
  };

  const handleAttemptClose = () => {
    if (hasUnsavedChanges) {
      setShowDiscardConfirm(true);
    } else {
      onOpenChange(false);
    }
  };

  const handleConfirmDiscard = () => {
    setShowDiscardConfirm(false);
    if (currentIdentity) {
      setDisplayName(initialDisplayName);
      setSignatureHtml(initialSignatureHtml);
    }
    onOpenChange(false);
  };

  const handleSave = () => {
    if (!currentIdentity) return;
    updateIdentityProfile({
      identityId: currentIdentity.id,
      isPrimary: currentIdentity.isPrimary,
      aliasId: currentIdentity.aliasId,
      displayName,
      signatureHtml,
    });
    setInitialDisplayName(displayName);
    setInitialSignatureHtml(signatureHtml);
    toast({
      title: 'Settings saved',
      description: `Updated profile for <${currentIdentity.email}>.`,
    });
    onOpenChange(false);
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            handleAttemptClose();
          } else {
            onOpenChange(true);
          }
        }}
      >
        <DialogContent className="max-w-2xl p-0 overflow-hidden bg-white border-zinc-200 shadow-md">
          <DialogHeader className="px-5 py-3.5 border-b border-zinc-200 flex flex-row items-center justify-between">
            <DialogTitle className="text-sm font-semibold text-zinc-900">
              Settings
            </DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-12 min-h-[340px]">
            {/* Left Rail: Mailboxes list */}
            <div className="md:col-span-5 border-r border-zinc-200 bg-zinc-50/70 p-3 space-y-1.5">
              <div className="px-2 py-1 text-[11px] font-medium text-zinc-400">
                Active Mailboxes
              </div>
              {sortedJmapIdentities.map((identity) => {
                const isSelected = currentIdentity?.id === identity.id;
                return (
                  <button
                    key={identity.id}
                    type="button"
                    onClick={() => handleSelectIdentity(identity.id)}
                    className={cn(
                      'w-full text-left p-2.5 rounded-md border transition-colors flex flex-col gap-1',
                      isSelected
                        ? 'bg-white border-zinc-300 shadow-xs'
                        : 'border-transparent hover:bg-zinc-200/50'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-900 truncate">
                        {identity.name || identity.email}
                      </span>
                      {identity.isPrimary && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-900 text-white shrink-0">
                          Primary
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-500 truncate">
                      <AtSign className="w-3 h-3 text-zinc-400 shrink-0" />
                      <span className="truncate">{identity.email}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Form: Display Name & Email Signature */}
            {currentIdentity && (
              <div className="md:col-span-7 p-5 space-y-4 flex flex-col justify-between">
                <div className="space-y-4">
                  {/* Email Address */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-zinc-700">
                      Email Address
                    </Label>
                    <div className="h-9 px-3 rounded-md border border-zinc-200 bg-zinc-50/70 flex items-center text-xs font-mono text-zinc-700">
                      <span>{currentIdentity.email}</span>
                    </div>
                  </div>

                  {/* Account Name */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-zinc-700">
                      Account Name
                    </Label>
                    <Input
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. John Doe"
                      className="h-9 text-xs bg-white border-zinc-200"
                    />
                  </div>

                  {/* Email Signature */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-zinc-700">
                      Email Signature
                    </Label>
                    <Textarea
                      value={signatureHtml}
                      onChange={(e) => setSignatureHtml(e.target.value)}
                      rows={4}
                      placeholder="Add an optional email signature..."
                      className="text-xs font-normal bg-white border-zinc-200 resize-none leading-relaxed"
                    />
                  </div>

                  {/* Optional Live Signature Preview (only if signature is present) */}
                  {signatureHtml.trim() && (
                    <div className="space-y-1.5 pt-1">
                      <span className="text-[10px] font-medium text-zinc-400">
                        Signature Preview
                      </span>
                      <div
                        className="p-3 rounded border border-zinc-200 bg-zinc-50 text-xs text-zinc-700"
                        dangerouslySetInnerHTML={{ __html: signatureHtml }}
                      />
                    </div>
                  )}
                </div>

                <DialogFooter className="pt-4 border-t border-zinc-100 flex items-center justify-between sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAttemptClose}
                    className="h-8 text-xs text-zinc-700"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSave}
                    className="h-8 bg-zinc-900 hover:bg-black text-white font-medium text-xs px-4"
                  >
                    Save
                  </Button>
                </DialogFooter>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Discard confirmation popup */}
      <AlertDialog open={showDiscardConfirm} onOpenChange={setShowDiscardConfirm}>
        <AlertDialogContent className="bg-white border-zinc-200 max-w-sm p-5">
          <AlertDialogHeader className="space-y-1.5">
            <AlertDialogTitle className="text-sm font-semibold text-zinc-900">
              Discard unsaved changes?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-zinc-500">
              You have unsaved changes to your account settings. Are you sure you want to discard them?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="pt-3 gap-2 sm:gap-2">
            <AlertDialogCancel
              onClick={() => setShowDiscardConfirm(false)}
              className="h-8 text-xs font-normal"
            >
              Continue editing
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDiscard}
              className="h-8 text-xs font-medium bg-red-600 hover:bg-red-700 text-white"
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
