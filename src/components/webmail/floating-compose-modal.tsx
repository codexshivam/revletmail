"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useRevletMail } from '@/context/revlet-mail-context';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { sanitizeUserError } from '@/lib/sanitize-error';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  X,
  Minimize2,
  MoreVertical,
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
import { getMailSubjectError, MAIL_SUBJECT_MAX_LENGTH } from '@/lib/mail-subject';
import { buildOutboundMessageBody } from '@/lib/outbound-message-body';
import { uploadMailAttachment } from '@/lib/upload-mail-attachment';
import { formatBytesCompact, optimizeAttachmentForUpload } from '@/lib/attachment-compressor';
import { JmapAttachment } from '@/types/schema';
import { cn } from '@/lib/utils';

const isValidRecipientEmail = (email: string) =>
  /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(email);

function parseRecipientInput(input: string) {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const part of input.split(/[,;\n\r\t]+/)) {
    const token = part.trim();
    if (!token) continue;
    const address = (token.match(/<([^<>]+)>$/)?.[1] || token).trim().toLowerCase();
    if (isValidRecipientEmail(address)) emails.push(address);
    else invalid.push(token);
  }
  return { emails, invalid };
}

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
    currentUser,
  } = useRevletMail();
  const { toast } = useToast();

  const [isMinimized, setIsMinimized] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [recipientInput, setRecipientInput] = useState('');
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const uploadGenerationRef = useRef(0);
  const uploadsInFlightRef = useRef(0);
  const uploadControllersRef = useRef(new Map<string, AbortController>());
  const reduceFilesRef = useRef(false);
  const [showFormattingBar, setShowFormattingBar] = useState(false);
  const [activeFormats, setActiveFormats] = useState<Record<string, boolean>>({});
  const [showLinkPopover, setShowLinkPopover] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const savedRangeRef = useRef<Range | null>(null);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [sendTime, setSendTime] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const editorRef = useRef<HTMLDivElement | null>(null);
  const subjectInputRef = useRef<HTMLInputElement>(null);
  const subjectId = React.useId();
  const [emptySubjectAction, setEmptySubjectAction] = useState<
    { type: 'send' } | { type: 'schedule'; label: string; date: Date } | null
  >(null);
  const inlineImageInputRef = useRef<HTMLInputElement | null>(null);
  const toInputRef = useRef<HTMLInputElement | null>(null);
  const ccInputRef = useRef<HTMLInputElement | null>(null);
  const bccInputRef = useRef<HTMLInputElement | null>(null);
  const [ccInput, setCcInput] = useState('');
  const [bccInput, setBccInput] = useState('');
  const [attachments, setAttachments] = useState<JmapAttachment[]>([]);
  const [pendingUploads, setPendingUploads] = useState<
    Array<{ id: string; name: string; size: number; status: 'uploading' | 'failed'; error?: string; rawFile: File; percent?: number; reduce?: boolean }>
  >([]);
  const [recipientErrors, setRecipientErrors] = useState<{ to?: string; cc?: string; bcc?: string }>({});
  const scheduledSubmissionIdRef = useRef<string | null>(null);
  const composeOpenRef = useRef(composeState.isOpen);
  composeOpenRef.current = composeState.isOpen;
  const [showDirectorySuggestions, setShowDirectorySuggestions] = useState<'to' | 'cc' | 'bcc' | null>(null);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [uploadAnnouncement, setUploadAnnouncement] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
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
    scheduledSubmissionIdRef.current = null;
    // Hydrate quotedText & attachments only when opening a compose session or switching
    // reply target — NEVER wipe live attachments when autosave updates composeState.draftId!
    if (justOpened || composeState.composeId) {
      setQuotedText(composeState.quotedText || '');
      setShowQuotedText(false);
      setAttachments(composeState.attachments ? [...composeState.attachments] : []);
    }
  // A compose ID changes only when opening a different composition.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeState.isOpen, composeState.composeId]);

  const snippetAccountKey = (currentUser?.userId || currentUser?.email || '').trim().toLowerCase();
  const snippetStorageKey = snippetAccountKey ? `revlet_user_snippets:${snippetAccountKey}` : null;

  useEffect(() => {
    try {
      // Remove legacy unscoped snippet cache so shared browsers never leak another user's snippets
      localStorage.removeItem('revlet_user_snippets');
    } catch {}

    if (!snippetStorageKey) {
      setUserSnippets([]);
      return;
    }

    const loadFromLocal = () => {
      try {
        const saved = localStorage.getItem(snippetStorageKey);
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
            localStorage.setItem(snippetStorageKey, JSON.stringify(data.snippets));
          } catch {}
        }
      } catch {}
    };

    void loadSnippets();
    window.addEventListener('revlet_snippets_updated', loadFromLocal);
    return () => window.removeEventListener('revlet_snippets_updated', loadFromLocal);
  }, [snippetStorageKey]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const undoTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isSavingDraftRef = useRef(false);
  const lastSavedSigRef = useRef<string>('');
  const isSubmittingRef = useRef(false);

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
    uploadGenerationRef.current++;
    for (const controller of uploadControllersRef.current.values()) controller.abort();
    uploadControllersRef.current.clear();
    uploadsInFlightRef.current = 0;
    setIsUploadingAttachment(false);
    setPendingUploads([]);
    setRecipientErrors({});
    if (!composeState.isOpen) {
      lastSavedSigRef.current = '';
      isSubmittingRef.current = false;
      setRecipientInput('');
      setCcInput('');
      setBccInput('');
      setShowDirectorySuggestions(null);
      setEmptySubjectAction(null);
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
          fromIdentityId: composeState.fromIdentityId,
          subject: composeState.subject.trim(),
          body: fullBody.trim(),
          bodyHtml: (composeState.bodyHtml || '').trim(),
          attachments: (composeState.attachments || []).map((a) => a.blobId || a.name),
        });
        setDraftStatus('saved');
      } else {
        lastSavedSigRef.current = '';
        setDraftStatus('idle');
      }
      setLastSavedAt(null);
      setUploadAnnouncement('');
      draftSaveAbortedRef.current = false;
    }
    // A save can replace the backing draft ID while the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeState.isOpen, composeState.composeId, composeState.replyToMessageId]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!composeState.isOpen || isMinimized || !editor) return;
    if (composeState.bodyHtml?.trim()) {
      editor.innerHTML = sanitizeEmailHtml(composeState.bodyHtml, { preserveReadingStyles: true, preserveInlineCid: true });
    } else {
      editor.innerText = composeState.bodyText;
    }
    // Hydrate when the editor opens or remounts, without replacing the user's selection on edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeState.isOpen, composeState.replyToMessageId, isMinimized]);

  const selectedIdentity = useMemo(() => {
    return (
      sortedJmapIdentities.find((id) => id.id === composeState.fromIdentityId) ||
      sortedJmapIdentities[0]
    );
  }, [sortedJmapIdentities, composeState.fromIdentityId]);

  const triggerSaveDraft = useCallback(
    async (isManual = false, closing = false): Promise<boolean | null> => {
      if (draftSaveAbortedRef.current) return true;
      // If an autosave is already running, wait for it to finish before checking whether newer edits exist.
      if (isSavingDraftRef.current && inFlightDraftPromiseRef.current) {
        await inFlightDraftPromiseRef.current.catch(() => null);
        if (draftSaveAbortedRef.current) return true;
      }

      const cur = latestDraftRef.current;
      const extraTo = parseRecipientInput(recipientInput).emails;
      const combinedTo = Array.from(new Set([...cur.to, ...extraTo]));
      const extraCc = parseRecipientInput(ccInput).emails;
      const combinedCc = Array.from(new Set([...cur.cc, ...extraCc]));
      const extraBcc = parseRecipientInput(bccInput).emails;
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

      if (!hasContent && !cur.draftId) {
        if (isManual) {
          toast({ title: 'Add a recipient, subject, or message to save a draft' });
        }
        return true;
      }

      const currentSig = JSON.stringify({
        to: combinedTo,
        cc: combinedCc,
        bcc: combinedBcc,
        fromIdentityId: cur.fromIdentityId,
        subject: cur.subject.trim(),
        body: fullBody.trim(),
        bodyHtml: (cur.bodyHtml || '').trim(),
        attachments: (cur.attachments || []).map((a) => a.blobId || a.name),
      });
      if (!isManual && lastSavedSigRef.current === currentSig) {
        setDraftStatus('saved');
        return true;
      }

      if (closing && !window.confirm('Save this draft and close compose?')) return null;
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
              updateComposeState({ draftId: res.draftId });
              setDraftStatus('saved');
              setLastSavedAt(new Date());
              if (isManual) {
                toast({ title: 'Draft saved' });
              }
            }
            return res.draftId;
          } else {
            if (!draftSaveAbortedRef.current) {
              setDraftStatus('error');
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

  // Auto-save debounce (1500ms) on compose edits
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

    if (!hasAnyContent && !latestDraftRef.current.draftId) {
      setDraftStatus('idle');
      return;
    }

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    setDraftStatus(status => status === 'saved' ? 'idle' : status);
    debounceTimerRef.current = setTimeout(() => {
      void triggerSaveDraft(false);
    }, 1500);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [
    composeState.isOpen,
    composeState.fromIdentityId,
    composeState.subject,
    composeState.bodyText,
    composeState.bodyHtml,
    composeState.to,
    composeState.cc,
    composeState.bcc,
    attachments,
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
    orgGroupAliases.forEach((g) => pushUnique(`${g.name} (${g.memberCount ?? g.member_emails.length} members)`, g.group_email, 'GROUP'));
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

  const addChipsToField = (field: 'to' | 'cc' | 'bcc', input: string) => {
    const { emails, invalid } = parseRecipientInput(input);
    if (emails.length > 0) {
      updateComposeState({ [field]: [...new Set([...composeState[field], ...emails])] });
    }
    const remaining = invalid.join(', ');
    if (field === 'to') setRecipientInput(remaining);
    if (field === 'cc') setCcInput(remaining);
    if (field === 'bcc') setBccInput(remaining);
    setRecipientErrors((errors) => ({
      ...errors,
      [field]: invalid.length ? `Check the address “${invalid[0]}”.` : undefined,
    }));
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
    if (uploadsInFlightRef.current > 0) {
      toast({ title: 'Wait for your files to finish uploading before closing.' });
      return;
    }
    const unfinishedInputs = [
      ...parseRecipientInput(recipientInput).invalid,
      ...parseRecipientInput(ccInput).invalid,
      ...parseRecipientInput(bccInput).invalid,
    ];
    if (unfinishedInputs.length > 0) {
      toast({
        title: 'Finish or clear invalid recipient text',
        description: `Unrecognized address: ${unfinishedInputs[0]}`,
        variant: 'destructive',
      });
      return;
    }
    const saved = await triggerSaveDraft(false, true);
    if (saved === null) return;
    if (!saved) {
      toast({
        title: 'Could not save draft',
        description: 'Your message is still open.',
        variant: 'destructive',
      });
      return;
    }
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    setRecipientInput('');
    setCcInput('');
    setBccInput('');
    setShowDirectorySuggestions(null);
    closeCompose();
  };

  const requestDiscard = () => {
    const draft = latestDraftRef.current;
    if (draft.draftId || draft.subject.trim() || draft.bodyText.trim() || draft.to.length || draft.cc.length
      || draft.bcc.length || draft.attachments.length || recipientInput.trim() || ccInput.trim() || bccInput.trim()) {
      setConfirmDiscard(true);
    } else {
      void handleDiscardDraft();
    }
  };

  const handleDiscardDraft = async () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    if (inFlightDraftPromiseRef.current) {
      await inFlightDraftPromiseRef.current.catch(() => null);
    }
    const targetDraftId = latestDraftRef.current.draftId || composeState.draftId;
    if (targetDraftId) {
      const res = await discardDraft(targetDraftId);
      if (!res?.ok) {
        toast({
          title: 'Could not discard draft',
          description: 'Your message is still open.',
          variant: 'destructive',
        });
        return;
      }
    }
    if (editorRef.current) {
      editorRef.current.innerHTML = '';
    }
    lastSavedSigRef.current = '';
    scheduledSubmissionIdRef.current = null;
    setRecipientInput('');
    setCcInput('');
    setBccInput('');
    setRecipientErrors({});
    setPendingUploads([]);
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
        bodyHtml: sanitizeEmailHtml(editorRef.current.innerHTML, { preserveReadingStyles: true, preserveInlineCid: true }),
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
      title: 'Saved text inserted',
    });
  };

  const beginUpload = () => {
    uploadsInFlightRef.current++;
    setIsUploadingAttachment(true);
    return uploadGenerationRef.current;
  };

  const finishUpload = (generation: number) => {
    if (generation !== uploadGenerationRef.current) return;
    uploadsInFlightRef.current--;
    setIsUploadingAttachment(uploadsInFlightRef.current > 0);
  };

  const uploadSingleAttachment = async (rawFile: File, existingUploadId?: string, reduce = false) => {
    const generation = beginUpload();
    const uploadId = existingUploadId || crypto.randomUUID();
    const controller = new AbortController();
    uploadControllersRef.current.set(uploadId, controller);
    setPendingUploads((prev) => [
      ...prev.filter((u) => u.id !== uploadId),
      { id: uploadId, name: rawFile.name, size: rawFile.size, status: 'uploading', rawFile, reduce },
    ]);
    try {
      let file = rawFile;
      if (reduce && /^(image\/(png|jpeg|webp))$/i.test(file.type)) {
        const optimized = await optimizeAttachmentForUpload(rawFile, { preserveImageFormat: true });
        if (optimized.wasCompressed && optimized.file.type === rawFile.type) file = optimized.file;
      }
      if (generation !== uploadGenerationRef.current || controller.signal.aborted) return false;
      const attachment = await uploadMailAttachment(file, controller.signal, (percent) => {
        setPendingUploads((prev) => prev.map((item) => item.id === uploadId ? { ...item, percent } : item));
      });
      if (generation !== uploadGenerationRef.current || controller.signal.aborted) return false;
      setPendingUploads((prev) => prev.filter((u) => u.id !== uploadId));
      const nextAttachments = [...latestDraftRef.current.attachments, attachment];
      latestDraftRef.current.attachments = nextAttachments;
      setAttachments(nextAttachments);
      setUploadAnnouncement(`Attachment uploaded. ${nextAttachments.length} attached.`);
      updateComposeState({ attachments: nextAttachments });
      if (file.size < rawFile.size) {
        toast({ title: file.name, description: `${formatBytesCompact(rawFile.size)} reduced to ${formatBytesCompact(file.size)}` });
      }
      return true;
    } catch (error) {
      if (generation !== uploadGenerationRef.current || controller.signal.aborted) return false;
      const message = sanitizeUserError(error, 'Could not attach file. Try again.');
      setPendingUploads((prev) => prev.map((u) => u.id === uploadId ? { ...u, status: 'failed', error: message } : u));
      return false;
    } finally {
      uploadControllersRef.current.delete(uploadId);
      finishUpload(generation);
    }
  };

  const handleFileUpload = async (files: FileList | null, reduce = false) => {
    if (!files || files.length === 0) return;
    const generation = uploadGenerationRef.current;
    let successCount = 0;
    for (const file of Array.from(files)) {
      const ok = await uploadSingleAttachment(file, undefined, reduce);
      if (generation !== uploadGenerationRef.current) return;
      if (ok) successCount++;
    }
    if (successCount > 0) {
      toast({
        title: successCount === 1 ? 'File attached' : `${successCount} files attached`,
      });
    }
  };

  const applyFormatCommand = (command: string, value?: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(command, false, value);
    const html = sanitizeEmailHtml(el.innerHTML, { preserveReadingStyles: true, preserveInlineCid: true });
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
        bodyHtml: sanitizeEmailHtml(el.innerHTML, { preserveReadingStyles: true, preserveInlineCid: true }),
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
    const generation = beginUpload();
    const uploadId = crypto.randomUUID();
    const controller = new AbortController();
    uploadControllersRef.current.set(uploadId, controller);
    setPendingUploads((current) => [...current, {
      id: uploadId, name: rawFile.name, size: rawFile.size, rawFile, status: 'uploading',
    }]);
    try {
      const attachment = await uploadMailAttachment(rawFile, controller.signal, (percent) => {
        setPendingUploads((prev) => prev.map((item) => item.id === uploadId ? { ...item, percent } : item));
      });
      if (generation !== uploadGenerationRef.current || controller.signal.aborted) return;
      const att: JmapAttachment = { ...attachment, cid: `${crypto.randomUUID()}@revlet.me`, disposition: 'inline' };
        const nextAttachments = [...latestDraftRef.current.attachments, att];
        latestDraftRef.current.attachments = nextAttachments;
        setAttachments(nextAttachments);
        setUploadAnnouncement(`Attachment uploaded. ${nextAttachments.length} attached.`);
        updateComposeState({ attachments: nextAttachments });
        const previewUrl = `/api/mail/attachments?blobId=${encodeURIComponent(att.blobId)}&name=${encodeURIComponent(att.name)}&inline=1&uploadToken=${encodeURIComponent(att.verificationToken || '')}`;
        const el = editorRef.current;
        if (el) {
          el.focus();
          document.execCommand(
            'insertHTML',
            false,
            `<img src="${previewUrl}" data-cid="${att.cid}" alt="${att.name.replace(/"/g, '&quot;')}" style="max-width:100%;height:auto;border-radius:6px;margin:6px 0;" />`
          );
          updateComposeState({
            bodyHtml: sanitizeEmailHtml(el.innerHTML, { preserveReadingStyles: true, preserveInlineCid: true }),
            bodyText: el.innerText || '',
          });
        }
    } catch {
      if (generation === uploadGenerationRef.current && !controller.signal.aborted) {
        toast({ title: 'Could not insert image', variant: 'destructive' });
      }
    } finally {
      uploadControllersRef.current.delete(uploadId);
      setPendingUploads((prev) => prev.filter((item) => item.id !== uploadId));
      finishUpload(generation);
    }
  };

  const ensureAttachmentsReady = (): boolean => {
    const hasUploading = uploadsInFlightRef.current > 0 || pendingUploads.some((u) => u.status === 'uploading');
    if (hasUploading) {
      toast({
        title: 'Uploads in progress',
        description: 'Wait for your files to finish.',
        variant: 'destructive',
      });
      return false;
    }
    const failedCount = pendingUploads.filter((u) => u.status === 'failed').length;
    if (failedCount > 0) {
      toast({
        title: 'Some files could not be attached',
        description: 'Retry or remove those files.',
        variant: 'destructive',
      });
      return false;
    }
    return true;
  };

  const validateComposeRecipients = (): {
    valid: boolean;
    finalTo: string[];
    finalCc: string[];
    finalBcc: string[];
  } => {
    const to = parseRecipientInput(recipientInput);
    const cc = parseRecipientInput(ccInput);
    const bcc = parseRecipientInput(bccInput);
    const invalidTo = [...composeState.to.filter((email) => !isValidRecipientEmail(email)), ...to.invalid];
    const invalidCc = [...composeState.cc.filter((email) => !isValidRecipientEmail(email)), ...cc.invalid];
    const invalidBcc = [...composeState.bcc.filter((email) => !isValidRecipientEmail(email)), ...bcc.invalid];

    const nextErrors: { to?: string; cc?: string; bcc?: string } = {};
    if (invalidTo.length > 0) nextErrors.to = `Invalid address: "${invalidTo[0]}"`;
    if (invalidCc.length > 0) nextErrors.cc = `Invalid address: "${invalidCc[0]}"`;
    if (invalidBcc.length > 0) nextErrors.bcc = `Invalid address: "${invalidBcc[0]}"`;

    if (nextErrors.to || nextErrors.cc || nextErrors.bcc) {
      setRecipientErrors(nextErrors);
      if (nextErrors.to) {
        toast({ title: 'Invalid recipient address', description: nextErrors.to, variant: 'destructive' });
        toInputRef.current?.focus();
      } else if (nextErrors.cc) {
        toast({ title: 'Invalid Cc address', description: nextErrors.cc, variant: 'destructive' });
        setShowCc(true);
        ccInputRef.current?.focus();
      } else if (nextErrors.bcc) {
        toast({ title: 'Invalid Bcc address', description: nextErrors.bcc, variant: 'destructive' });
        setShowBcc(true);
        bccInputRef.current?.focus();
      }
      return { valid: false, finalTo: [], finalCc: [], finalBcc: [] };
    }

    const finalTo = [...new Set([...composeState.to, ...to.emails])];
    const finalCc = [...new Set([...composeState.cc, ...cc.emails])];
    const finalBcc = [...new Set([...composeState.bcc, ...bcc.emails])];

    if (finalTo.length + finalCc.length + finalBcc.length === 0) {
      setRecipientErrors({ to: 'Add at least one recipient in To, Cc, or Bcc.' });
      toast({
        title: 'Recipient required',
        description: 'Enter an email address.',
        variant: 'destructive',
      });
      toInputRef.current?.focus();
      return { valid: false, finalTo: [], finalCc: [], finalBcc: [] };
    }

    setRecipientErrors({});
    return { valid: true, finalTo, finalCc, finalBcc };
  };

  const validateSubjectForDelivery = (action: NonNullable<typeof emptySubjectAction>, confirmed: boolean) => {
    if (getMailSubjectError(composeState.subject)) {
      subjectInputRef.current?.focus();
      return false;
    }
    if (!confirmed && !composeState.subject.trim()) {
      setEmptySubjectAction(action);
      return false;
    }
    return true;
  };

  const handleScheduleSend = async (presetLabel: string, scheduleDate: Date, confirmed = false) => {
    if (isSubmittingRef.current) return;
    if (!ensureAttachmentsReady()) return;

    const { valid, finalTo, finalCc, finalBcc } = validateComposeRecipients();
    if (!valid || !validateSubjectForDelivery({ type: 'schedule', label: presetLabel, date: scheduleDate }, confirmed)) return;

    if (!scheduledSubmissionIdRef.current) {
      scheduledSubmissionIdRef.current = crypto.randomUUID();
    }
    const timeZone =
      typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : 'UTC';
    const { bodyHtml: currentHtml, bodyText: currentText } = buildOutboundMessageBody({
      bodyText: (editorRef.current?.innerText ?? composeState.bodyText ?? '').replace(/\u00A0/g, ' '),
      bodyHtml: editorRef.current?.innerHTML ?? composeState.bodyHtml ?? '',
      quotedText, signatureHtml: selectedIdentity.htmlSignature,
    });

    isSubmittingRef.current = true;
    setIsSending(true);
    try {
      if (!await triggerSaveDraft() || !latestDraftRef.current.draftId) {
        toast({ title: 'Could not save draft', variant: 'destructive' });
        return;
      }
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
          bodyText: currentText,
          bodyHtml: currentHtml,
          inReplyTo: composeState.replyInReplyTo || [],
          references: composeState.replyReferences || [],
          attachments: attachments.map((a) => ({
            blobId: a.blobId,
            name: a.name,
            type: a.type,
            size: a.size,
            ...(a.cid ? { cid: a.cid } : {}),
            disposition: a.disposition || 'attachment',
            ...(a.sourceMessageId ? { sourceMessageId: a.sourceMessageId } : {}),
            ...(a.verificationToken ? { verificationToken: a.verificationToken } : {}),
          })),
          sendAt: scheduleDate.toISOString(),
          timeZone,
          submissionId: scheduledSubmissionIdRef.current,
          draftId: latestDraftRef.current.draftId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        toast({
          title: 'Could not schedule send',
          description: res.status === 400 ? 'Check the recipients and send time.' : 'Try again.',
          variant: 'destructive',
        });
        return;
      }

      toast({
        title: 'Send scheduled',
        mailMotion: 'schedule',
        description: scheduleDate.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
      });
      window.dispatchEvent(new Event('revlet-scheduled-changed'));

      scheduledSubmissionIdRef.current = null;
      setRecipientInput('');
      setCcInput('');
      setBccInput('');
      setRecipientErrors({});
      setPendingUploads([]);
      setAttachments([]);
      closeCompose();
    } catch {
      toast({
        title: 'Could not schedule send',
        description: 'Try again.',
        variant: 'destructive',
      });
    } finally {
      isSubmittingRef.current = false;
      setIsSending(false);
    }
  };

  const handleSend = async (confirmed = false) => {
    if (isSubmittingRef.current) return;
    if (!ensureAttachmentsReady()) return;

    const { valid, finalTo, finalCc, finalBcc } = validateComposeRecipients();
    if (!valid || !validateSubjectForDelivery({ type: 'send' }, confirmed)) return;

    const stableSubmissionId = composeState.retrySubmissionId || crypto.randomUUID();

    isSubmittingRef.current = true;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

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
      editorRef.current?.innerHTML ?? composeState.bodyHtml ?? '',
      { preserveReadingStyles: true, preserveInlineCid: true },
    );
    const stashedBody = (
      editorRef.current?.innerText ?? composeState.bodyText ?? ''
    ).replace(/\u00A0/g, ' ');
    const stashedQuotedText = quotedText.trim();
    let stashedDraftId = composeState.draftId || latestDraftRef.current.draftId;
    const stashedInReplyTo = composeState.replyInReplyTo || [];
    const stashedReferences = composeState.replyReferences || [];
    const stashedThreadId = composeState.replyThreadId || null;
    const stashedAttachments = [...attachments];
    const stashedAutoMatchedAlias = composeState.autoMatchedAlias || null;

    const restoreStashedCompose = (retrySubmissionId?: string) => {
      if (composeOpenRef.current) return false;
      composeOpenRef.current = true;
      draftSaveAbortedRef.current = false;
      updateComposeState({
        isOpen: true,
        composeId: composeState.composeId,
        retrySubmissionId,
        draftId: stashedDraftId,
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
      return true;
    };

    // Close compose immediately to provide seamless Gmail-style instant UX
    composeOpenRef.current = false;
    closeCompose();
    setRecipientInput('');
    setCcInput('');
    setBccInput('');
    setAttachments([]);
    isSubmittingRef.current = false;

    let dispatchInProgress = false;
    const dispatchMessage = async () => {
      if (dispatchInProgress) return;
      dispatchInProgress = true;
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
          submissionId: stableSubmissionId,
        });

        if (!result.ok) {
          stashedDraftId = finalDraftId ?? null;
          const restored = restoreStashedCompose(stableSubmissionId);
          toast({
            title: 'Message could not be sent',
            description: restored ? 'Your message is open. Send again to check or retry delivery.' : 'Your current draft is still open.',
            action: restored ? undefined : <Button onClick={() => void dispatchMessage()}>Retry earlier send</Button>,
            variant: 'destructive',
          });
        } else {
          // If JMAP created a new draft ID mid-flight while an older draft ID was also known, ensure both are gone
          if (stashedDraftId && resolvedInFlightDraftId && stashedDraftId !== resolvedInFlightDraftId) {
            void discardDraft(stashedDraftId).catch(() => {});
          }
          if (result.deliveryState === 'partial') {
            const failedList = (result.failedRecipients || []).map((f) => f.email).join(', ');
            toast({
              title: 'Some recipients did not get this message',
              description: failedList || 'See Sent for details.',
              variant: 'destructive',
            });
          } else if (result.deliveryState === 'queued') {
            toast({
              title: 'Sent for delivery',
              mailMotion: 'send',
            });
          } else {
            toast({
              title: 'Message sent',
              mailMotion: 'send',
            });
          }
        }
      } catch {
        const restored = restoreStashedCompose(stableSubmissionId);
        toast({ title: 'Could not confirm send', description: 'Check Sent before trying again.', variant: 'destructive',
          action: restored ? undefined : <Button onClick={() => void dispatchMessage()}>Retry earlier send</Button> });
      } finally {
        dispatchInProgress = false;
        setIsSending(false);
      }
    };

    // User-configured cancellable Undo Send queue window (default 5s)
    const undoSeconds = userSettings?.undoSendSeconds ?? 5;
    const undoDelayMs = undoSeconds * 1000;

    if (undoDelayMs === 0) {
      void dispatchMessage();
      return;
    }

    let undoAvailable = true;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!undoAvailable) return;
      e.preventDefault();
      e.returnValue = '';
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', handleBeforeUnload);
    }
    const timer = setTimeout(() => {
      if (!undoAvailable) return;
      undoAvailable = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('beforeunload', handleBeforeUnload);
      }
      undoTimeoutRef.current = null;
      pendingSend.dismiss();
      void dispatchMessage();
    }, undoDelayMs);

    undoTimeoutRef.current = timer;

    const pendingSend = toast({
      title: 'Send pending',
      description: `Sending in ${undoSeconds} s`,
      duration: undoDelayMs + 1000,
      action: (
        <Button
          size="sm"
          variant="ghost"
          className="h-9 px-2.5 text-xs text-zinc-200 font-semibold hover:bg-zinc-800 hover:text-white"
          onClick={() => {
            if (!undoAvailable) return;
            undoAvailable = false;
            if (typeof window !== 'undefined') {
              window.removeEventListener('beforeunload', handleBeforeUnload);
            }
            clearTimeout(timer);
            undoTimeoutRef.current = null;
            restoreStashedCompose();
            toast({ title: 'Send cancelled' });
          }}
        >
          Undo
        </Button>
      ),
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!e.defaultPrevented && !e.nativeEvent.isComposing && !emptySubjectAction
      && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSend();
    }
  };

  const subjectError = getMailSubjectError(composeState.subject);
  const showSubjectCount = composeState.subject.length >= MAIL_SUBJECT_MAX_LENGTH - 50;
  const uploadsInProgress = isUploadingAttachment || pendingUploads.some((upload) => upload.status === 'uploading');
  const deliveryDisabled = isSending || uploadsInProgress;

  return (
    <>
      {isExpanded && !isMinimized && (
        <div
          aria-hidden="true"
          onClick={() => setIsExpanded(false)}
          className="fixed inset-0 z-40 hidden bg-zinc-950/35 backdrop-blur-[1px] sm:block"
        />
      )}
      <div
        onKeyDown={handleKeyDown}
        aria-label={composeState.replyInReplyTo?.length ? 'Reply' : 'New message'}
        role="region"
        style={mobileViewportHeight ? { height: `${mobileViewportHeight}px` } : undefined}
        className={cn(
          'fixed z-50 flex flex-col overflow-hidden bg-white',
          // Mobile screen: full screen with safe-area padding
          'inset-0 w-full h-[100dvh] rounded-none border-0 shadow-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:pt-0 sm:pb-0',
          // Desktop / tablet: Gmail-style bottom-docked floating or centered full-height expanded
          isMinimized
            ? 'sm:inset-auto sm:bottom-0 sm:right-6 sm:w-80 sm:h-11 sm:rounded-t-xl sm:rounded-b-none sm:border sm:border-b-0 sm:border-zinc-200 sm:shadow-xl'
            : isExpanded
            ? 'sm:inset-0 sm:m-auto sm:w-[min(92vw,68rem)] sm:h-[90dvh] sm:rounded-xl sm:border sm:border-zinc-200 sm:shadow-2xl'
            : 'sm:inset-auto sm:bottom-0 sm:right-6 sm:w-[min(36rem,calc(100vw-2rem))] sm:h-[min(37rem,calc(100dvh-2rem))] sm:rounded-t-xl sm:rounded-b-none sm:border sm:border-b-0 sm:border-zinc-200 sm:shadow-2xl'
        )}
      >
      {/* Top Modal Header */}
      <div
        onClick={() => isMinimized && setIsMinimized(false)}
        className="flex min-h-12 shrink-0 select-none items-center justify-between gap-2 border-b border-zinc-200/80 bg-white px-4 text-zinc-950 sm:min-h-11 sm:px-5"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleCloseModal();
            }}
            className="-ml-2 grid size-11 shrink-0 place-items-center rounded-lg text-zinc-700 hover:bg-zinc-100 sm:hidden"
            title="Close"
            aria-label="Close composer"
          >
            <X className="w-5 h-5" />
          </button>
          <span className="min-w-0 truncate text-base font-semibold tracking-tight text-zinc-950 sm:text-sm">
            {isMinimized && composeState.subject.trim()
              ? composeState.subject
              : composeState.replyInReplyTo?.length ? 'Reply' : 'New Email'}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsMinimized(!isMinimized);
            }}
            className="p-1.5 text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-md transition-colors hidden sm:block"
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
            className="p-1.5 text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-md transition-colors hidden sm:block"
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
            className="p-1.5 text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-md transition-colors hidden sm:block"
            title="Close"
            aria-label="Close composer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!isMinimized && (
        <>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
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
                    'px-4 py-2 sm:px-5 border-b border-zinc-200/80 relative',
                    cfg.rowBg
                  )}
                >
                  <div className="flex items-start gap-2">
                    <span className="text-xs font-medium text-zinc-500 w-10 shrink-0 pt-1.5 flex items-center gap-1">
                      {cfg.label}:
                      {list.length > 2 && (
                        <span className="text-[11px] font-mono text-zinc-500 bg-zinc-200/80 px-1 rounded font-semibold">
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
                            title={email}
                            className={cn(
                              'inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full text-xs font-medium border shrink-0 cursor-grab active:cursor-grabbing select-none',
                              valid
                                ? 'bg-white text-zinc-900 border-zinc-200 hover:bg-zinc-50'
                                : 'bg-red-50 text-red-800 border-red-300'
                            )}
                          >
                            <span className={cn(
                              'grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold uppercase',
                              valid ? 'bg-zinc-900 text-white' : 'bg-red-600 text-white'
                            )}>
                              {(chipLabel.charAt(0) || '?')}
                            </span>
                            <button type="button" aria-label={`Edit ${email}`} className="max-w-[200px] truncate text-xs font-medium hover:underline"
                              onClick={() => {
                                removeChipFromField(cfg.field, email);
                                cfg.setValue(email);
                                cfg.inputRef.current?.focus();
                              }}>
                              {chipLabel}
                            </button>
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
                        aria-label={cfg.label}
                        aria-invalid={recipientErrors[cfg.field] ? true : undefined}
                        aria-describedby={recipientErrors[cfg.field] ? `${subjectId}-${cfg.field}-error` : undefined}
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
                          cfg.setValue(e.target.value);
                          setRecipientErrors((errors) => ({ ...errors, [cfg.field]: undefined }));
                          setShowDirectorySuggestions(cfg.field);
                        }}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey) return;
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
                            className="min-h-11 min-w-9 rounded-lg px-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 transition-colors sm:min-h-8"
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
                            className="min-h-11 min-w-9 rounded-lg px-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 transition-colors sm:min-h-8"
                          >
                            Bcc
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {recipientErrors[cfg.field] && (
                    <p id={`${subjectId}-${cfg.field}-error`} className="mt-1 break-words pl-[3.75rem] text-xs text-red-700">
                      {recipientErrors[cfg.field]}
                    </p>
                  )}

                  {/* Anchored Directory & Recent Contacts Autocomplete Dropdown */}
                  {isDropdownOpen && (
                    <div className="absolute left-14 right-4 top-full mt-1 bg-white border border-zinc-200 rounded-lg shadow-lg z-40 py-1 max-h-52 overflow-y-auto">
                      <div className="px-3 py-1 text-[11px] font-medium text-zinc-400 ">
                        Contacts &amp; Directory
                      </div>
                      {directorySuggestions.map((item, idx) => {
                        const isHighlighted = idx === activeSuggestionIdx;
                        return (
                          <button
                            key={`${item.kind}-${item.email}`}
                            type="button"
                            onMouseEnter={() => setActiveSuggestionIdx(idx)}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => addChipsToField(cfg.field, item.email)}
                            className={cn(
                              'flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors sm:min-h-9',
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
                                'min-w-0 max-w-[52%] truncate text-xs',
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

          {/* Subject Row — sleek inline Gmail-style input */}
          <div className={cn(
            'shrink-0 border-b px-4 py-1.5 sm:px-5',
            subjectError ? 'border-red-400 bg-red-50/30' : 'border-zinc-200'
          )}>
            <div className="flex min-h-9 items-center gap-2">
              <label htmlFor={subjectId} className="sr-only">
                Subject
              </label>
              <input
                ref={subjectInputRef}
                id={subjectId}
                name="subject"
                type="text"
                dir="auto"
                enterKeyHint="next"
                value={composeState.subject}
                maxLength={MAIL_SUBJECT_MAX_LENGTH}
                aria-invalid={subjectError ? true : undefined}
                aria-describedby={subjectError ? `${subjectId}-error` : showSubjectCount ? `${subjectId}-count` : undefined}
                onChange={(event) => {
                  setDraftStatus((status) => status === 'saved' ? 'idle' : status);
                  updateComposeState({ subject: event.target.value });
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    editorRef.current?.focus();
                  }
                }}
                placeholder="Subject"
                className="min-w-0 flex-1 bg-transparent py-1 text-base sm:text-sm font-medium text-zinc-950 outline-none placeholder:font-normal placeholder:text-zinc-500"
              />
              <div className="flex shrink-0 items-center gap-2">
                {draftStatus !== 'idle' && (
                  <div className="flex items-center gap-1 text-[11px] font-medium text-zinc-500" role="status">
                    {draftStatus === 'saving' && 'Saving…'}
                {draftStatus === 'saved' && (
                  <>
                    <Check className="size-3 text-zinc-600" aria-hidden="true" />
                    <span>Saved{lastSavedAt ? ` at ${lastSavedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
                  </>
                )}
                    {draftStatus === 'error' && <span className="text-red-600">Not saved</span>}
                  </div>
                )}
                {showSubjectCount && (
                  <span id={`${subjectId}-count`} className="text-[11px] tabular-nums text-zinc-500">
                    {composeState.subject.length}/{MAIL_SUBJECT_MAX_LENGTH}
                  </span>
                )}
                {composeState.subject && (
                  <button
                    type="button"
                    aria-label="Clear subject"
                    title="Clear subject"
                    onClick={() => {
                      setDraftStatus('idle');
                      updateComposeState({ subject: '' });
                      subjectInputRef.current?.focus();
                    }}
                    className="grid size-7 shrink-0 place-items-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            {subjectError && (
              <p id={`${subjectId}-error`} className="mt-1 text-xs text-red-700">
                {subjectError}
              </p>
            )}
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
              'relative flex flex-1 flex-col space-y-2 bg-white px-4 py-3.5 sm:px-5 transition-colors',
              isDragging ? 'bg-zinc-100/80 border-2 border-dashed border-zinc-400' : ''
            )}
          >
            {isDragging && (
              <div className="absolute inset-0 bg-zinc-100/85 flex flex-col items-center justify-center pointer-events-none z-10 text-zinc-900">
                <UploadCloud className="mb-2 size-7" />
                <span className="font-semibold text-xs">Drop files to attach them</span>
              </div>
            )}

            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label="Message body"
              data-placeholder="Write your message"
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
                  bodyHtml: sanitizeEmailHtml(el.innerHTML, { preserveReadingStyles: true, preserveInlineCid: true }),
                  bodyText: el.innerText || '',
                });
                syncActiveFormats();
              }}
              onPaste={(e) => {
                const htmlPaste = e.clipboardData?.getData('text/html');
                if (htmlPaste) {
                  e.preventDefault();
                  const cleanHtml = sanitizeEmailHtml(htmlPaste, { preserveReadingStyles: true, preserveInlineCid: true });
                  document.execCommand('insertHTML', false, cleanHtml);
                  const el = e.currentTarget;
                  updateComposeState({
                    bodyHtml: sanitizeEmailHtml(el.innerHTML, { preserveReadingStyles: true, preserveInlineCid: true }),
                    bodyText: el.innerText || '',
                  });
                } else {
                  const images = Array.from(e.clipboardData.files).filter((file) => file.type.startsWith('image/'));
                  if (images.length === 0) return;
                  e.preventDefault();
                  const files = new DataTransfer();
                  for (const image of images) files.items.add(image);
                  if (images.length === 1) void handleInsertInlineImage(files.files);
                  else void handleFileUpload(files.files);
                }
              }}
              className={cn(
                'flex-1 bg-white outline-none text-base sm:text-sm text-zinc-900 leading-relaxed [overflow-wrap:anywhere] empty:before:content-[attr(data-placeholder)] empty:before:text-zinc-400 [&_blockquote]:border-l-2 [&_blockquote]:border-zinc-300 [&_blockquote]:pl-3 [&_blockquote]:text-zinc-600 [&_a]:text-blue-600 [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5',
                isExpanded ? 'min-h-[380px]' : 'min-h-[220px]'
              )}
            />
            {isUploadingAttachment && (
              <div className="flex items-center gap-1.5 text-xs text-zinc-900 pt-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Uploading attachment…</span>
              </div>
            )}

            {/* Gmail-style trimmed content toggle (•••) */}
            {quotedText && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuotedText(!showQuotedText)}
                  className="min-h-11 rounded-lg bg-zinc-100 px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-200 sm:min-h-8"
                  aria-expanded={showQuotedText}
                >
                  {showQuotedText ? 'Hide earlier message' : 'Show earlier message'}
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
              onChange={(event) => {
                void handleFileUpload(event.target.files, reduceFilesRef.current);
                event.target.value = '';
              }}
            />

            <span className="sr-only" role="status">{uploadAnnouncement}</span>
            {(attachments.length > 0 || pendingUploads.length > 0) && (
              <div className="space-y-1.5 pt-2 border-t border-zinc-100">
                <span className="text-[11px] font-medium text-zinc-400 ">
                  Attachments ({attachments.length}{pendingUploads.length > 0 ? ` + ${pendingUploads.length} pending` : ''})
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
                      <span className="text-[11px] text-zinc-400 font-mono">
                        {(att.size / 1024).toFixed(0)} KB
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const nextAttachments = attachments.filter((x) => x.blobId !== att.blobId);
                          latestDraftRef.current.attachments = nextAttachments;
                          setAttachments(nextAttachments);
                          const editor = editorRef.current;
                          if (att.cid && editor) {
                            for (const image of editor.querySelectorAll('img[data-cid]')) {
                              if (image.getAttribute('data-cid') === att.cid) image.remove();
                            }
                          }
                          updateComposeState({
                            attachments: nextAttachments,
                            ...(editor ? {
                              bodyHtml: sanitizeEmailHtml(editor.innerHTML, { preserveReadingStyles: true, preserveInlineCid: true }),
                              bodyText: editor.innerText || '',
                            } : {}),
                          });
                        }}
                        className="text-zinc-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {pendingUploads.map((u) => (
                    <div
                      key={u.id}
                      className={cn(
                        'inline-flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs',
                        u.status === 'failed'
                          ? 'bg-red-50 border-red-200 text-red-700'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      )}
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span className="font-medium truncate max-w-[160px]">{u.name}</span>
                      {u.status === 'uploading' ? (
                        <>
                          <div className="w-16 h-1.5 shrink-0 rounded-full bg-zinc-200 overflow-hidden">
                            <div
                              className="h-full bg-zinc-900 transition-all duration-300"
                              style={{ width: `${Math.min(100, Math.max(0, u.percent ?? 0))}%` }}
                              role="progressbar"
                              aria-valuenow={u.percent}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`Uploading ${u.name}`}
                            />
                          </div>
                          <span className="text-[11px] font-mono">
                            {u.percent === undefined ? 'Preparing…' : `${u.percent}%`}
                          </span>
                        </>
                      ) : (
                        <span className="text-[11px] font-mono">{'Failed'}</span>
                      )}
                      {u.status === 'uploading' && (
                        <button type="button" className="underline" onClick={() => {
                          uploadControllersRef.current.get(u.id)?.abort();
                          setPendingUploads((prev) => prev.filter((item) => item.id !== u.id));
                        }}>Cancel</button>
                      )}
                      {u.error && <span className="max-w-44">{u.error}</span>}
                      {u.status === 'failed' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void uploadSingleAttachment(u.rawFile, u.id, u.reduce)}
                            className="text-[11px] font-semibold underline hover:text-red-900"
                          >
                            Retry
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingUploads((prev) => prev.filter((x) => x.id !== u.id))}
                            className="text-red-500 hover:text-red-800"
                            title="Remove failed file"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          </div>

                <input
                  type="file"
                  ref={inlineImageInputRef}
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleInsertInlineImage(e.currentTarget.files);
                    e.currentTarget.value = '';
                  }}
                />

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
                    className="min-w-0 flex-1 bg-white border border-zinc-200 rounded px-2 py-1 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900"
                  />
                  <Button type="button" size="sm" onClick={applyInlineLink} className="h-7 px-2.5 text-xs bg-zinc-950 text-white hover:bg-zinc-800">
                    Apply
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setShowLinkPopover(false)} className="h-7 px-2 text-xs text-zinc-600">
                    Cancel
                  </Button>
                </div>
              )}
              <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto overscroll-x-contain">
                <Button type="button" variant="ghost" size="sm" className={cn('size-11 shrink-0 p-0 sm:size-8', activeFormats.bold ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Bold (Cmd/Ctrl+B)" aria-label="Bold (Cmd/Ctrl+B)" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('bold')}>
                  <Bold className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className={cn('size-11 shrink-0 p-0 sm:size-8', activeFormats.italic ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Italic (Cmd/Ctrl+I)" aria-label="Italic (Cmd/Ctrl+I)" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('italic')}>
                  <Italic className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className={cn('size-11 shrink-0 p-0 sm:size-8', activeFormats.underline ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Underline (Cmd/Ctrl+U)" aria-label="Underline (Cmd/Ctrl+U)" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('underline')}>
                  <Underline className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className={cn('size-11 shrink-0 p-0 sm:size-8', activeFormats.strikeThrough ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Strikethrough" aria-label="Strikethrough" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('strikeThrough')}>
                  <Strikethrough className="w-3.5 h-3.5" />
                </Button>
                <div className="w-px h-4 bg-zinc-200 mx-1" />
                <Button type="button" variant="ghost" size="sm" className={cn('size-11 shrink-0 p-0 sm:size-8', activeFormats.insertUnorderedList ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Bulleted list" aria-label="Bulleted list" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('insertUnorderedList')}>
                  <List className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className={cn('size-11 shrink-0 p-0 sm:size-8', activeFormats.insertOrderedList ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-600 hover:text-zinc-900')} title="Numbered list" aria-label="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('insertOrderedList')}>
                  <ListOrdered className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className="size-11 shrink-0 p-0 sm:size-8 text-zinc-600 hover:text-zinc-900" title="Quote" aria-label="Quote" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('formatBlock', 'blockquote')}>
                  <Quote className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className="size-11 shrink-0 p-0 sm:size-8 text-zinc-600 hover:text-zinc-900" title="Insert link (Cmd/Ctrl+K)" aria-label="Insert link (Cmd/Ctrl+K)" onMouseDown={(e) => e.preventDefault()} onClick={openInlineLinkPopover}>
                  <Link2 className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className="size-11 shrink-0 p-0 sm:size-8 text-zinc-600 hover:text-zinc-900" title="Insert inline image" aria-label="Insert inline image" onMouseDown={(e) => e.preventDefault()} onClick={() => inlineImageInputRef.current?.click()}>
                  <ImagePlus className="w-3.5 h-3.5" />
                </Button>
                <Button type="button" variant="ghost" size="sm" className="size-11 shrink-0 p-0 sm:size-8 text-zinc-600 hover:text-zinc-900" title="Clear formatting" aria-label="Clear formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormatCommand('removeFormat')}>
                  <RemoveFormatting className="w-3.5 h-3.5" />
                </Button>

              </div>
            </div>
          )}

          {/* Quick Action Toolbar Row */}
          <div className="flex shrink-0 items-center gap-0.5 border-t border-zinc-100 bg-white px-4 py-1.5 sm:px-5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowFormattingBar((v) => !v)}
              className={cn(
                'size-8 shrink-0 rounded-md p-0 transition-colors',
                showFormattingBar
                  ? 'bg-zinc-200/80 text-zinc-950'
                  : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
              )}
              aria-label="Formatting options"
              aria-pressed={showFormattingBar}
              title="Formatting options"
            >
              <Type className="w-4 h-4" />
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Attach files"
                  title="Attach files"
                  className="size-8 shrink-0 rounded-md p-0 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
                >
                  <Paperclip aria-hidden="true" className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={() => {
                  reduceFilesRef.current = false;
                  fileInputRef.current?.click();
                }}>Attach original files</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => {
                  reduceFilesRef.current = true;
                  fileInputRef.current?.click();
                }}>Attach smaller images</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowFormattingBar(true);
                openInlineLinkPopover();
              }}
              className="size-8 shrink-0 rounded-md p-0 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
              title="Insert link (Cmd/Ctrl+K)"
              aria-label="Insert link"
            >
              <Link2 className="w-4 h-4" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => inlineImageInputRef.current?.click()}
              className="size-8 shrink-0 rounded-md p-0 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
              title="Insert inline image"
              aria-label="Insert inline image"
            >
              <ImagePlus className="w-4 h-4" />
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="size-8 shrink-0 rounded-md p-0 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
                  aria-label="Insert template"
                  title="Templates"
                >
                  <FileText className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64 text-xs">
                <div className="px-2 py-1 text-[11px] font-semibold text-zinc-400 flex items-center justify-between">
                  <span>Templates</span>
                </div>
                {userSnippets.length === 0 ? (
                  <div className="px-3 py-2 text-zinc-400 text-xs italic">
                    No templates yet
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
                  <span>Manage templates</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => applyFormatCommand('removeFormat')}
              className="size-8 shrink-0 rounded-md p-0 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
              title="Clear formatting"
              aria-label="Clear formatting"
            >
              <RemoveFormatting className="w-4 h-4" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => triggerSaveDraft(true)}
              disabled={draftStatus === 'saving'}
              className="ml-auto h-7 gap-1 px-2 text-xs text-zinc-500 hover:text-zinc-950"
              aria-label="Save draft"
              title="Save draft"
            >
              <Save className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Save</span>
            </Button>
          </div>

          {/* Bottom Action Footer: From pill on left, Discard + Split Send pill on right */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-zinc-200/80 bg-white px-4 py-2.5 sm:px-5">
            {/* From: Pill Selector */}
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-xs font-medium text-zinc-500 shrink-0">From:</span>
              <Select
                value={selectedIdentity.id}
                onValueChange={(val) =>
                  updateComposeState({ fromIdentityId: val, autoMatchedAlias: null })
                }
              >
                <SelectTrigger
                  aria-label="Send from"
                  className="h-9 max-w-[220px] sm:max-w-[260px] rounded-full border border-zinc-200 bg-white pl-1.5 pr-3 text-xs font-medium text-zinc-900 shadow-none hover:bg-zinc-50 [&>span]:min-w-0 [&>span]:truncate"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-zinc-900 text-[10px] font-bold uppercase text-white">
                      {(selectedIdentity.name || selectedIdentity.email || 'U').charAt(0)}
                    </span>
                    <span className="truncate">{selectedIdentity.email}</span>
                  </div>
                </SelectTrigger>
                <SelectContent>
                  {sortedJmapIdentities.map((idItem) => (
                    <SelectItem
                      key={idItem.id}
                      value={idItem.id}
                      className="text-xs group cursor-pointer focus:bg-zinc-950 focus:text-white data-[highlighted]:bg-zinc-950 data-[highlighted]:text-white"
                    >
                      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 max-w-full">
                        <span className="min-w-0 truncate font-medium text-zinc-900 group-data-[highlighted]:!text-white group-focus:!text-white">
                          {idItem.name}
                        </span>
                        <span className="min-w-0 truncate text-zinc-600 group-data-[highlighted]:!text-white/80 group-focus:!text-white/80">
                          &lt;{idItem.email}&gt;
                        </span>
                        {idItem.isPrimary && (
                          <span className="hidden sm:inline-flex shrink-0 text-[11px] font-medium px-1.5 py-0.5 rounded bg-zinc-900 text-white group-data-[highlighted]:!bg-white/20 group-data-[highlighted]:!text-white group-focus:!bg-white/20 group-focus:!text-white">
                            Primary
                          </span>
                        )}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={requestDiscard}
                className="hidden size-9 rounded-full text-zinc-500 hover:bg-red-50 hover:text-red-700 sm:inline-flex"
                title="Discard draft"
                aria-label="Discard draft"
              >
                <Trash2 className="w-4 h-4" />
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="More compose actions" className="grid size-9 shrink-0 place-items-center rounded-full text-zinc-600 hover:bg-zinc-100 sm:hidden">
                    <MoreVertical size={18} aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem className="min-h-11" disabled={draftStatus === 'saving'} onSelect={() => void triggerSaveDraft(true)}>Save draft</DropdownMenuItem>
                  {userSnippets.length > 0 && <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel className="text-xs font-medium text-zinc-600">Insert template</DropdownMenuLabel>
                    {userSnippets.map((snippet) => (
                      <DropdownMenuItem key={snippet.id} className="min-h-11" onSelect={() => handleApplySnippet(snippet.body)}>{snippet.title}</DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                  </>}
                  <DropdownMenuItem className="min-h-11 text-red-700" onSelect={requestDiscard}>Discard draft</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Split Send Pill Button with Scheduled Send */}
              <div className="inline-flex items-center rounded-full shadow-xs overflow-hidden border border-zinc-950 bg-zinc-950">
                <Button
                  type="button"
                  disabled={deliveryDisabled}
                  data-mail-icon-motion
                  onClick={() => void handleSend()}
                  className="h-9 px-4 bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white font-semibold text-xs gap-1.5 rounded-none border-r border-zinc-800"
                >
                  <span>
                    {uploadsInProgress
                      ? 'Uploading…'
                      : isSending
                      ? 'Sending…'
                      : 'Send'}
                  </span>
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={deliveryDisabled}
                      aria-label="Schedule send"
                      className="h-9 min-w-8 bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white flex items-center justify-center transition"
                      title="More sending options"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 text-xs">
                    <div className="px-2 py-1 text-xs font-medium text-zinc-600">
                      Send later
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
                        tomorrow.setHours(9, 0, 0, 0);
                        setSendTime(new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
                        setScheduleError('');
                        setShowScheduleModal(true);
                      }}
                      className="cursor-pointer font-medium text-zinc-900"
                    >
                      <Calendar className="w-3.5 h-3.5 mr-2 text-zinc-900" />
                      <span>Choose date and time</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>
        </>
      )}

      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent className="z-[80] w-[calc(100%-2rem)] max-w-sm rounded-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this draft?</AlertDialogTitle>
            <AlertDialogDescription>The draft will be deleted.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Keep writing</AlertDialogCancel>
            <AlertDialogAction className="min-h-11 bg-red-700 text-white hover:bg-red-800" onClick={() => void handleDiscardDraft()}>
              Discard draft
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(emptySubjectAction)} onOpenChange={(open) => {
        if (!open) setEmptySubjectAction(null);
      }}>
        <AlertDialogContent
          className="z-[80] w-[calc(100%-2rem)] max-w-sm rounded-xl border-zinc-200 bg-white"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            subjectInputRef.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {emptySubjectAction?.type === 'schedule' ? 'Schedule without a subject?' : 'Send without a subject?'}
            </AlertDialogTitle>
            <AlertDialogDescription>A subject helps recipients recognize your message.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Add subject</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (emptySubjectAction?.type === 'schedule') {
                void handleScheduleSend(emptySubjectAction.label, emptySubjectAction.date, true);
              } else {
                void handleSend(true);
              }
            }}>
              {emptySubjectAction?.type === 'schedule' ? 'Schedule anyway' : 'Send anyway'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={showScheduleModal} onOpenChange={setShowScheduleModal}>
        <DialogContent className="z-[70] w-[calc(100%-2rem)] max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl">
          <DialogHeader>
            <DialogTitle>Schedule send</DialogTitle>
            <DialogDescription>Times use your device’s time zone.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(event) => {
            event.preventDefault();
            const chosen = new Date(sendTime);
            if (!Number.isFinite(chosen.getTime()) || chosen.getTime() <= Date.now()
              || new Date(chosen.getTime() - chosen.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) !== sendTime) {
              setScheduleError('Choose a valid time in the future.');
              return;
            }
            setShowScheduleModal(false);
            void handleScheduleSend('Custom send time', chosen);
          }}>
            <label className="block text-sm font-medium">
              Date and time
              <input type="datetime-local" required value={sendTime}
                onChange={(event) => { setSendTime(event.target.value); setScheduleError(''); }}
                className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-zinc-300 px-2 text-base" />
            </label>
            {scheduleError && <p role="alert" className="text-sm text-red-700">{scheduleError}</p>}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="h-11" onClick={() => setShowScheduleModal(false)}>Cancel</Button>
              <Button type="submit" className="h-11">Schedule send</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      </div>
    </>
  );
}
