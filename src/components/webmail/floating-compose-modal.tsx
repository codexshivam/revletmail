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
  Type,
} from 'lucide-react';
import { sanitizeEmailHtml } from '@/lib/html-sanitizer';
import { optimizeAttachmentForUpload } from '@/lib/attachment-compressor';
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
    sharedMailboxes,
    activeMailboxEmails,
    sendOutboundEmail,
    saveDraft,
    discardDraft,
    userSettings,
  } = useRevletMail();
  const { toast } = useToast();

  const [isMinimized, setIsMinimized] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [recipientInput, setRecipientInput] = useState('');
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [showFormattingBar, setShowFormattingBar] = useState(true);
  const [activeFormats, setActiveFormats] = useState<Record<string, boolean>>({});
  const [showLinkPopover, setShowLinkPopover] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const savedRangeRef = useRef<Range | null>(null);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduleDateInput, setScheduleDateInput] = useState('');
  const [scheduleTimeInput, setScheduleTimeInput] = useState('09:00');
  const [scheduleError, setScheduleError] = useState('');
  const editorRef = useRef<HTMLDivElement | null>(null);
  const inlineImageInputRef = useRef<HTMLInputElement | null>(null);
  const toInputRef = useRef<HTMLInputElement | null>(null);
  const ccInputRef = useRef<HTMLInputElement | null>(null);
  const bccInputRef = useRef<HTMLInputElement | null>(null);
  const [ccInput, setCcInput] = useState('');
  const [bccInput, setBccInput] = useState('');
  const [attachments, setAttachments] = useState<JmapAttachment[]>([]);
  const [showDirectorySuggestions, setShowDirectorySuggestions] = useState<'to' | 'cc' | 'bcc' | null>(null);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);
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

  const prevIsOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = composeState.isOpen && !prevIsOpenRef.current;
    prevIsOpenRef.current = composeState.isOpen;
    if (!composeState.isOpen) return;
    // Hydrate quotedText & attachments only when opening a compose session or switching
    // reply target — NEVER wipe live attachments when autosave updates composeState.draftId!
    if (justOpened || composeState.replyToMessageId) {
      setQuotedText(composeState.quotedText || '');
      setShowQuotedText(false);
      setAttachments(composeState.attachments ? [...composeState.attachments] : []);
    }
  }, [composeState.isOpen, composeState.replyToMessageId, composeState.quotedText, composeState.attachments]);

  useEffect(() => {
    const loadFromLocal = () => {
      try {
        const saved = localStorage.getItem('revlet_user_snippets');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setUserSnippets(parsed);
            return;
          }
        }
      } catch {}
      setUserSnippets([]);
    };

    const loadSnippets = async () => {
      loadFromLocal();
      try {
        const res = await fetch('/api/mail/settings', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (data?.ok && Array.isArray(data.snippets)) {
          setUserSnippets(data.snippets);
          try {
            localStorage.setItem('revlet_user_snippets', JSON.stringify(data.snippets));
          } catch {}
        }
      } catch {}
    };

    void loadSnippets();
    window.addEventListener('revlet_snippets_updated', loadFromLocal);
    return () => window.removeEventListener('revlet_snippets_updated', loadFromLocal);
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
  const inFlightDraftPromiseRef = useRef<Promise<string | null> | null>(null);
  const draftSaveAbortedRef = useRef(false);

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
    if (composeState.cc.length > 0) setShowCc(true);
    if (composeState.bcc.length > 0) setShowBcc(true);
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
      setShowCc(composeState.cc.length > 0);
      setShowBcc(composeState.bcc.length > 0);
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
      draftSaveAbortedRef.current = false;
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
    async (isManual = false): Promise<boolean> => {
      if (isSavingDraftRef.current || draftSaveAbortedRef.current) return true;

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

      if (!hasContent) {
        if (isManual) {
          toast({ title: 'Add a recipient, subject, or message to save a draft' });
        }
        return true;
      }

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
        return true;
      }

      isSavingDraftRef.current = true;
      setDraftStatus('saving');
      let savePromise: Promise<string | null> | null = null;
      savePromise = (async () => {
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
            // If the user already clicked Send while this save was in-flight,
            // don't re-populate composeState; return the new draftId so handleSend destroys it.
            if (!draftSaveAbortedRef.current) {
              updateComposeState({ draftId: res.draftId, attachments: cur.attachments });
              setDraftStatus('saved');
              if (isManual) {
                toast({ title: 'Draft saved' });
              }
            }
            return res.draftId;
          } else {
            if (!draftSaveAbortedRef.current) {
              setDraftStatus('idle');
              if (isManual) {
                toast({
                  title: 'Could not save draft',
                  description: 'Please try again.',
                  variant: 'destructive',
                });
              }
            }
            return null;
          }
        } finally {
          isSavingDraftRef.current = false;
          if (inFlightDraftPromiseRef.current === savePromise) {
            inFlightDraftPromiseRef.current = null;
          }
        }
      })();
      inFlightDraftPromiseRef.current = savePromise;
      const savedId = await savePromise;
      return Boolean(savedId);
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
      composeState.bodyText.trim().length > 0 ||
      Boolean(composeState.bodyHtml && composeState.bodyHtml.trim()) ||
      attachments.length > 0;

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
    composeState.bodyHtml,
    composeState.to,
    composeState.cc,
    composeState.bcc,
    attachments.length,
    recipientInput,
    ccInput,
    bccInput,
    triggerSaveDraft,
  ]);

  const directoryItems = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ label: string; email: string; kind: 'MAILBOX' | 'ALIAS' | 'GROUP' | 'CONTACT' }> = [];
    const pushUnique = (label: string, email: string, kind: 'MAILBOX' | 'ALIAS' | 'GROUP' | 'CONTACT') => {
      const clean = (email || '').trim().toLowerCase();
      if (!clean || !clean.includes('@') || seen.has(clean)) return;
      seen.add(clean);
      items.push({ label: (label || clean).trim(), email: clean, kind });
    };

    orgMailboxes.forEach((m) => pushUnique(`${m.display_name} (${m.department_group})`, m.primary_email, 'MAILBOX'));
    orgEmailAliases.forEach((a) => pushUnique(a.display_name, a.alias_email, 'ALIAS'));
    orgGroupAliases.forEach((g) => pushUnique(`${g.name} (${g.member_emails.length} members)`, g.group_email, 'GROUP'));
    (sharedMailboxes || []).forEach((sm) => pushUnique(sm.displayName || sm.email, sm.email, 'MAILBOX'));
    (activeMailboxEmails || []).slice(0, 150).forEach((em) => {
      if (em.from?.email) pushUnique(em.from.name || em.from.email, em.from.email, 'CONTACT');
      (em.to || []).forEach((t) => pushUnique(t.name || t.email, t.email, 'CONTACT'));
      (em.cc || []).forEach((c) => pushUnique(c.name || c.email, c.email, 'CONTACT'));
    });

    return items;
  }, [orgMailboxes, orgEmailAliases, orgGroupAliases, sharedMailboxes, activeMailboxEmails]);

  const contactLabelByEmail = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of directoryItems) {
      map.set(item.email, item.label);
    }
    return map;
  }, [directoryItems]);

  const getDirectorySuggestions = useCallback(
    (query: string, field: 'to' | 'cc' | 'bcc') => {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      const existingInField = new Set(composeState[field].map((e) => e.toLowerCase()));
      return directoryItems
        .filter(
          (item) =>
            !existingInField.has(item.email) &&
            (item.email.toLowerCase().includes(q) || item.label.toLowerCase().includes(q))
        )
        .slice(0, 8);
    },
    [directoryItems, composeState.to, composeState.cc, composeState.bcc]
  );

  const directorySuggestions = useMemo(() => {
    if (showDirectorySuggestions === 'to') return getDirectorySuggestions(recipientInput, 'to');
    if (showDirectorySuggestions === 'cc') return getDirectorySuggestions(ccInput, 'cc');
    if (showDirectorySuggestions === 'bcc') return getDirectorySuggestions(bccInput, 'bcc');
    return [];
  }, [showDirectorySuggestions, recipientInput, ccInput, bccInput, getDirectorySuggestions]);

  useEffect(() => {
    setActiveSuggestionIdx(0);
  }, [directorySuggestions.length, showDirectorySuggestions]);

  const syncActiveFormats = useCallback(() => {
    if (typeof document === 'undefined') return;
    try {
      setActiveFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strikeThrough: document.queryCommandState('strikeThrough'),
        insertUnorderedList: document.queryCommandState('insertUnorderedList'),
        insertOrderedList: document.queryCommandState('insertOrderedList'),
      });
    } catch {
      // Ignore queryCommandState errors when selection is outside editor
    }
  }, []);

  const [mobileViewportHeight, setMobileViewportHeight] = useState<number | null>(null);

  // Track visualViewport height on mobile so composer controls & Send button stay reachable when keyboard opens
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const updateHeight = () => {
      if (window.innerWidth < 640) {
        setMobileViewportHeight(Math.round(vv.height));
      } else {
        setMobileViewportHeight(null);
      }
    };
    updateHeight();
    vv.addEventListener('resize', updateHeight);
    vv.addEventListener('scroll', updateHeight);
    window.addEventListener('resize', updateHeight);
    return () => {
      vv.removeEventListener('resize', updateHeight);
      vv.removeEventListener('scroll', updateHeight);
      window.removeEventListener('resize', updateHeight);
    };
  }, []);

  if (!composeState.isOpen || !selectedIdentity) return null;

  const isValidRecipientEmail = (email: string) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());

  const addChipsToField = (field: 'to' | 'cc' | 'bcc', input: string) => {
    const emails = extractEmailList(input);
    if (emails.length === 0) return;
    const current = composeState[field];
    const existing = new Set(current.map((e) => e.toLowerCase()));
    const toAdd = emails.filter((e) => !existing.has(e.toLowerCase()));
    if (toAdd.length > 0) {
      updateComposeState({ [field]: [...current, ...toAdd] });
    }
    if (field === 'to') setRecipientInput('');
    if (field === 'cc') setCcInput('');
    if (field === 'bcc') setBccInput('');
    setShowDirectorySuggestions(null);
  };

  const removeChipFromField = (field: 'to' | 'cc' | 'bcc', email: string) => {
    updateComposeState({
      [field]: composeState[field].filter((item) => item !== email),
    });
  };

  const moveChipBetweenFields = (
    email: string,
    fromField: 'to' | 'cc' | 'bcc',
    toField: 'to' | 'cc' | 'bcc'
  ) => {
    if (fromField === toField) return;
    const nextFrom = composeState[fromField].filter((item) => item !== email);
    const existingTarget = new Set(composeState[toField].map((e) => e.toLowerCase()));
    const nextTo = existingTarget.has(email.toLowerCase())
      ? composeState[toField]
      : [...composeState[toField], email];
    updateComposeState({
      [fromField]: nextFrom,
      [toField]: nextTo,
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
      const saved = await triggerSaveDraft(false);
      if (saved === false) {
        toast({
          title: 'Could not save draft',
          description: 'Your unsaved edits were kept open. Please retry saving before closing.',
          variant: 'destructive',
        });
        return;
      }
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
    }
    if (editorRef.current) {
      editorRef.current.innerHTML = '';
    }
    lastSavedSigRef.current = '';
    setRecipientInput('');
    setCcInput('');
    setBccInput('');
    setQuotedText('');
    setAttachments([]);
    setDraftStatus('idle');
    updateComposeState({
      draftId: null,
      to: [],
      cc: [],
      bcc: [],
      subject: '',
      bodyText: '',
      bodyHtml: '',
      quotedText: '',
      attachments: [],
    });
    toast({ title: 'Draft discarded' });
    closeCompose();
  };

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

    const escapeVar = (v: string) =>
      v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const populatedRaw = snippetBody
      .replace(/\{\{first_name\}\}/g, escapeVar(firstName))
      .replace(/\{\{my_name\}\}/g, escapeVar(myName))
      .replace(/\{\{date\}\}/g, escapeVar(today));

    const looksLikeHtml = /<[a-z][\s\S]*>/i.test(populatedRaw);
    const snippetHtml = sanitizeEmailHtml(
      looksLikeHtml
        ? populatedRaw
        : populatedRaw
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/\r?\n/g, '<br />')
    );

    if (editorRef.current) {
      const existingHtml = editorRef.current.innerHTML.trim();
      const combinedHtml = existingHtml
        ? `${existingHtml}<br /><br />${snippetHtml}`
        : snippetHtml;
      editorRef.current.innerHTML = combinedHtml;
      updateComposeState({
        bodyHtml: sanitizeEmailHtml(editorRef.current.innerHTML),
        bodyText: editorRef.current.innerText || '',
      });
    } else {
      const plainPopulated = populatedRaw.replace(/<[^>]+>/g, '');
      const nextText = (composeState.bodyText ? composeState.bodyText + '\n\n' : '') + plainPopulated;
      updateComposeState({
        bodyText: nextText,
        bodyHtml: snippetHtml,
      });
    }
    toast({
      title: 'Snippet inserted',
      description: 'Template applied with formatting.',
    });
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploadingAttachment(true);
    const uploaded: JmapAttachment[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const rawFile = files[i];
        const optimized = await optimizeAttachmentForUpload(rawFile);
        const f = optimized.file;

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
        const nextAttachments = [...latestDraftRef.current.attachments, ...uploaded];
        setAttachments(nextAttachments);
        updateComposeState({ attachments: nextAttachments });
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
    syncActiveFormats();
  };

  const openInlineLinkPopover = () => {
    if (typeof window !== 'undefined') {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        savedRangeRef.current = sel.getRangeAt(0).cloneRange();
      }
    }
    setLinkUrlInput('https://');
    setShowLinkPopover(true);
  };

  const applyInlineLink = () => {
    const url = linkUrlInput.trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      setShowLinkPopover(false);
      return;
    }
    const el = editorRef.current;
    if (el) {
      el.focus();
      if (savedRangeRef.current && typeof window !== 'undefined') {
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(savedRangeRef.current);
        }
      }
      document.execCommand('createLink', false, url);
      updateComposeState({
        bodyHtml: sanitizeEmailHtml(el.innerHTML),
        bodyText: el.innerText || '',
      });
    }
    savedRangeRef.current = null;
    setShowLinkPopover(false);
    setLinkUrlInput('');
  };

  const handleInsertInlineImage = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const rawFile = files[0];
    if (!rawFile.type.startsWith('image/')) return;
    setIsUploadingAttachment(true);
    try {
      const optimized = await optimizeAttachmentForUpload(rawFile);
      const file = optimized.file;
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
        const nextAttachments = [...latestDraftRef.current.attachments, att];
        setAttachments(nextAttachments);
        updateComposeState({ attachments: nextAttachments });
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
    if (isUploadingAttachment) {
      toast({
        title: 'Uploads in progress',
        description: 'Wait for all attachments to finish uploading before scheduling.',
        variant: 'destructive',
      });
      return;
    }

    const extraTo = extractEmailList(recipientInput);
    const extraCc = extractEmailList(ccInput);
    const extraBcc = extractEmailList(bccInput);
    const finalTo = Array.from(new Set([...composeState.to, ...extraTo]));
    const finalCc = Array.from(new Set([...composeState.cc, ...extraCc]));
    const finalBcc = Array.from(new Set([...composeState.bcc, ...extraBcc]));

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
          cc: finalCc,
          bcc: finalBcc,
          subject: composeState.subject || '(No Subject)',
          bodyText: composeState.bodyText,
          bodyHtml: composeState.bodyHtml || '',
          attachments: attachments.map((a) => ({
            blobId: a.blobId,
            name: a.name,
            type: a.type,
            size: a.size,
            disposition: a.disposition || 'attachment',
          })),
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
    if (isSubmittingRef.current) return;

    const findInvalidTokens = (raw: string): string[] =>
      raw
        .split(/[,;\n\r\t]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .filter((token) => {
          const match =
            token.match(/<([^>]+)>/) ||
            token.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
          const candidate = match ? match[1].trim() : token;
          return !isValidRecipientEmail(candidate);
        });

    const invalidTo = [
      ...composeState.to.filter((e) => !isValidRecipientEmail(e)),
      ...findInvalidTokens(recipientInput),
    ];
    if (invalidTo.length > 0) {
      toast({
        title: 'Invalid recipient address',
        description: `The address "${invalidTo[0]}" in the To field is not valid.`,
        variant: 'destructive',
      });
      toInputRef.current?.focus();
      return;
    }

    const invalidCc = [
      ...composeState.cc.filter((e) => !isValidRecipientEmail(e)),
      ...findInvalidTokens(ccInput),
    ];
    if (invalidCc.length > 0) {
      toast({
        title: 'Invalid Cc address',
        description: `The address "${invalidCc[0]}" in the Cc field is not valid.`,
        variant: 'destructive',
      });
      setShowCc(true);
      ccInputRef.current?.focus();
      return;
    }

    const invalidBcc = [
      ...composeState.bcc.filter((e) => !isValidRecipientEmail(e)),
      ...findInvalidTokens(bccInput),
    ];
    if (invalidBcc.length > 0) {
      toast({
        title: 'Invalid Bcc address',
        description: `The address "${invalidBcc[0]}" in the Bcc field is not valid.`,
        variant: 'destructive',
      });
      setShowBcc(true);
      bccInputRef.current?.focus();
      return;
    }

    const extraTo = extractEmailList(recipientInput);
    const finalTo = Array.from(new Set([...composeState.to, ...extraTo]));

    if (finalTo.length === 0) {
      toast({
        title: 'Recipient required',
        description: 'Please add at least one recipient in the To field.',
        variant: 'destructive',
      });
      toInputRef.current?.focus();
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

    // Immediately cancel any pending auto-save debounce and suppress new draft saves
    draftSaveAbortedRef.current = true;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const pendingDraftSave = inFlightDraftPromiseRef.current;

    const stashedIdentity = selectedIdentity;
    const stashedRawSubject = composeState.subject;
    const stashedSubject = composeState.subject.trim() || '(No Subject)';
    const stashedBodyHtml = sanitizeEmailHtml(
      editorRef.current?.innerHTML ?? composeState.bodyHtml ?? ''
    );
    const stashedBody = (
      editorRef.current?.innerText ?? composeState.bodyText ?? ''
    ).replace(/\u00A0/g, ' ');
    const stashedQuotedText = quotedText.trim();
    const stashedDraftId = composeState.draftId || latestDraftRef.current.draftId;
    const stashedInReplyTo = composeState.replyInReplyTo || [];
    const stashedReferences = composeState.replyReferences || [];
    const stashedThreadId = composeState.replyThreadId || null;
    const stashedAttachments = [...attachments];
    const stashedAutoMatchedAlias = composeState.autoMatchedAlias || null;

    const restoreStashedCompose = () => {
      draftSaveAbortedRef.current = false;
      updateComposeState({
        isOpen: true,
        draftId: latestDraftRef.current.draftId || stashedDraftId,
        fromIdentityId: stashedIdentity.id,
        to: finalTo,
        cc: finalCc,
        bcc: finalBcc,
        subject: stashedRawSubject,
        bodyText: stashedBody,
        bodyHtml: stashedBodyHtml,
        quotedText: stashedQuotedText,
        replyInReplyTo: stashedInReplyTo,
        replyReferences: stashedReferences,
        replyThreadId: stashedThreadId,
        attachments: stashedAttachments,
        autoMatchedAlias: stashedAutoMatchedAlias,
      });
      setAttachments(stashedAttachments);
    };

    // Close compose immediately to provide seamless Gmail-style instant UX
    closeCompose();
    setRecipientInput('');
    setCcInput('');
    setBccInput('');
    setAttachments([]);
    isSubmittingRef.current = false;

    const dispatchMessage = async () => {
      setIsSending(true);
      try {
        // Wait for any in-flight auto-save to finish so we destroy the final Stalwart draft ID
        let resolvedInFlightDraftId: string | null = null;
        if (pendingDraftSave) {
          try {
            resolvedInFlightDraftId = await pendingDraftSave;
          } catch {
            // Non-blocking
          }
        }
        const finalDraftId = resolvedInFlightDraftId || stashedDraftId || undefined;

        const result = await sendOutboundEmail({
          fromIdentityId: stashedIdentity.id,
          to: finalTo,
          cc: finalCc,
          bcc: finalBcc,
          subject: stashedSubject,
          bodyText: stashedBody,
          bodyHtml: stashedBodyHtml,
          quotedText: stashedQuotedText,
          inReplyTo: stashedInReplyTo,
          references: stashedReferences,
          threadId: stashedThreadId,
          attachments: stashedAttachments,
          draftId: finalDraftId,
        });

        if (!result.ok) {
          restoreStashedCompose();
          toast({
            title: 'Message could not be sent',
            description: result.smtpMessage,
            variant: 'destructive',
          });
        } else {
          // If JMAP created a new draft ID mid-flight while an older draft ID was also known, ensure both are gone
          if (stashedDraftId && resolvedInFlightDraftId && stashedDraftId !== resolvedInFlightDraftId) {
            void discardDraft(stashedDraftId).catch(() => {});
          }
          toast({
            title: 'Message sent',
            description: `Delivered to ${finalTo.join(', ')}`,
          });
        }
      } finally {
        setIsSending(false);
      }
    };

    // User-configured cancellable Undo Send queue window (default 5s)
    const rawUndo = typeof window !== 'undefined'
      ? localStorage.getItem('revlet_setting_undosend')
      : null;
    const parsedUndo = rawUndo !== null ? parseInt(rawUndo, 10) : NaN;
    const undoSeconds =
      typeof userSettings?.undoSendSeconds === 'number' && userSettings.undoSendSeconds >= 0
        ? userSettings.undoSendSeconds
        : Number.isFinite(parsedUndo) && parsedUndo >= 0
        ? parsedUndo
        : 5;
    const undoDelayMs = undoSeconds * 1000;

    if (undoDelayMs === 0) {
      void dispatchMessage();
      return;
    }

    let isCancelled = false;
    const timer = setTimeout(() => {
      if (isCancelled) return;
      void dispatchMessage();
    }, undoDelayMs);

    undoTimeoutRef.current = timer;

    toast({
      title: 'Sending...',
      description: `Sending to ${finalTo.join(', ')} in ${undoSeconds}s`,
      duration: undoDelayMs + 1000,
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
              title: 'Sending undone',
              description: 'Message draft restored to compose editor.',
            });
          }}
        >
          Undo
        </Button>
      ),
    });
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
      style={mobileViewportHeight ? { height: `${mobileViewportHeight}px` } : undefined}
      className={cn(
        'fixed z-50 bg-white transition-all duration-200 flex flex-col overflow-hidden',
        // Mobile screen: full screen with safe-area padding
        'inset-0 w-full h-[100dvh] rounded-none border-0 shadow-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:pt-0 sm:pb-0',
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
        className="h-12 sm:h-11 bg-zinc-900 text-white px-3 sm:px-4 flex items-center justify-between shrink-0 cursor-pointer select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleCloseModal();
            }}
            className="sm:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-zinc-400 hover:text-white rounded"
            title="Close"
            aria-label="Close composer"
          >
            <X className="w-5 h-5" />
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
                <SelectTrigger className="h-8 w-full text-xs bg-white border-zinc-200 font-medium text-zinc-900 shadow-2xs overflow-hidden [&>span]:min-w-0 [&>span]:flex-1 [&>span]:overflow-hidden">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sortedJmapIdentities.map((idItem) => (
                    <SelectItem
                      key={idItem.id}
                      value={idItem.id}
                      className="text-xs group cursor-pointer focus:bg-zinc-950 focus:text-white data-[highlighted]:bg-zinc-950 data-[highlighted]:text-white"
                    >
                      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 max-w-full">
                        <span className="font-medium text-zinc-900 whitespace-nowrap shrink-0 group-data-[highlighted]:!text-white group-focus:!text-white">
                          {idItem.name}
                        </span>
                        <span className="font-mono text-zinc-500 truncate min-w-0 group-data-[highlighted]:!text-white/80 group-focus:!text-white/80">
                          &lt;{idItem.email}&gt;
                        </span>
                        {idItem.isPrimary && (
                          <span className="hidden sm:inline-flex shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-900 text-white group-data-[highlighted]:!bg-white/20 group-data-[highlighted]:!text-white group-focus:!bg-white/20 group-focus:!text-white">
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

          {/* To, Cc, and Bcc Recipient Rows (Gmail-style chips, drag-and-drop, keyboard-navigable autocomplete) */}
          {(
            [
              {
                field: 'to' as const,
                label: 'To',
                value: recipientInput,
                setValue: setRecipientInput,
                inputRef: toInputRef,
                placeholder:
                  composeState.to.length === 0
                    ? 'Recipients'
                    : 'Add another...',
                visible: true,
                rowBg: '',
              },
              {
                field: 'cc' as const,
                label: 'Cc',
                value: ccInput,
                setValue: setCcInput,
                inputRef: ccInputRef,
                placeholder:
                  composeState.cc.length === 0
                    ? 'Cc recipients'
                    : 'Add another...',
                visible: showCc,
                rowBg: 'bg-zinc-50/50',
              },
              {
                field: 'bcc' as const,
                label: 'Bcc',
                value: bccInput,
                setValue: setBccInput,
                inputRef: bccInputRef,
                placeholder:
                  composeState.bcc.length === 0
                    ? 'Bcc recipients'
                    : 'Add another...',
                visible: showBcc,
                rowBg: 'bg-zinc-50/50',
              },
            ] as const
          )
            .filter((cfg) => cfg.visible)
            .map((cfg) => {
              const list = composeState[cfg.field];
              const isDropdownOpen =
                showDirectorySuggestions === cfg.field &&
                directorySuggestions.length > 0;

              return (
                <div
                  key={cfg.field}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('application/x-revlet-chip')) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                    }
                  }}
                  onDrop={(e) => {
                    const raw = e.dataTransfer.getData('application/x-revlet-chip');
                    if (!raw) return;
                    e.preventDefault();
                    try {
                      const parsed = JSON.parse(raw);
                      if (parsed?.email && parsed?.fromField) {
                        moveChipBetweenFields(parsed.email, parsed.fromField, cfg.field);
                      }
                    } catch {}
                  }}
                  className={cn(
                    'px-4 py-1.5 border-b border-zinc-200 relative',
                    cfg.rowBg
                  )}
                >
                  <div className="flex items-start gap-2">
                    <span className="text-xs font-medium text-zinc-500 w-10 shrink-0 pt-1.5 flex items-center gap-1">
                      {cfg.label}
                      {list.length > 2 && (
                        <span className="text-[10px] font-mono text-zinc-500 bg-zinc-200/80 px-1 rounded font-semibold">
                          {list.length}
                        </span>
                      )}
                    </span>

                    <div
                      onClick={() => cfg.inputRef.current?.focus()}
                      className="flex-1 min-w-0 max-h-24 overflow-y-auto custom-scrollbar flex items-center gap-1.5 flex-wrap py-0.5 cursor-text"
                    >
                      {list.map((email) => {
                        const valid = isValidRecipientEmail(email);
                        const contactName = contactLabelByEmail.get(email.toLowerCase());
                        const chipLabel =
                          contactName && contactName.toLowerCase() !== email.toLowerCase()
                            ? contactName
                            : email;
                        return (
                          <span
                            key={email}
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData(
                                'application/x-revlet-chip',
                                JSON.stringify({ email, fromField: cfg.field })
                              );
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDoubleClick={() => {
                              removeChipFromField(cfg.field, email);
                              cfg.setValue(email);
                              setTimeout(() => cfg.inputRef.current?.focus(), 0);
                            }}
                            title={`${email}${valid ? ' (double-click to edit, drag to move)' : ' (invalid email address)'}`}
                            className={cn(
                              'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border shrink-0 cursor-grab active:cursor-grabbing select-none',
                              valid
                                ? 'bg-zinc-100 text-zinc-900 border-zinc-200 hover:bg-zinc-200/70'
                                : 'bg-red-50 text-red-800 border-red-300'
                            )}
                          >
                            <span className="text-[11px] truncate max-w-[200px]">
                              {chipLabel}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeChipFromField(cfg.field, email);
                              }}
                              className={cn(
                                'rounded-full p-0.5 transition-colors',
                                valid
                                  ? 'text-zinc-400 hover:text-zinc-800 hover:bg-zinc-300/60'
                                  : 'text-red-500 hover:text-red-800 hover:bg-red-100'
                              )}
                              aria-label={`Remove ${email}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        );
                      })}

                      <input
                        ref={cfg.inputRef}
                        type="text"
                        value={cfg.value}
                        onFocus={() => setShowDirectorySuggestions(cfg.field)}
                        onBlur={() => {
                          if (cfg.value.trim()) {
                            addChipsToField(cfg.field, cfg.value);
                          }
                          setTimeout(
                            () =>
                              setShowDirectorySuggestions((cur) =>
                                cur === cfg.field ? null : cur
                              ),
                            180
                          );
                        }}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val.includes(',') || val.includes(';')) {
                            const parts = val.split(/[;,]/);
                            const committed = parts.slice(0, -1).join(',');
                            const trailing = parts[parts.length - 1] || '';
                            if (committed.trim()) {
                              addChipsToField(cfg.field, committed);
                            }
                            cfg.setValue(trailing);
                          } else {
                            cfg.setValue(val);
                          }
                          setShowDirectorySuggestions(cfg.field);
                        }}
                        onKeyDown={(e) => {
                          if (isDropdownOpen) {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setActiveSuggestionIdx((prev) =>
                                (prev + 1) % directorySuggestions.length
                              );
                              return;
                            }
                            if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setActiveSuggestionIdx((prev) =>
                                (prev - 1 + directorySuggestions.length) %
                                directorySuggestions.length
                              );
                              return;
                            }
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              setShowDirectorySuggestions(null);
                              return;
                            }
                            if (e.key === 'Enter' || e.key === 'Tab') {
                              const picked =
                                directorySuggestions[activeSuggestionIdx] ||
                                directorySuggestions[0];
                              if (picked) {
                                e.preventDefault();
                                addChipsToField(cfg.field, picked.email);
                                return;
                              }
                            }
                          }
                          if (
                            e.key === 'Enter' ||
                            e.key === ',' ||
                            e.key === ';' ||
                            (e.key === 'Tab' && cfg.value.trim())
                          ) {
                            e.preventDefault();
                            addChipsToField(cfg.field, cfg.value);
                          } else if (
                            e.key === 'Backspace' &&
                            !cfg.value &&
                            list.length > 0
                          ) {
                            removeChipFromField(cfg.field, list[list.length - 1]);
                          }
                        }}
                        onPaste={(e) => {
                          const pasteData = e.clipboardData.getData('text');
                          if (
                            pasteData &&
                            (pasteData.includes(',') ||
                              pasteData.includes(';') ||
                              pasteData.includes('\n') ||
                              /\s/.test(pasteData.trim()))
                          ) {
                            e.preventDefault();
                            addChipsToField(cfg.field, pasteData);
                          }
                        }}
                        placeholder={cfg.placeholder}
                        className="flex-1 min-w-[140px] text-base sm:text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none py-1 bg-transparent"
                      />
                    </div>

                    {cfg.field === 'to' && (!showCc || !showBcc) && (
                      <div className="flex items-center gap-1 shrink-0 self-start mt-1">
                        {!showCc && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowCc(true);
                              setTimeout(() => ccInputRef.current?.focus(), 0);
                            }}
                            className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 px-1.5 py-0.5 rounded hover:bg-zinc-100 transition-colors"
                          >
                            Cc
                          </button>
                        )}
                        {!showBcc && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowBcc(true);
                              setTimeout(() => bccInputRef.current?.focus(), 0);
                            }}
                            className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 px-1.5 py-0.5 rounded hover:bg-zinc-100 transition-colors"
                          >
                            Bcc
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Anchored Directory & Recent Contacts Autocomplete Dropdown */}
                  {isDropdownOpen && (
                    <div className="absolute left-14 right-4 top-full mt-1 bg-white border border-zinc-200 rounded-lg shadow-lg z-40 py-1 max-h-52 overflow-y-auto">
                      <div className="px-3 py-1 text-[10px] font-medium text-zinc-400 uppercase tracking-wider">
                        Contacts &amp; Directory
                      </div>
                      {directorySuggestions.map((item, idx) => {
                        const isHighlighted = idx === activeSuggestionIdx;
                        return (
                          <button
                            key={`${item.kind}-${item.email}`}
                            type="button"
                            onMouseEnter={() => setActiveSuggestionIdx(idx)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              addChipsToField(cfg.field, item.email);
                            }}
                            className={cn(
                              'w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer',
                              isHighlighted
                                ? 'bg-zinc-950 text-white'
                                : 'hover:bg-zinc-100 text-zinc-900'
                            )}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {item.kind === 'MAILBOX' && (
                                <UserCheck
                                  className={cn(
                                    'w-3.5 h-3.5 shrink-0',
                                    isHighlighted ? 'text-white' : 'text-zinc-500'
                                  )}
                                />
                              )}
                              {item.kind === 'ALIAS' && (
                                <AtSign
                                  className={cn(
                                    'w-3.5 h-3.5 shrink-0',
                                    isHighlighted ? 'text-white' : 'text-zinc-500'
                                  )}
                                />
                              )}
                              {item.kind === 'GROUP' && (
                                <Users
                                  className={cn(
                                    'w-3.5 h-3.5 shrink-0',
                                    isHighlighted ? 'text-white' : 'text-zinc-500'
                                  )}
                                />
                              )}
                              {item.kind === 'CONTACT' && (
                                <User
                                  className={cn(
                                    'w-3.5 h-3.5 shrink-0',
                                    isHighlighted ? 'text-white' : 'text-zinc-500'
                                  )}
                                />
                              )}
                              <span className="font-medium truncate">{item.label}</span>
                            </div>
                            <span
                              className={cn(
                                'font-mono text-[11px] shrink-0',
                                isHighlighted ? 'text-white/80' : 'text-zinc-500'
                              )}
                            >
                              {item.email}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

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
              className="flex-1 text-base sm:text-xs font-medium text-zinc-900 placeholder:text-zinc-400 placeholder:font-normal focus:outline-none bg-transparent"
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

            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label="Message body"
              data-placeholder="Write your message... (Press Cmd/Ctrl + Enter to send)"
              onKeyUp={syncActiveFormats}
              onMouseUp={syncActiveFormats}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                  e.preventDefault();
                  openInlineLinkPopover();
                }
              }}
              onInput={(e) => {
                const el = e.currentTarget;
                updateComposeState({
                  bodyHtml: sanitizeEmailHtml(el.innerHTML),
                  bodyText: el.innerText || '',
                });
                syncActiveFormats();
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
                const htmlPaste = e.clipboardData?.getData('text/html');
                if (htmlPaste) {
                  e.preventDefault();
                  const cleanHtml = sanitizeEmailHtml(htmlPaste);
                  document.execCommand('insertHTML', false, cleanHtml);
                  const el = e.currentTarget;
                  updateComposeState({
                    bodyHtml: sanitizeEmailHtml(el.innerHTML),
                    bodyText: el.innerText || '',
                  });
                }
              }}
              className="flex-1 min-h-[180px] bg-white outline-none text-base sm:text-sm text-zinc-800 leading-relaxed empty:before:content-[attr(data-placeholder)] empty:before:text-zinc-400 [&_blockquote]:border-l-2 [&_blockquote]:border-zinc-300 [&_blockquote]:pl-3 [&_blockquote]:text-zinc-600 [&_a]:text-blue-600 [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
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
                        onClick={() => {
                          const nextAttachments = attachments.filter((x) => x.blobId !== att.blobId);
                          setAttachments(nextAttachments);
                          updateComposeState({ attachments: nextAttachments });
                        }}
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

          {/* Docked Gmail-Style Formatting Toolbar & Inline Link Popover */}
          {showFormattingBar && (
            <div className="px-4 py-1.5 border-t border-zinc-100 bg-white flex flex-col gap-1.5 shrink-0">
              {showLinkPopover && (
                <div className="flex items-center gap-1.5 p-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-xs">
                  <Link2 className="w-3.5 h-3.5 text-zinc-500 shrink-0 ml-1" />
                  <input
                    type="url"
                    value={linkUrlInput}
                    onChange={(e) => setLinkUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        applyInlineLink();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setShowLinkPopover(false);
                      }
                    }}
                    placeholder="https://example.com"
                    autoFocus
                    className="flex-1 bg-white border border-zinc-200 rounded px-2 py-1 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900"
                  />
                  <Button type="button" size="sm" onClick={applyInlineLink} className="h-7 px-2.5 text-xs bg-zinc-950 text-white hover:bg-zinc-800">
                    Apply
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setShowLinkPopover(false)} className="h-7 px-2 text-xs text-zinc-600">
                    Cancel
                  </Button>
                </div>
              )}
              <div className="flex items-center gap-0.5 flex-wrap">
                <Button type="button" variant="ghost" size="sm" className={cn('h-7 w-7 p-0', activeFormats.bold ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Bold (Cmd/Ctrl+B)" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('bold')}>
                  <Bold className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className={cn('h-7 w-7 p-0', activeFormats.italic ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Italic (Cmd/Ctrl+I)" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('italic')}>
                  <Italic className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className={cn('h-7 w-7 p-0', activeFormats.underline ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Underline (Cmd/Ctrl+U)" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('underline')}>
                  <Underline className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className={cn('h-7 w-7 p-0', activeFormats.strikeThrough ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Strikethrough" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('strikeThrough')}>
                  <Strikethrough className="w-3.5 h-3.5" />
                </Button>
                <div className="w-px h-4 bg-zinc-200 mx-1" />
                <Button type="button" variant="ghost" size="sm" className={cn('h-7 w-7 p-0', activeFormats.insertUnorderedList ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Bulleted list" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('insertUnorderedList')}>
                  <List className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className={cn('h-7 w-7 p-0', activeFormats.insertOrderedList ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('insertOrderedList')}>
                  <ListOrdered className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Quote" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('formatBlock', 'blockquote')}>
                  <Quote className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Insert link (Cmd/Ctrl+K)" onMouseDown={(e) => e.preventDefault()} onClick={openInlineLinkPopover}>
                  <Link2 className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Insert inline image" onMouseDown={(e) => e.preventDefault()} onClick={() => inlineImageInputRef.current?.click()}>
                  <ImagePlus className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900" title="Clear formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('removeFormat')}>
                  <RemoveFormatting className="w-3.5 h-3.5" />
                </Button>
                <input
                  type="file"
                  ref={inlineImageInputRef}
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  className="hidden"
                  onChange={(e) => handleInsertInlineImage(e.target.files)}
                />
              </div>
            </div>
          )}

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
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => {
                        const tomorrow = new Date();
                        tomorrow.setDate(tomorrow.getDate() + 1);
                        const yyyy = tomorrow.getFullYear();
                        const mm = String(tomorrow.getMonth() + 1).padStart(2, '0');
                        const dd = String(tomorrow.getDate()).padStart(2, '0');
                        setScheduleDateInput(`${yyyy}-${mm}-${dd}`);
                        setScheduleTimeInput('09:00');
                        setScheduleError('');
                        setShowScheduleModal(true);
                      }}
                      className="cursor-pointer font-medium text-zinc-900"
                    >
                      <Calendar className="w-3.5 h-3.5 mr-2 text-zinc-900" />
                      <span>Pick date &amp; time...</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* Formatting Toolbar Toggle (Gmail-style 'A') */}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowFormattingBar((v) => !v)}
                className={cn(
                  'h-8 w-8 p-0 rounded-md transition-colors',
                  showFormattingBar
                    ? 'bg-zinc-200/80 text-zinc-950'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                )}
                title="Formatting options"
              >
                <Type className="w-3.5 h-3.5" />
              </Button>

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

      {/* Brand-Themed Custom Date & Time Picker for Schedule Send */}
      {showScheduleModal && (
        <div className="fixed inset-0 z-[70] bg-zinc-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-white border border-zinc-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-4 py-3 bg-zinc-950 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-zinc-300" />
                <span className="text-xs font-semibold tracking-tight">Schedule Send</span>
              </div>
              <button
                type="button"
                onClick={() => setShowScheduleModal(false)}
                className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Close schedule picker"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-xs">
              <p className="text-zinc-500 leading-relaxed">
                Choose the exact date and time to send this message.
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-700 block">
                    Date
                  </label>
                  <input
                    type="date"
                    value={scheduleDateInput}
                    min={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => {
                      setScheduleDateInput(e.target.value);
                      setScheduleError('');
                    }}
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 bg-white text-xs text-zinc-900 font-medium focus:outline-none focus:border-zinc-950"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-700 block">
                    Time
                  </label>
                  <input
                    type="time"
                    value={scheduleTimeInput}
                    onChange={(e) => {
                      setScheduleTimeInput(e.target.value);
                      setScheduleError('');
                    }}
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 bg-white text-xs text-zinc-900 font-medium focus:outline-none focus:border-zinc-950"
                  />
                </div>
              </div>

              {scheduleDateInput && scheduleTimeInput && !scheduleError && (
                <div className="px-3 py-2 rounded-lg bg-zinc-50 border border-zinc-200 text-[11px] text-zinc-700 flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-zinc-900 shrink-0" />
                  <span>
                    Scheduled for{' '}
                    <strong className="text-zinc-950">
                      {new Date(`${scheduleDateInput}T${scheduleTimeInput}`).toLocaleString(
                        undefined,
                        {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        }
                      )}
                    </strong>
                  </span>
                </div>
              )}

              {scheduleError && (
                <p className="text-[11px] font-medium text-red-600">{scheduleError}</p>
              )}
            </div>

            <div className="px-4 py-3 bg-zinc-50 border-t border-zinc-200 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowScheduleModal(false)}
                className="h-8 px-3 text-xs border-zinc-300 text-zinc-700 hover:bg-zinc-100"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (!scheduleDateInput || !scheduleTimeInput) {
                    setScheduleError('Please select both a date and time.');
                    return;
                  }
                  const chosen = new Date(`${scheduleDateInput}T${scheduleTimeInput}`);
                  if (isNaN(chosen.getTime()) || chosen.getTime() <= Date.now() + 30_000) {
                    setScheduleError('Please choose a time in the future.');
                    return;
                  }
                  setShowScheduleModal(false);
                  void handleScheduleSend('Custom schedule', chosen);
                }}
                className="h-8 px-4 text-xs bg-zinc-950 hover:bg-zinc-800 text-white font-semibold"
              >
                Schedule send
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
