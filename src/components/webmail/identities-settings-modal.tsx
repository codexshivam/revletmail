"use client";

import React, { useState, useEffect } from 'react';
import { useRevletMail } from '@/context/revlet-mail-context';
import { sanitizeEmailHtml } from '@/lib/html-sanitizer';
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
    fetch('/api/mail/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identityOverrides: {
          [currentIdentity.email.toLowerCase()]: {
            displayName: displayName.trim(),
            signatureHtml: signatureHtml.trim(),
          },
        },
      }),
    }).catch(() => {});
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
        <DialogContent className="max-w-2xl p-0 overflow-hidden bg-white border-slate-200 shadow-xl rounded-xl">
          <DialogHeader className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-row items-center justify-between">
            <div>
              <DialogTitle className="text-base font-bold text-slate-950 tracking-tight">
                Account Settings
              </DialogTitle>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Manage your mailbox identities, display names, and email signatures
              </p>
            </div>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-12 min-h-[360px]">
            {/* Left Rail: Mailboxes list */}
            <div className="md:col-span-5 border-r border-slate-200 bg-slate-50/80 p-3.5 space-y-2">
              <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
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
                      'w-full text-left p-3 rounded-lg border transition-all flex flex-col gap-1',
                      isSelected
                        ? 'bg-white border-blue-600 shadow-xs ring-1 ring-blue-600/20'
                        : 'border-slate-200/80 bg-white/70 hover:bg-white hover:border-slate-300'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-950 truncate">
                        {identity.name || identity.email}
                      </span>
                      {identity.isPrimary && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-600 text-white shrink-0">
                          Primary
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-600 font-medium truncate">
                      <AtSign className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="truncate">{identity.email}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Form: Display Name & Email Signature */}
            {currentIdentity && (
              <div className="md:col-span-7 p-6 space-y-4 flex flex-col justify-between">
                <div className="space-y-4">
                  {/* Email Address */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-800">
                      Email Address
                    </Label>
                    <div className="h-9 px-3 rounded-lg border border-slate-300 bg-slate-100/70 flex items-center text-xs font-mono font-medium text-slate-800">
                      <span>{currentIdentity.email}</span>
                    </div>
                  </div>

                  {/* Account Name */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-800">
                      Account Name
                    </Label>
                    <Input
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. John Doe"
                      className="h-9 text-xs font-medium bg-white border-slate-300 focus:border-blue-600 focus:ring-1 focus:ring-blue-600/30 rounded-lg text-slate-950"
                    />
                  </div>

                  {/* Email Signature */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-800">
                      Email Signature
                    </Label>
                    <Textarea
                      value={signatureHtml}
                      onChange={(e) => setSignatureHtml(e.target.value)}
                      rows={4}
                      placeholder="Add an optional email signature..."
                      className="text-xs font-normal bg-white border-slate-300 focus:border-blue-600 focus:ring-1 focus:ring-blue-600/30 rounded-lg text-slate-950 resize-none leading-relaxed"
                    />
                  </div>

                  {/* Optional Live Signature Preview (only if signature is present) */}
                  {signatureHtml.trim() && (
                    <div className="space-y-1.5 pt-1">
                      <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Signature Preview
                      </span>
                      <div
                        className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 text-xs text-slate-800"
                        dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(signatureHtml) }}
                      />
                    </div>
                  )}
                </div>

                <DialogFooter className="pt-4 border-t border-slate-200 flex items-center justify-between sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAttemptClose}
                    className="h-9 text-xs font-semibold border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-950 rounded-lg px-4"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSave}
                    className="h-9 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-5 rounded-lg shadow-xs transition-all"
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
