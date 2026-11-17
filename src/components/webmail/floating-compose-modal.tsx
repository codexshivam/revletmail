"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useRevletMail } from '@/context/revlet-mail-context';
import { Button } from '@/components/ui/button';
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  X,
  Minimize2,
  Maximize2,
  Send,
  Paperclip,
  User,
  UserCheck,
  AtSign,
  Users,
  FileText,
  Trash2,
  Save,
  Check,
  Clock,
  Calendar,
  ChevronDown,
  UploadCloud,
  Settings,
  Loader2,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Link2,
  Quote,
  RemoveFormatting,
  ImagePlus,
  CheckCheck,
} from 'lucide-react';
import { sanitizeEmailHtml } from '@/lib/html-sanitizer';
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
    saveDraft,
    discardDraft,
  } = useRevletMail();
  const { toast } = useToast();

  const [isMinimized, setIsMinimized] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [recipientInput, setRecipientInput] = useState('');
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [requestReadReceipt, setRequestReadReceipt] = useState(false);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const inlineImageInputRef = useRef<HTMLInputElement | null>(null);
  const [ccInput, setCcInput] = useState('');
  const [bccInput, setBccInput] = useState('');
  const [attachments, setAttachments] = useState<JmapAttachment[]>([]);
  const [showDirectorySuggestions, setShowDirectorySuggestions] = useState<'to' | 'cc' | 'bcc' | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [isDragging, setIsDragging] = useState(false);
  const [quotedText, setQuotedText] = useState(composeState.quotedText || '');
  const [showQuotedText, setShowQuotedText] = useState(false);

  interface UserSnippet {
    id: string;
    title: string;
    body: string;
  }
  const [userSnippets, setUserSnippets] = useState<UserSnippet[]>([]);

  useEffect(() => {
    setQuotedText(composeState.quotedText || '');
    setShowQuotedText(false);
    setAttachments(composeState.attachments ? [...composeState.attachments] : []);
  }, [composeState.replyToMessageId, composeState.quotedText, composeState.draftId, composeState.attachments]);

  useEffect(() => {
    const loadSnippets = () => {
      try {
        const saved = localStorage.getItem('revlet_user_snippets');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setUserSnippets(parsed);
            return;
          }
        }
      } catch {}
      const defaults: UserSnippet[] = [
        {
          id: 'snip-1',
          title: 'Follow-up on Proposal',
          body: 'Hi {{first_name}},\n\nFollowing up on our conversation from {{date}}. Please let me know if you have any questions or if we are good to proceed.\n\nBest regards,\n{{my_name}}',
        },
        {
          id: 'snip-2',
          title: 'Meeting Confirmation',
          body: 'Hi {{first_name}},\n\nConfirming our upcoming meeting scheduled for {{date}}. Looking forward to speaking soon.\n\nBest,\n{{my_name}}',
        },
      ];
      setUserSnippets(defaults);
      localStorage.setItem('revlet_user_snippets', JSON.stringify(defaults));
    };

    loadSnippets();
    window.addEventListener('revlet_snippets_updated', loadSnippets);
    return () => window.removeEventListener('revlet_snippets_updated', loadSnippets);
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const undoTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isSavingDraftRef = useRef(false);
  const lastSavedSigRef = useRef<string>('');
  const isSubmittingRef = useRef(false);

  const extractEmailList = (input: string): string[] => {
    return input
      .split(/[,;\n\r\t]+/)
      .map((s) => {
        const match =
          s.match(/<([^>]+)>/) ||
          s.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
        return match
          ? match[1].trim().toLowerCase()
          : s.replace(/^[<"'\s]+|[>"'\s]+$/g, '').trim().toLowerCase();
      })
      .filter((e) => e.includes('@'));
  };

  const latestDraftRef = useRef({
    draftId: composeState.draftId,
    subject: composeState.subject,
    bodyText: composeState.bodyText,
    bodyHtml: composeState.bodyHtml,
    to: composeState.to,
    cc: composeState.cc,
    bcc: composeState.bcc,
    fromIdentityId: composeState.fromIdentityId,
    attachments,
  });

  useEffect(() => {
    latestDraftRef.current = {
      draftId: composeState.draftId,
      subject: composeState.subject,
      bodyText: composeState.bodyText,
      bodyHtml: composeState.bodyHtml,
      to: composeState.to,
      cc: composeState.cc,
      bcc: composeState.bcc,
      fromIdentityId: composeState.fromIdentityId,
      attachments,
    };
  }, [
    composeState.draftId,
    composeState.subject,
    composeState.bodyText,
    composeState.bodyHtml,
    composeState.to,
    composeState.cc,
    composeState.bcc,
    composeState.fromIdentityId,
    attachments,
  ]);

  useEffect(() => {
    if (composeState.cc.length > 0 || composeState.bcc.length > 0) {
      setShowCcBcc(true);
    }
  }, [composeState.cc.length, composeState.bcc.length]);

  useEffect(() => {
    if (!composeState.isOpen) {
      lastSavedSigRef.current = '';
      isSubmittingRef.current = false;
      setRecipientInput('');
      setCcInput('');
      setBccInput('');
      setShowDirectorySuggestions(null);
      setDraftStatus('idle');
    } else {
      isSubmittingRef.current = false;
      setRecipientInput('');
      setCcInput('');
      setBccInput('');
      setShowDirectorySuggestions(null);
      setIsMinimized(false);
      setShowCcBcc(composeState.cc.length > 0 || composeState.bcc.length > 0);
      if (composeState.draftId) {
        const fullBody = composeState.quotedText?.trim()
          ? (composeState.bodyText.trim()
              ? `${composeState.bodyText.trim()}\n\n${composeState.quotedText.trim()}`
              : composeState.quotedText.trim())
          : composeState.bodyText;
        lastSavedSigRef.current = JSON.stringify({
          to: composeState.to,
          cc: composeState.cc,
          bcc: composeState.bcc,
          subject: (composeState.subject || '').trim(),
          body: (fullBody || '').trim(),
        });
        setDraftStatus('saved');
      } else {
        lastSavedSigRef.current = '';
        setDraftStatus('idle');
      }
      if (editorRef.current) {
        if (composeState.bodyHtml && composeState.bodyHtml.trim()) {
          editorRef.current.innerHTML = sanitizeEmailHtml(composeState.bodyHtml);
        } else {
          editorRef.current.innerText = composeState.bodyText || '';
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeState.isOpen, composeState.draftId, composeState.replyToMessageId]);

  const selectedIdentity = useMemo(() => {
    return (
      sortedJmapIdentities.find((id) => id.id === composeState.fromIdentityId) ||
      sortedJmapIdentities[0]
    );
  }, [sortedJmapIdentities, composeState.fromIdentityId]);

  const triggerSaveDraft = useCallback(
    async (isManual = false) => {
      if (isSavingDraftRef.current) return;

      const cur = latestDraftRef.current;
      const extraTo = extractEmailList(recipientInput);
      const combinedTo = Array.from(new Set([...cur.to, ...extraTo]));
      const extraCc = extractEmailList(ccInput);
      const combinedCc = Array.from(new Set([...cur.cc, ...extraCc]));
      const extraBcc = extractEmailList(bccInput);
      const combinedBcc = Array.from(new Set([...cur.bcc, ...extraBcc]));

      const fullBody = quotedText.trim()
        ? (cur.bodyText.trim() ? `${cur.bodyText.trim()}\n\n${quotedText.trim()}` : quotedText.trim())
        : cur.bodyText;

      // Only save if there is actually some content
      const hasContent =
        combinedTo.length > 0 ||
        combinedCc.length > 0 ||
        combinedBcc.length > 0 ||
        (cur.subject && cur.subject.trim()) ||
        (fullBody && fullBody.trim()) ||
        (cur.bodyHtml && cur.bodyHtml.trim()) ||
        (cur.attachments && cur.attachments.length > 0);

      if (!hasContent) return;

      const currentSig = JSON.stringify({
        to: combinedTo,
        cc: combinedCc,
        bcc: combinedBcc,
        subject: cur.subject.trim(),
        body: fullBody.trim(),
        bodyHtml: (cur.bodyHtml || '').trim(),
        attachments: (cur.attachments || []).map((a) => a.blobId || a.name),
      });
      if (!isManual && lastSavedSigRef.current === currentSig) {
        return;
      }

      isSavingDraftRef.current = true;
      setDraftStatus('saving');
      try {
        const res = await saveDraft({
          draftId: cur.draftId,
          fromIdentityId: cur.fromIdentityId,
          to: combinedTo,
          cc: combinedCc,
          bcc: combinedBcc,
          subject: cur.subject,
          bodyText: fullBody,
          bodyHtml: cur.bodyHtml,
          attachments: cur.attachments,
        });

        if (res.ok && res.draftId) {
          lastSavedSigRef.current = currentSig;
          latestDraftRef.current.draftId = res.draftId;
          updateComposeState({ draftId: res.draftId });
          setDraftStatus('saved');
          if (isManual) {
            toast({ title: 'Draft saved' });
          }
        } else {
          setDraftStatus('idle');
        }
      } finally {
        isSavingDraftRef.current = false;
      }
    },
    [recipientInput, ccInput, bccInput, saveDraft, toast, quotedText, updateComposeState]
  );

  // Auto-save debounce (1800ms) on compose edits
  useEffect(() => {
    if (!composeState.isOpen) return;

    const hasAnyContent =
      composeState.to.length > 0 ||
      composeState.cc.length > 0 ||
      composeState.bcc.length > 0 ||
      recipientInput.trim().length > 0 ||
      ccInput.trim().length > 0 ||
      bccInput.trim().length > 0 ||
      composeState.subject.trim().length > 0 ||
      composeState.bodyText.trim().length > 0;

    if (!hasAnyContent) {
      setDraftStatus('idle');
      return;
    }

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      triggerSaveDraft(false);
    }, 1800);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [
    composeState.isOpen,
    composeState.subject,
    composeState.bodyText,
    composeState.to,
    composeState.cc,
    composeState.bcc,
    recipientInput,
    ccInput,
    bccInput,
    triggerSaveDraft,
  ]);

  const directoryItems = useMemo(() => {
    return [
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
  }, [orgMailboxes, orgEmailAliases, orgGroupAliases]);

  const getDirectorySuggestions = useCallback(
    (query: string) => {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      return directoryItems
        .filter(
          (item) =>
            item.email.toLowerCase().includes(q) ||
            item.label.toLowerCase().includes(q)
        )
        .slice(0, 8);
    },
    [directoryItems]
  );

  const directorySuggestions = useMemo(() => {
    if (showDirectorySuggestions === 'to') return getDirectorySuggestions(recipientInput);
    if (showDirectorySuggestions === 'cc') return getDirectorySuggestions(ccInput);
    if (showDirectorySuggestions === 'bcc') return getDirectorySuggestions(bccInput);
    return [];
  }, [showDirectorySuggestions, recipientInput, ccInput, bccInput, getDirectorySuggestions]);

  if (!composeState.isOpen || !selectedIdentity) return null;

  const addRecipientChip = (input: string) => {
    const emails = extractEmailList(input);
    if (emails.length === 0) return;
    const existing = new Set(composeState.to);
    const toAdd = emails.filter((e) => !existing.has(e));
    if (toAdd.length > 0) {
      updateComposeState({ to: [...composeState.to, ...toAdd] });
    }
    setRecipientInput('');
    setShowDirectorySuggestions(null);
  };

  const removeRecipientChip = (email: string) => {
    updateComposeState({
      to: composeState.to.filter((t) => t !== email),
    });
  };

  const addCcChip = (input: string) => {
    const emails = extractEmailList(input);
    if (emails.length === 0) return;
    const existing = new Set(composeState.cc);
    const toAdd = emails.filter((e) => !existing.has(e));
    if (toAdd.length > 0) {
      updateComposeState({ cc: [...composeState.cc, ...toAdd] });
    }
    setCcInput('');
  };

  const removeCcChip = (email: string) => {
    updateComposeState({
      cc: composeState.cc.filter((c) => c !== email),
    });
  };

  const addBccChip = (input: string) => {
    const emails = extractEmailList(input);
    if (emails.length === 0) return;
    const existing = new Set(composeState.bcc);
    const toAdd = emails.filter((e) => !existing.has(e));
    if (toAdd.length > 0) {
      updateComposeState({ bcc: [...composeState.bcc, ...toAdd] });
    }
    setBccInput('');
  };

  const removeBccChip = (email: string) => {
    updateComposeState({
      bcc: composeState.bcc.filter((b) => b !== email),
    });
  };

  const handleCloseModal = async () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    const cur = latestDraftRef.current;
    const hasContent =
      cur.to.length > 0 ||
      cur.cc.length > 0 ||
      cur.bcc.length > 0 ||
      recipientInput.trim().length > 0 ||
      ccInput.trim().length > 0 ||
      bccInput.trim().length > 0 ||
      cur.subject.trim().length > 0 ||
      cur.bodyText.trim().length > 0 ||
      quotedText.trim().length > 0 ||
      attachments.length > 0;

    if (hasContent) {
      await triggerSaveDraft(false);
    }
    setRecipientInput('');
    setCcInput('');
    setBccInput('');
    setShowDirectorySuggestions(null);
    closeCompose();
  };

  const handleDiscardDraft = async () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    const targetDraftId = composeState.draftId || latestDraftRef.current.draftId;
    if (targetDraftId) {
      await discardDraft(targetDraftId);
      toast({ title: 'Draft discarded' });
    }
    setRecipientInput('');
    setCcInput('');
    setBccInput('');
    setAttachments([]);
    closeCompose();
  };

  const SNIPPET_TEMPLATES = [
    {
      id: 'followup',
      title: 'Follow-up on Proposal',
      body: 'Hi {{first_name}},\n\nFollowing up on our conversation from {{date}}. Please let me know if you have any questions or if we are good to proceed.\n\nBest regards,\n{{my_name}}',
    },
    {
      id: 'meeting',
      title: 'Meeting Confirmation',
      body: 'Hi {{first_name}},\n\nConfirming our upcoming meeting scheduled for {{date}}. Looking forward to speaking soon.\n\nBest,\n{{my_name}}',
    },
    {
      id: 'intro',
      title: 'Revlet Mail Platform Introduction',
      body: 'Hi {{first_name}},\n\nHope this finds you well. I wanted to share how Revlet Mail and our high-throughput email platform can assist your team.\n\nLooking forward to connecting!\n\nCheers,\n{{my_name}}',
    },
  ];

  const handleApplySnippet = (snippetBody: string) => {
    const rawTo = composeState.to[0] || recipientInput || 'there';
    const emailPrefix = rawTo.includes('@') ? rawTo.split('@')[0] : rawTo;
    const cleanName = emailPrefix.replace(/[._-]/g, ' ').trim();
    const firstName = cleanName ? cleanName.charAt(0).toUpperCase() + cleanName.slice(1) : 'there';
    const myName = selectedIdentity.name || 'Revlet Mail';
    const today = new Date().toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });

    const populated = snippetBody
      .replace(/\{\{first_name\}\}/g, firstName)
      .replace(/\{\{my_name\}\}/g, myName)
      .replace(/\{\{date\}\}/g, today);

    const nextText = (composeState.bodyText ? composeState.bodyText + '\n\n' : '') + populated;
    updateComposeState({
      bodyText: nextText,
    });
    if (editorRef.current) {
      editorRef.current.innerText = nextText;
      updateComposeState({ bodyHtml: sanitizeEmailHtml(editorRef.current.innerHTML) });
    }
    toast({
      title: 'Template applied',
      description: 'Dynamic variables populated.',
    });
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploadingAttachment(true);
    const uploaded: JmapAttachment[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const formData = new FormData();
        formData.append('file', f);
        const res = await fetch('/api/mail/attachments', {
          method: 'POST',
          body: formData,
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok && data.attachment) {
          uploaded.push(data.attachment);
        } else {
          toast({
            title: 'Attachment upload failed',
            description: data.error || `Could not upload ${f.name}.`,
            variant: 'destructive',
          });
        }
      }
      if (uploaded.length > 0) {
        setAttachments((prev) => [...prev, ...uploaded]);
        toast({
          title: 'Files attached',
          description: `Uploaded ${uploaded.length} attachment(s).`,
        });
      }
    } finally {
      setIsUploadingAttachment(false);
    }
  };

  const applyFormatCommand = (command: string, value?: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(command, false, value);
    const html = sanitizeEmailHtml(el.innerHTML);
    updateComposeState({
      bodyHtml: html,
      bodyText: el.innerText || '',
    });
  };

  const handleInsertInlineImage = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file.type.startsWith('image/')) return;
    setIsUploadingAttachment(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/mail/attachments', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && data.attachment) {
        const att: JmapAttachment = {
          ...data.attachment,
          cid: `inline-${Date.now().toString(36)}@revlet.me`,
          disposition: 'inline',
        };
        setAttachments((prev) => [...prev, att]);
        const previewUrl = `/api/mail/attachments?blobId=${encodeURIComponent(att.blobId)}&name=${encodeURIComponent(att.name)}&type=${encodeURIComponent(att.type)}&inline=1`;
        const el = editorRef.current;
        if (el) {
          el.focus();
          document.execCommand(
            'insertHTML',
            false,
            `<img src="${previewUrl}" alt="${att.name.replace(/"/g, '&quot;')}" style="max-width:100%;height:auto;border-radius:6px;margin:6px 0;" />`
          );
          updateComposeState({
            bodyHtml: sanitizeEmailHtml(el.innerHTML),
            bodyText: el.innerText || '',
          });
        }
      }
    } finally {
      setIsUploadingAttachment(false);
    }
  };

  const handleScheduleSend = async (presetLabel: string, scheduleDate: Date) => {
    const extraTo = recipientInput
      .split(/[,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes('@'));
    const finalTo = Array.from(new Set([...composeState.to, ...extraTo]));

    if (finalTo.length === 0) {
      toast({
        title: 'Recipient required',
        description: 'Please add at least one recipient before scheduling.',
        variant: 'destructive',
      });
      return;
    }

    try {
      const res = await fetch('/api/mail/scheduled', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromEmail: selectedIdentity.email,
          fromName: selectedIdentity.name,
          to: finalTo,
          cc: composeState.cc,
          bcc: composeState.bcc,
          subject: composeState.subject || '(No Subject)',
          bodyText: composeState.bodyText,
          bodyHtml: composeState.bodyHtml || '',
          sendAt: scheduleDate.toISOString(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        toast({
          title: 'Failed to schedule email',
          description: data.error || 'Could not queue scheduled message.',
          variant: 'destructive',
        });
        return;
      }

      toast({
        title: 'Scheduled Send confirmed',
        description: `Queued for ${presetLabel} (${scheduleDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}).`,
      });

      setRecipientInput('');
      setCcInput('');
      setBccInput('');
      setAttachments([]);
      closeCompose();
    } catch {
      toast({
        title: 'Network error',
        description: 'Could not reach scheduled send queue.',
        variant: 'destructive',
      });
    }
  };

  const handleAttachSampleFile = () => {
    const fileNames = [
      { name: 'document.pdf', type: 'application/pdf', size: 142800 },
      { name: 'notes.txt', type: 'text/plain', size: 18400 },
      { name: 'presentation.pdf', type: 'application/pdf', size: 512000 },
    ];
    const pick = fileNames[attachments.length % fileNames.length];
    const newBlob: JmapAttachment = {
      blobId: `blob-${Date.now().toString(36)}`,
      name: pick.name,
      type: pick.type,
      size: pick.size,
    };
    setAttachments((prev) => [...prev, newBlob]);
    toast({
      title: 'Attachment added',
      description: pick.name,
    });
  };

  const handleSend = async () => {
    if (isSending || isSubmittingRef.current) return;

    const extraTo = extractEmailList(recipientInput);
    const finalTo = Array.from(new Set([...composeState.to, ...extraTo]));

    if (finalTo.length === 0) {
      toast({
        title: 'Recipient required',
        description: 'Please add at least one recipient in the To field.',
        variant: 'destructive',
      });
      return;
    }

    isSubmittingRef.current = true;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const extraCc = extractEmailList(ccInput);
    const finalCc = Array.from(new Set([...composeState.cc, ...extraCc]));

    const extraBcc = extractEmailList(bccInput);
    const finalBcc = Array.from(new Set([...composeState.bcc, ...extraBcc]));

    const stashedIdentity = selectedIdentity;
    const stashedRawSubject = composeState.subject;
    const stashedSubject = composeState.subject || '(No Subject)';
    const stashedBody = composeState.bodyText;
    const stashedQuotedText = quotedText.trim();
    const stashedDraftId = composeState.draftId || latestDraftRef.current.draftId;
    const stashedInReplyTo = composeState.replyInReplyTo || [];
    const stashedReferences = composeState.replyReferences || [];
    const stashedThreadId = composeState.replyThreadId || null;
    const stashedAttachments = [...attachments];
    const stashedAutoMatchedAlias = composeState.autoMatchedAlias || null;

    const restoreStashedCompose = () => {
      updateComposeState({
        isOpen: true,
        draftId: stashedDraftId,
        fromIdentityId: stashedIdentity.id,
        to: finalTo,
        cc: finalCc,
        bcc: finalBcc,
        subject: stashedRawSubject,
        bodyText: stashedBody,
        quotedText: stashedQuotedText,
        replyInReplyTo: stashedInReplyTo,
        replyReferences: stashedReferences,
        replyThreadId: stashedThreadId,
        attachments: stashedAttachments,
        autoMatchedAlias: stashedAutoMatchedAlias,
      });
      setAttachments(stashedAttachments);
    };

    // Close compose immediately to provide seamless instant UX
    closeCompose();

    // User-configured cancellable Undo Send queue window (default 5s)
    const rawUndo = typeof window !== 'undefined'
      ? localStorage.getItem('revlet_setting_undosend')
      : null;
    const parsedUndo = rawUndo !== null ? parseInt(rawUndo, 10) : NaN;
    const undoSeconds = Number.isFinite(parsedUndo) && parsedUndo >= 0 ? parsedUndo : 5;
    const undoDelayMs = undoSeconds * 1000;

    let isCancelled = false;
    const timer = setTimeout(async () => {
      if (isCancelled) return;
      setIsSending(true);
      try {
        const result = await sendOutboundEmail({
          fromIdentityId: stashedIdentity.id,
          to: finalTo,
          cc: finalCc,
          bcc: finalBcc,
          subject: stashedSubject,
          bodyText: stashedBody,
          bodyHtml: composeState.bodyHtml,
          quotedText: stashedQuotedText,
          inReplyTo: stashedInReplyTo,
          references: stashedReferences,
          threadId: stashedThreadId,
          attachments: stashedAttachments,
          requestReadReceipt,
          draftId: stashedDraftId || undefined,
        });

        if (!result.ok) {
          restoreStashedCompose();
          toast({
            title: 'Message could not be sent',
            description: result.smtpMessage,
            variant: 'destructive',
          });
        }
      } finally {
        setIsSending(false);
      }
    }, undoDelayMs);

    undoTimeoutRef.current = timer;

    toast({
      title: 'Message queued for dispatch',
      description: `Sending to ${finalTo.join(', ')} in ${undoSeconds} seconds...`,
      duration: undoDelayMs + 2000,
      action: (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2.5 text-xs text-zinc-200 font-semibold hover:bg-zinc-800 hover:text-white"
          onClick={() => {
            isCancelled = true;
            clearTimeout(timer);
            restoreStashedCompose();
            toast({
              title: 'Sending cancelled',
              description: 'Message draft restored to compose editor.',
            });
          }}
        >
          Undo
        </Button>
      ),
    });

    setRecipientInput('');
    setCcInput('');
    setBccInput('');
    setAttachments([]);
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
        'fixed z-50 bg-white transition-all duration-200 flex flex-col overflow-hidden',
        // Mobile screen: full screen
        'inset-0 w-full h-[100dvh] rounded-none border-0 shadow-none',
        // Desktop / tablet: bottom-right floating
        'sm:inset-auto sm:bottom-0 sm:right-6 sm:border sm:border-zinc-200 sm:rounded-t-xl sm:shadow-2xl',
        isMinimized
          ? 'sm:w-80 sm:h-12'
          : isExpanded
          ? 'sm:w-[94vw] sm:max-w-4xl sm:h-[82vh]'
          : 'sm:w-[560px] sm:h-[520px]'
      )}
    >
      {/* Top Modal Header */}
      <div
        onClick={() => isMinimized && setIsMinimized(false)}
        className="h-11 sm:h-11 bg-zinc-900 text-white px-3 sm:px-4 flex items-center justify-between shrink-0 cursor-pointer select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleCloseModal();
            }}
            className="sm:hidden p-1 text-zinc-400 hover:text-white rounded"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
          <span className="font-medium text-xs tracking-tight truncate">
            {composeState.subject ? composeState.subject : 'New message'}
          </span>
          {!selectedIdentity.isPrimary && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700 hidden sm:inline">
              Alias
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {/* Mobile Quick Send Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleSend();
            }}
            disabled={isSending}
            className="sm:hidden px-3 py-1 bg-zinc-950 hover:bg-zinc-800 text-white rounded text-xs font-semibold flex items-center gap-1 transition-colors"
          >
            {isSending ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <>
                <Send className="w-3 h-3" />
                <span>Send</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsMinimized(!isMinimized);
            }}
            className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/10 rounded transition-colors hidden sm:block"
            title={isMinimized ? 'Expand' : 'Minimize'}
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsExpanded(!isExpanded);
              setIsMinimized(false);
            }}
            className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/10 rounded transition-colors hidden sm:block"
            title={isExpanded ? 'Restore' : 'Maximize'}
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleCloseModal();
            }}
            className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/10 rounded transition-colors hidden sm:block"
            title="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!isMinimized && (
        <>
          {/* Smart Reply-From Alias Banner */}
          {composeState.autoMatchedAlias && (
            <div className="bg-zinc-100/90 border-b border-zinc-200/80 px-4 py-1.5 flex items-center justify-between gap-2 text-xs text-zinc-700">
              <div className="flex items-center gap-2 min-w-0">
                <AtSign className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span className="truncate">
                  Sending from alias{' '}
                  <code className="font-mono font-medium text-zinc-900">
                    {composeState.autoMatchedAlias}
                  </code>
                </span>
              </div>
            </div>
          )}

          {/* From: Sender Switcher Row */}
          <div className="px-4 py-2 border-b border-zinc-200 bg-zinc-50/60 flex items-center gap-3">
            <span className="text-xs font-medium text-zinc-500 w-12 shrink-0">
              From
            </span>
            <div className="flex-1 min-w-0">
              <Select
                value={selectedIdentity.id}
                onValueChange={(val) =>
                  updateComposeState({ fromIdentityId: val, autoMatchedAlias: null })
                }
              >
                <SelectTrigger className="h-8 text-xs bg-white border-zinc-200 font-medium text-zinc-900 shadow-2xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sortedJmapIdentities.map((idItem) => (
                    <SelectItem
                      key={idItem.id}
                      value={idItem.id}
                      className="text-xs group cursor-pointer focus:bg-zinc-950 focus:text-white data-[highlighted]:bg-zinc-950 data-[highlighted]:text-white"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-zinc-900 group-data-[highlighted]:!text-white group-focus:!text-white">
                          {idItem.name}
                        </span>
                        <span className="font-mono text-zinc-500 group-data-[highlighted]:!text-white/80 group-focus:!text-white/80">
                          &lt;{idItem.email}&gt;
                        </span>
                        {idItem.isPrimary && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-900 text-white group-data-[highlighted]:!bg-white/20 group-data-[highlighted]:!text-white group-focus:!bg-white/20 group-focus:!text-white">
                            Primary
                          </span>
                        )}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* To: Recipient Chips + Directory Autocomplete */}
          <div className="px-4 py-2 border-b border-zinc-200 relative">
            <div className="flex items-start gap-2">
              <span className="text-xs font-medium text-zinc-500 w-12 shrink-0 pt-1 flex items-center gap-1">
                To
                {composeState.to.length > 2 && (
                  <span className="text-[10px] font-mono text-zinc-500 bg-zinc-200/80 px-1 rounded font-semibold">
                    {composeState.to.length}
                  </span>
                )}
              </span>
              <div className="flex-1 min-w-0 max-h-24 overflow-y-auto custom-scrollbar flex items-center gap-1.5 flex-wrap py-0.5">
                {composeState.to.map((email) => (
                  <span
                    key={email}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-zinc-100 text-zinc-900 border border-zinc-200 shrink-0"
                  >
                    <span className="font-mono text-[11px] truncate max-w-[200px]" title={email}>
                      {email}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeRecipientChip(email)}
                      className="text-zinc-400 hover:text-zinc-700"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  value={recipientInput}
                  onFocus={() => setShowDirectorySuggestions('to')}
                  onBlur={() => {
                    if (recipientInput.trim()) {
                      addRecipientChip(recipientInput);
                    }
                    setTimeout(() => setShowDirectorySuggestions((cur) => (cur === 'to' ? null : cur)), 180);
                  }}
                  onChange={(e) => {
                    setRecipientInput(e.target.value);
                    setShowDirectorySuggestions('to');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',' || (e.key === 'Tab' && recipientInput.trim())) {
                      e.preventDefault();
                      addRecipientChip(recipientInput);
                    } else if (e.key === 'Backspace' && !recipientInput && composeState.to.length > 0) {
                      removeRecipientChip(composeState.to[composeState.to.length - 1]);
                    }
                  }}
                  onPaste={(e) => {
                    const pasteData = e.clipboardData.getData('text');
                    if (
                      pasteData &&
                      (pasteData.includes(',') ||
                        pasteData.includes(';') ||
                        pasteData.includes('\n'))
                    ) {
                      e.preventDefault();
                      addRecipientChip(pasteData);
                    }
                  }}
                  placeholder={
                    composeState.to.length === 0
                      ? 'Enter recipient email or select contact...'
                      : 'Add another...'
                  }
                  className="flex-1 min-w-[160px] text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none py-1 bg-transparent"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowCcBcc(!showCcBcc)}
                className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 px-1.5 py-0.5 rounded hover:bg-zinc-100 shrink-0 self-start mt-0.5"
              >
                Cc / Bcc
              </button>
            </div>

            {/* Directory Autocomplete Dropdown */}
            {showDirectorySuggestions && directorySuggestions.length > 0 && (
              <div className="absolute left-16 right-4 top-full mt-1 bg-white border border-zinc-200 rounded-lg shadow-lg z-40 py-1 max-h-48 overflow-y-auto">
                <div className="px-3 py-1 text-[10px] font-medium text-zinc-400 uppercase tracking-wider">
                  Contacts &amp; Aliases
                </div>
                {directorySuggestions.map((item) => (
                  <button
                    key={`${item.kind}-${item.email}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      if (showDirectorySuggestions === 'cc') {
                        addCcChip(item.email);
                      } else if (showDirectorySuggestions === 'bcc') {
                        addBccChip(item.email);
                      } else {
                        addRecipientChip(item.email);
                      }
                      setShowDirectorySuggestions(null);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-zinc-950 hover:text-white flex items-center justify-between gap-2 text-xs group transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {item.kind === 'MAILBOX' && (
                        <UserCheck className="w-3.5 h-3.5 text-zinc-500 group-hover:text-white shrink-0" />
                      )}
                      {item.kind === 'ALIAS' && (
                        <AtSign className="w-3.5 h-3.5 text-zinc-500 group-hover:text-white shrink-0" />
                      )}
                      {item.kind === 'GROUP' && (
                        <Users className="w-3.5 h-3.5 text-zinc-500 group-hover:text-white shrink-0" />
                      )}
                      <span className="font-medium text-zinc-900 group-hover:!text-white truncate">
                        {item.label}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-500 group-hover:!text-white/80 shrink-0">
                      {item.email}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Optional Cc / Bcc Row */}
          {showCcBcc && (
            <div className="px-4 py-2 border-b border-zinc-200 bg-zinc-50/50 space-y-2">
              <div className="flex items-start gap-2">
                <span className="text-xs font-medium text-zinc-500 w-10 shrink-0 pt-1 flex items-center gap-1">
                  Cc
                  {composeState.cc.length > 2 && (
                    <span className="text-[10px] font-mono text-zinc-500 bg-zinc-200/80 px-1 rounded font-semibold">
                      {composeState.cc.length}
                    </span>
                  )}
                </span>
                <div className="flex-1 min-w-0 max-h-24 overflow-y-auto custom-scrollbar flex items-center gap-1.5 flex-wrap py-0.5">
                  {composeState.cc.map((email) => (
                    <span
                      key={email}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-zinc-100 text-zinc-900 border border-zinc-200 shrink-0"
                    >
                      <span className="font-mono text-[11px] truncate max-w-[200px]" title={email}>
                        {email}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeCcChip(email)}
                        className="text-zinc-400 hover:text-zinc-700"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <input
                    type="text"
                    value={ccInput}
                    onFocus={() => setShowDirectorySuggestions('cc')}
                    onChange={(e) => {
                      setCcInput(e.target.value);
                      setShowDirectorySuggestions('cc');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',' || (e.key === 'Tab' && ccInput.trim())) {
                        e.preventDefault();
                        addCcChip(ccInput);
                        setShowDirectorySuggestions(null);
                      } else if (e.key === 'Backspace' && !ccInput && composeState.cc.length > 0) {
                        removeCcChip(composeState.cc[composeState.cc.length - 1]);
                      }
                    }}
                    onBlur={() => {
                      if (ccInput.trim()) addCcChip(ccInput);
                      setTimeout(() => setShowDirectorySuggestions((cur) => (cur === 'cc' ? null : cur)), 180);
                    }}
                    onPaste={(e) => {
                      const pasteData = e.clipboardData.getData('text');
                      if (
                        pasteData &&
                        (pasteData.includes(',') ||
                          pasteData.includes(';') ||
                          pasteData.includes('\n'))
                      ) {
                        e.preventDefault();
                        addCcChip(pasteData);
                      }
                    }}
                    placeholder={
                      composeState.cc.length === 0 ? 'Add Cc recipient...' : 'Add another...'
                    }
                    className="flex-1 min-w-[140px] text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none py-0.5 bg-transparent"
                  />
                </div>
              </div>

              <div className="flex items-start gap-2">
                <span className="text-xs font-medium text-zinc-500 w-10 shrink-0 pt-1 flex items-center gap-1">
                  Bcc
                  {composeState.bcc.length > 2 && (
                    <span className="text-[10px] font-mono text-zinc-500 bg-zinc-200/80 px-1 rounded font-semibold">
                      {composeState.bcc.length}
                    </span>
                  )}
                </span>
                <div className="flex-1 min-w-0 max-h-24 overflow-y-auto custom-scrollbar flex items-center gap-1.5 flex-wrap py-0.5">
                  {composeState.bcc.map((email) => (
                    <span
                      key={email}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-zinc-100 text-zinc-900 border border-zinc-200 shrink-0"
                    >
                      <span className="font-mono text-[11px] truncate max-w-[200px]" title={email}>
                        {email}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeBccChip(email)}
                        className="text-zinc-400 hover:text-zinc-700"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <input
                    type="text"
                    value={bccInput}
                    onFocus={() => setShowDirectorySuggestions('bcc')}
                    onChange={(e) => {
                      setBccInput(e.target.value);
                      setShowDirectorySuggestions('bcc');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',' || (e.key === 'Tab' && bccInput.trim())) {
                        e.preventDefault();
                        addBccChip(bccInput);
                        setShowDirectorySuggestions(null);
                      } else if (e.key === 'Backspace' && !bccInput && composeState.bcc.length > 0) {
                        removeBccChip(composeState.bcc[composeState.bcc.length - 1]);
                      }
                    }}
                    onBlur={() => {
                      if (bccInput.trim()) addBccChip(bccInput);
                      setTimeout(() => setShowDirectorySuggestions((cur) => (cur === 'bcc' ? null : cur)), 180);
                    }}
                    onPaste={(e) => {
                      const pasteData = e.clipboardData.getData('text');
                      if (
                        pasteData &&
                        (pasteData.includes(',') ||
                          pasteData.includes(';') ||
                          pasteData.includes('\n'))
                      ) {
                        e.preventDefault();
                        addBccChip(pasteData);
                      }
                    }}
                    placeholder={
                      composeState.bcc.length === 0 ? 'Add Bcc recipient...' : 'Add another...'
                    }
                    className="flex-1 min-w-[140px] text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none py-0.5 bg-transparent"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Subject Row */}
          <div className="px-4 py-2 border-b border-zinc-200 flex items-center gap-3">
            <span className="text-xs font-medium text-zinc-500 w-12 shrink-0">
              Subject
            </span>
            <input
              type="text"
              value={composeState.subject}
              onChange={(e) => updateComposeState({ subject: e.target.value })}
              placeholder="Subject"
              className="flex-1 text-xs font-medium text-zinc-900 placeholder:text-zinc-400 placeholder:font-normal focus:outline-none bg-transparent"
            />
          </div>

          {/* Message Body Editor */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFileUpload(e.dataTransfer.files);
            }}
            className={cn(
              'flex-1 flex flex-col min-h-0 overflow-y-auto p-4 space-y-3 relative transition-colors bg-white',
              isDragging ? 'bg-zinc-100/80 border-2 border-dashed border-zinc-400' : ''
            )}
          >
            {isDragging && (
              <div className="absolute inset-0 bg-zinc-100/85 flex flex-col items-center justify-center pointer-events-none z-10 text-zinc-900">
                <UploadCloud className="w-8 h-8 mb-2 animate-bounce" />
                <span className="font-semibold text-xs">Drop files to attach to email</span>
              </div>
            )}

            {/* Compact WYSIWYG Formatting Toolbar */}
            <div className="flex items-center gap-0.5 flex-wrap pb-2 mb-2 border-b border-zinc-100">
              <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Bold" onClick={() => applyFormatCommand('bold')}>
                <Bold className="w-3.5 h-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Italic" onClick={() => applyFormatCommand('italic')}>
                <Italic className="w-3.5 h-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Underline" onClick={() => applyFormatCommand('underline')}>
                <Underline className="w-3.5 h-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Strikethrough" onClick={() => applyFormatCommand('strikeThrough')}>
                <Strikethrough className="w-3.5 h-3.5" />
              </Button>
              <div className="w-px h-4 bg-zinc-200 mx-1" />
              <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Bulleted list" onClick={() => applyFormatCommand('insertUnorderedList')}>
                <List className="w-3.5 h-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Numbered list" onClick={() => applyFormatCommand('insertOrderedList')}>
                <ListOrdered className="w-3.5 h-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Quote" onClick={() => applyFormatCommand('formatBlock', 'blockquote')}>
                <Quote className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900"
                title="Insert link"
                onClick={() => {
                  const url = typeof window !== 'undefined' ? window.prompt('Enter URL (https://...):') : null;
                  if (url && /^https?:\/\//i.test(url.trim())) {
                    applyFormatCommand('createLink', url.trim());
                  }
                }}
              >
                <Link2 className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900"
                title="Insert inline image"
                onClick={() => inlineImageInputRef.current?.click()}
              >
                <ImagePlus className="w-3.5 h-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Clear formatting" onClick={() => applyFormatCommand('removeFormat')}>
                <RemoveFormatting className="w-3.5 h-3.5" />
              </Button>
              <div className="ml-auto flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setRequestReadReceipt((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors',
                    requestReadReceipt
                      ? 'bg-zinc-100 text-zinc-900 border border-zinc-300'
                      : 'text-zinc-500 hover:bg-zinc-100'
                  )}
                  title="Request Read Receipt (Disposition-Notification-To)"
                >
                  <CheckCheck className="w-3 h-3" />
                  <span>Read receipt</span>
                </button>
              </div>
              <input
                type="file"
                ref={inlineImageInputRef}
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="hidden"
                onChange={(e) => handleInsertInlineImage(e.target.files)}
              />
            </div>

            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label="Message body"
              data-placeholder="Write your message... (Press Cmd/Ctrl + Enter to send)"
              onInput={(e) => {
                const el = e.currentTarget;
                updateComposeState({
                  bodyHtml: sanitizeEmailHtml(el.innerHTML),
                  bodyText: el.innerText || '',
                });
              }}
              onPaste={(e) => {
                const items = e.clipboardData?.items;
                if (items) {
                  for (let i = 0; i < items.length; i++) {
                    if (items[i].type.startsWith('image/')) {
                      const f = items[i].getAsFile();
                      if (f) {
                        e.preventDefault();
                        const dt = new DataTransfer();
                        dt.items.add(f);
                        void handleInsertInlineImage(dt.files);
                        return;
                      }
                    }
                  }
                }
              }}
              className="flex-1 min-h-[160px] bg-white outline-none text-xs sm:text-sm text-zinc-800 leading-relaxed empty:before:content-[attr(data-placeholder)] empty:before:text-zinc-400 [&_blockquote]:border-l-2 [&_blockquote]:border-zinc-300 [&_blockquote]:pl-3 [&_blockquote]:text-zinc-600 [&_a]:text-blue-600 [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
            />
            {isUploadingAttachment && (
              <div className="flex items-center gap-1.5 text-xs text-zinc-900 pt-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Uploading attachment to Stalwart...</span>
              </div>
            )}

            {/* Gmail-style trimmed content toggle (•••) */}
            {quotedText && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuotedText(!showQuotedText)}
                  className="w-7 h-4 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-600 flex items-center justify-center text-[10px] font-bold leading-none tracking-widest transition-colors border border-zinc-300 shadow-2xs cursor-pointer"
                  title={showQuotedText ? 'Hide trimmed content' : 'Show trimmed content'}
                >
                  •••
                </button>
                {showQuotedText && (
                  <div className="mt-2.5 pl-3 border-l-2 border-zinc-300 text-xs text-zinc-500 whitespace-pre-wrap font-sans leading-relaxed">
                    {quotedText}
                  </div>
                )}
              </div>
            )}

            {/* Hidden File Input */}
            <input
              type="file"
              ref={fileInputRef}
              multiple
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files)}
            />

            {/* Attachments List */}
            {attachments.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-zinc-100">
                <span className="text-[10px] font-medium text-zinc-400 uppercase tracking-wider">
                  Attachments ({attachments.length})
                </span>
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att) => (
                    <div
                      key={att.blobId}
                      className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-zinc-50 border border-zinc-200 text-xs"
                    >
                      <FileText className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <span className="font-medium text-zinc-800 truncate max-w-[180px]">
                        {att.name}
                      </span>
                      <span className="text-[10px] text-zinc-400 font-mono">
                        {(att.size / 1024).toFixed(0)} KB
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) =>
                            prev.filter((x) => x.blobId !== att.blobId)
                          )
                        }
                        className="text-zinc-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Action Footer */}
          <div className="px-4 py-2.5 border-t border-zinc-200 bg-zinc-50 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Split Send Button with Scheduled Send */}
              <div className="inline-flex items-center rounded-lg shadow-xs overflow-hidden border border-zinc-950 bg-zinc-950">
                <Button
                  type="button"
                  disabled={isSending}
                  onClick={handleSend}
                  className="h-8 px-3.5 bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white font-semibold text-xs gap-1.5 rounded-none border-r border-zinc-800"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSending ? 'Sending...' : 'Send'}</span>
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={isSending}
                      className="h-8 px-1.5 bg-zinc-950 hover:bg-zinc-800 text-white flex items-center justify-center transition"
                      title="More sending options"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56 text-xs">
                    <div className="px-2 py-1 text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
                      Scheduled Delivery
                    </div>
                    <DropdownMenuItem
                      onClick={() => {
                        const tomorrow8 = new Date();
                        tomorrow8.setDate(tomorrow8.getDate() + 1);
                        tomorrow8.setHours(8, 0, 0, 0);
                        handleScheduleSend('Tomorrow morning', tomorrow8);
                      }}
                      className="cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5 mr-2 text-zinc-500" />
                      <span>Tomorrow morning &middot; 8:00 AM</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        const tomorrow13 = new Date();
                        tomorrow13.setDate(tomorrow13.getDate() + 1);
                        tomorrow13.setHours(13, 0, 0, 0);
                        handleScheduleSend('Tomorrow afternoon', tomorrow13);
                      }}
                      className="cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5 mr-2 text-zinc-500" />
                      <span>Tomorrow afternoon &middot; 1:00 PM</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        const nextMon = new Date();
                        nextMon.setDate(nextMon.getDate() + ((1 + 7 - nextMon.getDay()) % 7 || 7));
                        nextMon.setHours(8, 0, 0, 0);
                        handleScheduleSend('Monday morning', nextMon);
                      }}
                      className="cursor-pointer"
                    >
                      <Calendar className="w-3.5 h-3.5 mr-2 text-zinc-500" />
                      <span>Monday morning &middot; 8:00 AM</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* Snippet Templates Dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700 gap-1"
                    title="Insert dynamic template"
                  >
                    <FileText className="w-3.5 h-3.5 text-slate-600" />
                    <span className="hidden sm:inline">Snippets</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64 text-xs">
                  <div className="px-2 py-1 text-[11px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                    <span>Your Saved Snippets</span>
                  </div>
                  {userSnippets.length === 0 ? (
                    <div className="px-3 py-2 text-zinc-400 text-xs italic">
                      No saved snippets yet.
                    </div>
                  ) : (
                    userSnippets.map((tmpl) => (
                      <DropdownMenuItem
                        key={tmpl.id}
                        onClick={() => handleApplySnippet(tmpl.body)}
                        className="cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 mr-2 text-slate-500 shrink-0" />
                        <span className="truncate">{tmpl.title}</span>
                      </DropdownMenuItem>
                    ))
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => {
                      if (typeof window !== 'undefined') {
                        window.dispatchEvent(
                          new CustomEvent('revlet_open_settings_tab', { detail: 'snippets' })
                        );
                      }
                    }}
                    className="cursor-pointer text-zinc-900 hover:text-zinc-700 font-medium"
                  >
                    <Settings className="w-3.5 h-3.5 mr-2 text-zinc-900" />
                    <span>Manage Snippets in Settings</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Attach File Button */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="h-8 px-2.5 text-xs border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700 gap-1.5"
              >
                <Paperclip className="w-3.5 h-3.5 text-zinc-500" />
                <span>Attach</span>
              </Button>

              {/* Save Draft Button */}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => triggerSaveDraft(true)}
                disabled={draftStatus === 'saving'}
                className="h-8 px-2 text-xs text-zinc-600 hover:text-zinc-900 gap-1"
                title="Save draft"
              >
                <Save className="w-3.5 h-3.5 text-zinc-500" />
                <span className="hidden md:inline">Save</span>
              </Button>
            </div>

            <div className="flex items-center gap-2">
              {draftStatus === 'saving' && (
                <span className="text-[11px] text-zinc-400 italic">Saving draft...</span>
              )}
              {draftStatus === 'saved' && (
                <span className="text-[11px] text-zinc-500 flex items-center gap-1">
                  <Check className="w-3 h-3 text-emerald-600" />
                  <span className="hidden sm:inline">Saved</span>
                </span>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleDiscardDraft}
                className="h-8 w-8 text-zinc-400 hover:text-red-600 hover:bg-red-50"
                title="Discard draft"
                aria-label="Discard draft"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
