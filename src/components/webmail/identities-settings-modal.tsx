"use client";

import React, { useState, useEffect } from 'react';
import { useRevletMail } from '@/context/revlet-mail-context';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { Check, AtSign, ShieldCheck, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

export function IdentitiesSettingsModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { sortedJmapIdentities, updateIdentityProfile, activeMailbox } =
    useRevletMail();
  const { toast } = useToast();

  const [selectedId, setSelectedId] = useState<string>('');
  const [displayName, setDisplayName] = useState('');
  const [signatureHtml, setSignatureHtml] = useState('');

  useEffect(() => {
    if (sortedJmapIdentities.length > 0 && !selectedId) {
      const first = sortedJmapIdentities[0];
      setSelectedId(first.id);
      setDisplayName(first.name);
      setSignatureHtml(first.htmlSignature);
    }
  }, [sortedJmapIdentities, selectedId]);

  const currentIdentity =
    sortedJmapIdentities.find((i) => i.id === selectedId) ||
    sortedJmapIdentities[0];

  const handleSelectIdentity = (id: string) => {
    setSelectedId(id);
    const found = sortedJmapIdentities.find((i) => i.id === id);
    if (found) {
      setDisplayName(found.name);
      setSignatureHtml(found.htmlSignature);
    }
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
    toast({
      title: 'JMAP Identity Updated (Identity/set)',
      description: `Saved custom display name & signature for <${currentIdentity.email}>.`,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden bg-white border-slate-200">
        <DialogHeader className="px-6 py-4 bg-slate-50 border-b border-slate-200">
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="font-headline text-lg font-bold text-slate-900">
                Aliases &amp; JMAP Send-As Identities
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 mt-0.5">
                Customize the Display Name and Email Signature independently for your Primary Email (
                <code className="font-mono text-slate-700">{activeMailbox?.primary_email}</code>) and
                each assigned 1-to-1 Alias via Stalwart JMAP <code className="font-mono">Identity/set</code>.
              </DialogDescription>
            </div>
            <Badge
              variant="outline"
              className="bg-blue-50 text-blue-700 border-blue-200 text-[11px] font-mono"
            >
              RFC 8621 Identity/set
            </Badge>
          </div>
        </DialogHeader>

        <div className="grid grid-cols-1 md:grid-cols-12 min-h-[380px]">
          {/* Left Rail: Sorted JMAP Identities List */}
          <div className="md:col-span-5 border-r border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
            <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
              Active Mailbox Identities ({sortedJmapIdentities.length})
            </div>
            {sortedJmapIdentities.map((identity) => {
              const isSelected = currentIdentity?.id === identity.id;
              return (
                <button
                  key={identity.id}
                  type="button"
                  onClick={() => handleSelectIdentity(identity.id)}
                  className={cn(
                    'w-full text-left p-2.5 rounded-lg border transition-all flex flex-col gap-1',
                    isSelected
                      ? 'bg-white border-slate-300 shadow-xs'
                      : 'border-transparent hover:bg-slate-100/80'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {identity.name}
                    </span>
                    <span
                      className={cn(
                        'text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0',
                        identity.isPrimary
                          ? 'bg-slate-900 text-white'
                          : 'bg-blue-50 text-blue-700 border border-blue-200'
                      )}
                    >
                      {identity.isPrimary ? 'Primary Default' : '1-to-1 Alias'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 truncate">
                    <AtSign className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{identity.email}</span>
                  </div>
                </button>
              );
            })}

            <div className="mt-4 p-2.5 rounded-lg bg-blue-50/70 border border-blue-200/70 text-[11px] text-blue-900 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>Stalwart Reverse-ID Sort Active</span>
              </div>
              <p className="text-blue-800/90 leading-relaxed">
                Identities are automatically sorted so your primary address matching{' '}
                <code className="font-mono">session.username</code> is always the default &ldquo;From&rdquo; identity.
              </p>
            </div>
          </div>

          {/* Right Form: Display Name & HTML Signature Editor */}
          {currentIdentity && (
            <div className="md:col-span-7 p-5 space-y-4 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">
                    Envelope From Address (Verified in Stalwart Principal Directory)
                  </Label>
                  <div className="h-9 px-3 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-between text-xs font-mono text-slate-600">
                    <span>{currentIdentity.email}</span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-sans font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      DKIM &amp; SES Verified
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">
                    Sender Display Name (Shown in Recipient Inbox)
                  </Label>
                  <Input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Office of the Principal"
                    className="h-9 text-xs bg-white border-slate-200"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">
                    Identity Email Signature (HTML / Rich Text)
                  </Label>
                  <Textarea
                    value={signatureHtml}
                    onChange={(e) => setSignatureHtml(e.target.value)}
                    rows={4}
                    className="text-xs font-mono bg-white border-slate-200"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                    Live Signature Render Preview
                  </span>
                  <div
                    className="p-3 rounded-lg border border-slate-200 bg-slate-50/60 text-xs"
                    dangerouslySetInnerHTML={{ __html: signatureHtml }}
                  />
                </div>
              </div>

              <DialogFooter className="pt-4 border-t border-slate-100 flex items-center justify-between">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenChange(false)}
                  className="text-xs"
                >
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSave}
                  className="bg-slate-900 hover:bg-black text-white font-bold text-xs gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Identity Settings</span>
                </Button>
              </DialogFooter>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
