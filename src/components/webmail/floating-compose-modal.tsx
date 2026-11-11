"use client";

import React, { useState, useMemo } from 'react';
import { useRevletMail } from '@/context/revlet-mail-context';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  X,
  Minimize2,
  Maximize2,
  Send,
  Paperclip,
  Sparkles,
  ShieldCheck,
  UserCheck,
  AtSign,
  Users,
  FileText,
  Trash2,
} from 'lucide-react';
import { JmapAttachment } from '@/types/schema';
import { cn } from '@/lib/utils';

export function FloatingComposeModal() {
  const {
    composeState,
    closeCompose,
    updateComposeState,
    sortedJmapIdentities,
    orgMailboxes,
    orgEmailAliases,
    orgGroupAliases,
    sendOutboundEmail,
    activeOrg,
  } = useRevletMail();
  const { toast } = useToast();

  const [isMinimized, setIsMinimized] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [recipientInput, setRecipientInput] = useState('');
  const [ccInput, setCcInput] = useState('');
  const [bccInput, setBccInput] = useState('');
  const [attachments, setAttachments] = useState<JmapAttachment[]>([]);
  const [showDirectorySuggestions, setShowDirectorySuggestions] = useState(false);

  // Selected JMAP Identity (PRD 4.1.2: Defaults to sortedJmapIdentities[0] which is primary_email)
  const selectedIdentity = useMemo(() => {
    return (
      sortedJmapIdentities.find((id) => id.id === composeState.fromIdentityId) ||
      sortedJmapIdentities[0]
    );
  }, [sortedJmapIdentities, composeState.fromIdentityId]);

  // Directory auto-complete suggestions (Mailboxes + 1-to-1 Aliases + 1-to-Many Group Lists)
  const directorySuggestions = useMemo(() => {
    const q = recipientInput.trim().toLowerCase();
    const items: { label: string; email: string; kind: 'MAILBOX' | 'ALIAS' | 'GROUP' }[] = [
      ...orgMailboxes.map((m) => ({
        label: `${m.display_name} (${m.department_group})`,
        email: m.primary_email,
        kind: 'MAILBOX' as const,
      })),
      ...orgEmailAliases.map((a) => ({
        label: `${a.display_name}`,
        email: a.alias_email,
        kind: 'ALIAS' as const,
      })),
      ...orgGroupAliases.map((g) => ({
        label: `${g.name} (${g.member_emails.length} members)`,
        email: g.group_email,
        kind: 'GROUP' as const,
      })),
    ];

    if (!q) return items.slice(0, 6);
    return items
      .filter(
        (item) =>
          item.email.toLowerCase().includes(q) ||
          item.label.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [recipientInput, orgMailboxes, orgEmailAliases, orgGroupAliases]);

  if (!composeState.isOpen || !selectedIdentity) return null;

  const addRecipientChip = (email: string) => {
    const cleaned = email.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) return;
    if (!composeState.to.includes(cleaned)) {
      updateComposeState({ to: [...composeState.to, cleaned] });
    }
    setRecipientInput('');
    setShowDirectorySuggestions(false);
  };

  const removeRecipientChip = (email: string) => {
    updateComposeState({
      to: composeState.to.filter((t) => t !== email),
    });
  };

  const handleAttachSampleFile = () => {
    const fileNames = [
      { name: 'Academic_Calendar_2026_Revlet.pdf', type: 'application/pdf', size: 642800 },
      { name: 'Department_Budget_Allocation.xlsx', type: 'application/vnd.ms-excel', size: 318400 },
      { name: 'Accreditation_Brief_Signed.pdf', type: 'application/pdf', size: 912000 },
    ];
    const pick = fileNames[attachments.length % fileNames.length];
    const newBlob: JmapAttachment = {
      blobId: `blob-r2-${Date.now().toString(36)}`,
      name: pick.name,
      type: pick.type,
      size: pick.size,
      r2Sha256: `sha256-${Math.random().toString(16).slice(2, 18)}`,
    };
    setAttachments((prev) => [...prev, newBlob]);
    toast({
      title: 'Uploaded to Cloudflare R2 via JMAP',
      description: `${pick.name} deduplicated & compressed (LZ4) at POST /jmap/upload/${selectedIdentity.id}`,
    });
  };

  const handleSend = () => {
    const finalTo = [...composeState.to];
    if (recipientInput.trim().includes('@')) {
      finalTo.push(recipientInput.trim().toLowerCase());
    }

    if (finalTo.length === 0) {
      toast({
        title: 'Recipient Required',
        description: 'Please add at least one recipient in the To field.',
        variant: 'destructive',
      });
      return;
    }

    const ccList = ccInput
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.includes('@'));
    const bccList = bccInput
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.includes('@'));

    const result = sendOutboundEmail({
      fromIdentityId: selectedIdentity.id,
      to: finalTo,
      cc: ccList,
      bcc: bccList,
      subject: composeState.subject || '(No Subject)',
      bodyText: composeState.bodyText,
      attachments,
    });

    if (!result.ok) {
      toast({
        title: 'Outbound Submission Rejected (SMTP 451 / 553)',
        description: result.smtpMessage,
        variant: 'destructive',
      });
      return;
    }

    toast({
      title: `Sent via JMAP Identity <${selectedIdentity.email}>`,
      description: result.smtpMessage,
    });

    setRecipientInput('');
    setCcInput('');
    setBccInput('');
    setAttachments([]);
    closeCompose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div
      onKeyDown={handleKeyDown}
      className={cn(
        'fixed bottom-0 right-4 sm:right-6 z-50 bg-white border border-slate-200 rounded-t-xl shadow-2xl transition-all duration-200 flex flex-col overflow-hidden',
        isMinimized
          ? 'w-80 h-12'
          : isExpanded
          ? 'w-[94vw] max-w-4xl h-[82vh]'
          : 'w-[94vw] sm:w-[560px] h-[560px]'
      )}
    >
      {/* Top Modal Header (Revlet Slate-900 bar) */}
      <div
        onClick={() => isMinimized && setIsMinimized(false)}
        className="h-11 bg-slate-900 text-white px-4 flex items-center justify-between shrink-0 cursor-pointer select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-headline font-bold text-xs tracking-tight truncate">
            {composeState.subject ? composeState.subject : 'New JMAP Message'}
          </span>
          {!selectedIdentity.isPrimary && (
            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-200 border border-blue-400/30">
              Send-As Alias
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsMinimized(!isMinimized);
            }}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded transition-colors"
            title="Minimize"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsMinimized(false);
              setIsExpanded(!isExpanded);
            }}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded transition-colors"
            title="Expand"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              closeCompose();
            }}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded transition-colors"
            title="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!isMinimized && (
        <>
          {/* Smart Reply-From Alias Auto-Match Banner (PRD 5.2.3) */}
          {composeState.autoMatchedAlias && (
            <div className="bg-blue-50/90 border-b border-blue-200/80 px-4 py-2 flex items-center justify-between gap-2 text-xs text-blue-900">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="truncate">
                  <strong>Smart Reply-From Matched:</strong> Replying automatically from{' '}
                  <code className="font-mono font-semibold text-blue-700">
                    {composeState.autoMatchedAlias}
                  </code>
                </span>
              </div>
              <Badge
                variant="outline"
                className="text-[10px] bg-white text-blue-700 border-blue-200 shrink-0"
              >
                JMAP Identity
              </Badge>
            </div>
          )}

          {/* From: JMAP Identity Switcher Row (PRD 5.2.4) */}
          <div className="px-4 py-2 border-b border-slate-200 bg-slate-50/60 flex items-center gap-3">
            <span className="text-xs font-semibold text-slate-500 w-12 shrink-0">
              From
            </span>
            <div className="flex-1 min-w-0">
              <Select
                value={selectedIdentity.id}
                onValueChange={(val) =>
                  updateComposeState({ fromIdentityId: val, autoMatchedAlias: null })
                }
              >
                <SelectTrigger className="h-8 text-xs bg-white border-slate-200 font-medium text-slate-900 shadow-2xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sortedJmapIdentities.map((idItem) => (
                    <SelectItem key={idItem.id} value={idItem.id} className="text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {idItem.name}
                        </span>
                        <span className="font-mono text-slate-500">
                          &lt;{idItem.email}&gt;
                        </span>
                        <span
                          className={cn(
                            'text-[10px] font-semibold px-1.5 py-0.2 rounded',
                            idItem.isPrimary
                              ? 'bg-slate-900 text-white'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                          )}
                        >
                          {idItem.isPrimary ? 'Primary' : 'Alias'}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* To: Recipient Chips + Org People & Alias Directory Autocomplete */}
          <div className="px-4 py-2 border-b border-slate-200 relative">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-slate-500 w-12 shrink-0">
                To
              </span>
              {composeState.to.map((email) => (
                <span
                  key={email}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-900 border border-slate-200"
                >
                  <span className="font-mono text-[11px]">{email}</span>
                  <button
                    type="button"
                    onClick={() => removeRecipientChip(email)}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={recipientInput}
                onFocus={() => setShowDirectorySuggestions(true)}
                onBlur={() => setTimeout(() => setShowDirectorySuggestions(false), 180)}
                onChange={(e) => {
                  setRecipientInput(e.target.value);
                  setShowDirectorySuggestions(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addRecipientChip(recipientInput);
                  }
                }}
                placeholder={
                  composeState.to.length === 0
                    ? 'Search People, 1-to-1 Aliases, or Group Lists (press Enter)...'
                    : 'Add another...'
                }
                className="flex-1 min-w-[160px] text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none py-1 bg-transparent"
              />
              <button
                type="button"
                onClick={() => setShowCcBcc(!showCcBcc)}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 px-1.5 py-0.5 rounded hover:bg-slate-100"
              >
                Cc / Bcc
              </button>
            </div>

            {/* Directory Autocomplete Dropdown */}
            {showDirectorySuggestions && directorySuggestions.length > 0 && (
              <div className="absolute left-16 right-4 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-40 py-1 max-h-48 overflow-y-auto">
                <div className="px-3 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                  Org Directory (Mailboxes, Aliases &amp; Group Lists)
                </div>
                {directorySuggestions.map((item) => (
                  <button
                    key={`${item.kind}-${item.email}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      addRecipientChip(item.email);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {item.kind === 'MAILBOX' && (
                        <UserCheck className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                      {item.kind === 'ALIAS' && (
                        <AtSign className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      )}
                      {item.kind === 'GROUP' && (
                        <Users className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      )}
                      <span className="font-medium text-slate-900 truncate">
                        {item.label}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">
                      {item.email}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Optional Cc / Bcc Row */}
          {showCcBcc && (
            <div className="px-4 py-1.5 border-b border-slate-200 bg-slate-50/40 grid grid-cols-2 gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500">Cc</span>
                <Input
                  value={ccInput}
                  onChange={(e) => setCcInput(e.target.value)}
                  placeholder="cc@domain.com"
                  className="h-7 text-xs bg-white"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500">Bcc</span>
                <Input
                  value={bccInput}
                  onChange={(e) => setBccInput(e.target.value)}
                  placeholder="bcc@domain.com"
                  className="h-7 text-xs bg-white"
                />
              </div>
            </div>
          )}

          {/* Subject Row */}
          <div className="px-4 py-2 border-b border-slate-200 flex items-center gap-3">
            <span className="text-xs font-semibold text-slate-500 w-12 shrink-0">
              Subject
            </span>
            <input
              type="text"
              value={composeState.subject}
              onChange={(e) => updateComposeState({ subject: e.target.value })}
              placeholder="Enter subject line..."
              className="flex-1 text-xs font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none bg-transparent"
            />
          </div>

          {/* Message Body Editor + Active Identity Signature Preview */}
          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-4 space-y-4">
            <Textarea
              value={composeState.bodyText}
              onChange={(e) => updateComposeState({ bodyText: e.target.value })}
              placeholder="Write your message... (Press Cmd/Ctrl + Enter to send via AWS SES v2)"
              className="flex-1 min-h-[150px] border-0 shadow-none focus-visible:ring-0 p-0 text-xs sm:text-sm text-slate-800 resize-none leading-relaxed"
            />

            {/* Uploaded R2 Attachments */}
            {attachments.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                  Cloudflare R2 Deduplicated Attachments ({attachments.length})
                </span>
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att) => (
                    <div
                      key={att.blobId}
                      className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-xs"
                    >
                      <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="font-medium text-slate-800 truncate max-w-[180px]">
                        {att.name}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {(att.size / 1024).toFixed(0)} KB
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) =>
                            prev.filter((x) => x.blobId !== att.blobId)
                          )
                        }
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Dynamic JMAP Identity Signature Block */}
            <div className="pt-3 border-t border-slate-200/80 bg-slate-50/50 rounded-lg p-3">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                  Active JMAP Identity Signature ({selectedIdentity.email})
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  X-SES-CONFIGURATION-SET: revlet-ses-cfg-{activeOrg.code.toLowerCase()}
                </span>
              </div>
              <div
                className="text-xs text-slate-600"
                dangerouslySetInnerHTML={{ __html: selectedIdentity.htmlSignature }}
              />
            </div>
          </div>

          {/* Bottom Action Footer */}
          <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                onClick={handleSend}
                className="h-9 px-5 bg-slate-900 hover:bg-black text-white font-bold text-xs gap-2 shadow-sm"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Message</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAttachSampleFile}
                className="h-9 px-3 text-xs border-slate-200 bg-white hover:bg-slate-100 text-slate-700 gap-1.5"
              >
                <Paperclip className="w-3.5 h-3.5 text-slate-500" />
                <span>Attach (R2)</span>
              </Button>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="hidden sm:inline font-mono">
                Quota: {activeOrg.daily_sent_count}/{activeOrg.daily_outbound_limit}d
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
