"use client";

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { useRevletMail } from '@/context/revlet-mail-context';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { sanitizeEmailHtml } from '@/lib/html-sanitizer';
import { StalwartAdminService } from '@/services/mail-directory-service';
import { JmapEmail, JmapFolderRole } from '@/types/schema';
import {
  Inbox,
  Send,
  Star,
  Trash2,
  Archive,
  FileEdit,
  AlertOctagon,
  Ban,
  Search,
  Plus,
  Reply,
  ReplyAll,
  Forward,
  Paperclip,
  CheckSquare,
  Square,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  MoreVertical,
  AtSign,
  Users,
  Settings,
  MailOpen,
  Mail,
  ArrowUpRight,
  X,
  Download,
  Building2,
  LogOut,
  RefreshCw,
  User,
  ShieldCheck,
  CheckCircle2,
  Printer,
  RotateCcw,
  Clock,
  Sliders,
  SlidersHorizontal,
  Keyboard,
  Layers,
  Calendar,
  Smartphone,
  Menu,
  Lock,
  MessageSquare,
  Eye,
  EyeOff,
  AlertCircle,
  Check,
  CheckCheck,
  Loader2,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { sanitizeUserError } from '@/lib/sanitize-error';
import { normalizeMailPageSize } from '@/lib/mail-pagination';
import { SandboxedEmailBody } from './sandboxed-email-body';

const FloatingComposeModal = dynamic(
  () => import('./floating-compose-modal').then((m) => m.FloatingComposeModal),
  { ssr: false }
);
const GmailSettingsModal = dynamic(
  () => import('./mail-settings-modal').then((m) => m.GmailSettingsModal),
  { ssr: false }
);
const CommandPalette = dynamic(
  () => import('./command-palette').then((m) => m.CommandPalette),
  { ssr: false }
);
const ShortcutsHelpModal = dynamic(
  () => import('./shortcuts-help-modal').then((m) => m.ShortcutsHelpModal),
  { ssr: false }
);
const SieveRuleBuilderModal = dynamic(
  () => import('./filter-rule-builder-modal').then((m) => m.SieveRuleBuilderModal),
  { ssr: false }
);
const SecurityDetailsModal = dynamic(
  () => import('./security-details-modal').then((m) => m.SecurityDetailsModal),
  { ssr: false }
);

export function JmapWebmailClient({
  initialEmails,
}: {
  initialEmails?: JmapEmail[];
}) {
  const {
    currentUser,
    logout,
    activeOrg,
    orgDomains,
    activeMailbox,
    activeMailboxAliases,
    activeMailboxGroups,
    sharedMailboxes,
    sortedJmapIdentities,
    activeMailboxEmails,
    isUnifiedInbox,
    setIsUnifiedInbox,
    snoozeEmail,
    batchSnoozeEmails,
    unsnoozeEmails,
    toggleEmailStar,
    toggleEmailRead,
    moveEmailToFolder,
    batchActionEmails,
    permanentlyDeleteEmails,
    openComposeNew,
    openSmartReply,
    openSmartForward,
    openComposeDraft,
    discardDraft,
    sendOutboundEmail,
    composeState,
    updateComposeState,
    isEmailsLoading,
    refreshMailbox,
    emailTotal,
    hasMoreEmails,
    isLoadingMore,
    serverFolderCounts,
    mailSyncError,
    loadingThreadId,
    loadFolderEmails,
    loadFullThread,
    loadMoreEmails,
    serverSearchEmails,
    searchPage,
    userSettings,
    updateUserSettings,
  } = useRevletMail();
  const { toast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const VALID_URL_FOLDERS = useMemo(
    () => new Set<JmapFolderRole>(['inbox', 'starred', 'snoozed', 'sent', 'drafts', 'archive', 'spam', 'trash']),
    []
  );

  const initialFolderFromPath = useMemo<JmapFolderRole>(() => {
    const match = (pathname || '').match(/^\/mail\/([a-z]+)(?:\/|$)/i);
    const slug = match?.[1]?.toLowerCase() as JmapFolderRole | undefined;
    return slug && VALID_URL_FOLDERS.has(slug) ? slug : 'inbox';
  }, []);

  const [activeFolder, setActiveFolder] = useState<JmapFolderRole>(initialFolderFromPath);
  const [dragOverFolder, setDragOverFolder] = useState<JmapFolderRole | null>(null);
  const [selectedAliasFilter, setSelectedAliasFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isSearchingServer, setIsSearchingServer] = useState(false);
  const searchContainerRef = React.useRef<HTMLDivElement>(null);
  const lastServerSearchRef = React.useRef('');
  const pageSize = normalizeMailPageSize(userSettings?.pageSize);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'general' | 'accounts' | 'snippets' | 'password' | 'filters' | 'mfa'>('general');
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Automatic debounced full-text & operator search against Stalwart JMAP server
  useEffect(() => {
    const trimmed = searchQuery.trim();
    const searchKey = trimmed ? JSON.stringify([trimmed, pageSize, userSettings?.conversationView]) : '';
    if (searchKey === lastServerSearchRef.current) return;

    const timer = setTimeout(async () => {
      lastServerSearchRef.current = searchKey;
      setIsSearchingServer(true);
      try {
        await serverSearchEmails(trimmed);
      } finally {
        setIsSearchingServer(false);
      }
    }, 320);

    return () => clearTimeout(timer);
  }, [searchQuery, pageSize, userSettings?.conversationView, serverSearchEmails]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Profile modal password update state
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [profileCurrentPass, setProfileCurrentPass] = useState('');
  const [profileNewPass, setProfileNewPass] = useState('');
  const [profileConfirmPass, setProfileConfirmPass] = useState('');
  const [showProfileCurrentPass, setShowProfileCurrentPass] = useState(false);
  const [showProfileNewPass, setShowProfileNewPass] = useState(false);
  const [showProfileConfirmPass, setShowProfileConfirmPass] = useState(false);
  const [profilePassError, setProfilePassError] = useState<string | null>(null);
  const [profilePassSuccess, setProfilePassSuccess] = useState<string | null>(null);
  const [isUpdatingProfilePass, setIsUpdatingProfilePass] = useState(false);

  const handleUpdatePasswordInProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setProfilePassError(null);
    setProfilePassSuccess(null);

    if (!profileCurrentPass) {
      setProfilePassError('Please enter your current password.');
      return;
    }

    if (profileNewPass.length < 8 || profileNewPass.length > 128) {
      setProfilePassError('New password must be between 8 and 128 characters long.');
      return;
    }

    if (!/[A-Za-z]/.test(profileNewPass) || !/[\d\W_]/.test(profileNewPass)) {
      setProfilePassError('New password must include at least one letter and one number or symbol.');
      return;
    }

    if (profileNewPass === profileCurrentPass) {
      setProfilePassError('New password must be different from your current password.');
      return;
    }

    if (profileNewPass !== profileConfirmPass) {
      setProfilePassError('New passwords do not match.');
      return;
    }

    setIsUpdatingProfilePass(true);
    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: profileCurrentPass, newPassword: profileNewPass }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(sanitizeUserError(data.error, 'Failed to update password.'));
      }
      setProfilePassSuccess('Your mailbox password has been successfully updated.');
      setProfileCurrentPass('');
      setProfileNewPass('');
      setProfileConfirmPass('');
      toast({
        title: 'Password updated',
        description: 'Your mailbox password has been successfully updated.',
      });
    } catch (err: any) {
      setProfilePassError(sanitizeUserError(err, 'Failed to update password.'));
    } finally {
      setIsUpdatingProfilePass(false);
    }
  };

  // Power feature modals state
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isShortcutsHelpOpen, setIsShortcutsHelpOpen] = useState(false);
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [securityEmail, setSecurityEmail] = useState<JmapEmail | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<{
    name: string;
    type: string;
    url: string;
  } | null>(null);
  const [settingsVersion, setSettingsVersion] = useState(0);

  // Collapsible sidebar sections
  const [isAliasesExpanded, setIsAliasesExpanded] = useState(true);
  const [isGroupsExpanded, setIsGroupsExpanded] = useState(true);

  // Gmail-style advanced search filter popover
  const [isSearchFilterOpen, setIsSearchFilterOpen] = useState(false);
  const searchFilterRef = React.useRef<HTMLDivElement>(null);
  const filterButtonRef = React.useRef<HTMLButtonElement>(null);
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');

  // Reading Pane Header Details toggle
  const [showEmailDetails, setShowEmailDetails] = useState(false);

  useEffect(() => {
    setShowEmailDetails(false);
  }, [selectedEmailId]);
  const [filterSubject, setFilterSubject] = useState('');
  const [filterHasWords, setFilterHasWords] = useState('');
  const [filterDoesntHave, setFilterDoesntHave] = useState('');
  const [filterSizeOp, setFilterSizeOp] = useState<'greater' | 'less'>('greater');
  const [filterSizeVal, setFilterSizeVal] = useState('');
  const [filterSizeUnit, setFilterSizeUnit] = useState<'MB' | 'KB' | 'Bytes'>('MB');
  const [filterDateWithin, setFilterDateWithin] = useState('1 day');
  const [filterDate, setFilterDate] = useState('');
  const [filterFolder, setFilterFolder] = useState('all');
  const [filterHasAttachment, setFilterHasAttachment] = useState(false);

  // Quick reply & thread expansion state
  const [quickReplyText, setQuickReplyText] = useState('');
  const [isSendingQuickReply, setIsSendingQuickReply] = useState(false);
  const [expandedThreadIds, setExpandedThreadIds] = useState<Set<string>>(new Set());
  const [showRecipientsDetails, setShowRecipientsDetails] = useState(false);

  const [mdnHandledIds, setMdnHandledIds] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw = localStorage.getItem('revlet_mdn_handled_ids');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Set(parsed.filter((x) => typeof x === 'string'));
      }
    } catch {
      // ignore
    }
    return new Set();
  });
  const [mdnSendingId, setMdnSendingId] = useState<string | null>(null);

  const handleReadReceiptAction = async (msg: JmapEmail, send: boolean) => {
    if (mdnSendingId) return;
    setMdnSendingId(msg.id);
    try {
      const res = await fetch('/api/mail/emails', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailId: msg.id,
          action: send ? 'send_read_receipt' : 'dismiss_read_receipt',
          ...(send
            ? {
                recipientEmail: msg.dispositionNotificationTo || msg.from.email,
                subject: msg.subject,
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to process read receipt');
      }
      setMdnHandledIds((prev) => {
        const next = new Set(prev);
        next.add(msg.id);
        try {
          localStorage.setItem('revlet_mdn_handled_ids', JSON.stringify(Array.from(next)));
        } catch {
          // ignore
        }
        return next;
      });
      toast({
        title: send ? 'Read receipt sent' : 'Read receipt dismissed',
        description: send
          ? `Notified ${msg.dispositionNotificationTo || msg.from.email} that you read this message.`
          : undefined,
      });
    } catch (err: any) {
      toast({
        title: 'Read receipt failed',
        description: sanitizeUserError(err, 'Could not update read receipt.'),
        variant: 'destructive',
      });
    } finally {
      setMdnSendingId(null);
    }
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshMailbox();
      toast({ title: 'Inbox synchronized' });
    } catch {
      // ignore
    } finally {
      setTimeout(() => setIsRefreshing(false), 300);
    }
  };

  type SnoozePreset = 'today_evening' | 'tomorrow_morning' | 'this_weekend' | 'next_week';

  const getDefaultCustomSnoozeValue = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const [customSnoozeInput, setCustomSnoozeInput] = useState<string>(getDefaultCustomSnoozeValue);

  const computeSnoozeDate = (preset: SnoozePreset): Date => {
    const d = new Date();
    if (preset === 'today_evening') {
      d.setHours(18, 0, 0, 0);
      if (d.getTime() <= Date.now()) {
        d.setDate(d.getDate() + 1);
      }
    } else if (preset === 'tomorrow_morning') {
      d.setDate(d.getDate() + 1);
      d.setHours(8, 0, 0, 0);
    } else if (preset === 'this_weekend') {
      d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7));
      d.setHours(9, 0, 0, 0);
    } else if (preset === 'next_week') {
      d.setDate(d.getDate() + ((1 + 7 - d.getDay()) % 7 || 7));
      d.setHours(8, 0, 0, 0);
    }
    return d;
  };

  const resolveSnoozeTarget = (target: SnoozePreset | Date): Date | null => {
    const d = target instanceof Date ? target : computeSnoozeDate(target);
    if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) {
      toast({
        title: 'Choose a future time',
        description: 'Snooze time must be in the future.',
        variant: 'destructive',
      });
      return null;
    }
    return d;
  };

  const showSnoozeToast = (ids: string[], d: Date, title: string) => {
    toast({
      title,
      description: `Resurfacing in Inbox on ${d.toLocaleDateString()} at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      action: (
        <button
          type="button"
          onClick={() => {
            unsnoozeEmails(ids);
            toast({ title: 'Snooze undone' });
          }}
          className="px-2 py-1 rounded text-zinc-200 hover:text-white hover:bg-zinc-800 text-xs font-semibold transition-colors"
        >
          Undo
        </button>
      ),
    });
  };

  const handleSnoozeSelected = (target: SnoozePreset | Date) => {
    const d = resolveSnoozeTarget(target);
    if (!d) return;

    const ids = Array.from(checkedIds);
    if (ids.length > 0) {
      batchSnoozeEmails(ids, d);
      setCheckedIds(new Set());
      showSnoozeToast(ids, d, `Snoozed ${ids.length} thread(s)`);
    }
  };

  const handleUnsnoozeSelected = () => {
    const ids = Array.from(checkedIds);
    if (ids.length === 0) return;
    unsnoozeEmails(ids);
    setCheckedIds(new Set());
    toast({
      title: `Unsnoozed ${ids.length} thread(s)`,
      description: 'Moved back to Inbox',
    });
  };

  const handleSnoozeSingle = (id: string, target: SnoozePreset | Date) => {
    const d = resolveSnoozeTarget(target);
    if (!d) return;

    snoozeEmail(id, d);
    showSnoozeToast([id], d, 'Thread snoozed');
  };

  // Close search filter popover when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (filterButtonRef.current && filterButtonRef.current.contains(target)) {
        return; // Clicked on the toggle button; let the button's onClick handle toggling
      }
      if (
        searchFilterRef.current &&
        !searchFilterRef.current.contains(target)
      ) {
        setIsSearchFilterOpen(false);
      }
    }
    if (isSearchFilterOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isSearchFilterOpen]);

  // Guard against Radix UI pointer-events: none getting stuck on document.body after closing dialogs
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const cleanupBodyPointerEvents = () => {
      const hasOpenDialog = document.querySelector('[role="dialog"][data-state="open"]');
      if (!hasOpenDialog && document.body.style.pointerEvents === 'none') {
        document.body.style.pointerEvents = '';
      }
    };

    const observer = new MutationObserver(() => {
      cleanupBodyPointerEvents();
    });

    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['style'],
    });

    window.addEventListener('focus', cleanupBodyPointerEvents);
    window.addEventListener('click', cleanupBodyPointerEvents, true);

    return () => {
      observer.disconnect();
      window.removeEventListener('focus', cleanupBodyPointerEvents);
      window.removeEventListener('click', cleanupBodyPointerEvents, true);
    };
  }, []);

  const quoteFilterValue = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return '';
    return /\s/.test(trimmed) ? `"${trimmed.replace(/"/g, '')}"` : trimmed;
  };

  const handleApplyFilterSearch = () => {
    const parts: string[] = [];
    if (filterFrom.trim()) parts.push(`from:${quoteFilterValue(filterFrom)}`);
    if (filterTo.trim()) parts.push(`to:${quoteFilterValue(filterTo)}`);
    if (filterSubject.trim()) parts.push(`subject:${quoteFilterValue(filterSubject)}`);
    if (filterHasWords.trim()) parts.push(filterHasWords.trim());
    if (filterDoesntHave.trim()) {
      tokenizeSearchQuery(filterDoesntHave.trim()).forEach((w) => parts.push(`-${w}`));
    }
    if (filterSizeVal.trim()) {
      const op = filterSizeOp === 'greater' ? '>' : '<';
      parts.push(`size:${op}${filterSizeVal.trim()}${filterSizeUnit[0]}`);
    }
    if (filterDate) {
      const d = new Date(filterDate);
      let days = 1;
      if (filterDateWithin === '3 days') days = 3;
      else if (filterDateWithin === '1 week') days = 7;
      else if (filterDateWithin === '2 weeks') days = 14;
      else if (filterDateWithin === '1 month') days = 30;
      else if (filterDateWithin === '2 months') days = 60;
      else if (filterDateWithin === '6 months') days = 180;
      else if (filterDateWithin === '1 year') days = 365;

      const after = new Date(d);
      after.setDate(after.getDate() - days);
      const before = new Date(d);
      before.setDate(before.getDate() + days);

      parts.push(`after:${after.toISOString().split('T')[0]}`);
      parts.push(`before:${before.toISOString().split('T')[0]}`);
    }
    if (filterHasAttachment) parts.push('has:attachment');

    if (filterFolder === 'all') {
      parts.push('in:all');
    } else if (filterFolder) {
      setActiveFolder(filterFolder as JmapFolderRole);
      setSelectedAliasFilter(null);
    }

    setSearchQuery(parts.join(' '));
    setIsSearchFilterOpen(false);
  };

  const handleResetFilter = () => {
    setFilterFrom('');
    setFilterTo('');
    setFilterSubject('');
    setFilterHasWords('');
    setFilterDoesntHave('');
    setFilterSizeOp('greater');
    setFilterSizeVal('');
    setFilterSizeUnit('MB');
    setFilterDateWithin('1 day');
    setFilterDate('');
    setFilterFolder('all');
    setFilterHasAttachment(false);
    setSearchQuery('');
  };

  const [ruleInitialCriteria, setRuleInitialCriteria] = useState<{
    field: 'from' | 'subject' | 'to' | 'body';
    value: string;
  } | undefined>(undefined);

  const handleCreateFilterRule = () => {
    let field: 'from' | 'subject' | 'to' | 'body' = 'from';
    let value = '';
    if (filterFrom.trim()) {
      field = 'from';
      value = filterFrom.trim();
    } else if (filterSubject.trim()) {
      field = 'subject';
      value = filterSubject.trim();
    } else if (filterTo.trim()) {
      field = 'to';
      value = filterTo.trim();
    } else if (filterHasWords.trim()) {
      field = 'body';
      value = filterHasWords.trim();
    }
    setRuleInitialCriteria(value ? { field, value } : undefined);
    setIsSearchFilterOpen(false);
    setIsRulesModalOpen(true);
  };

  // Full-text search index & tokenizer helpers
  const tokenizeSearchQuery = (query: string): string[] => {
    const tokens: string[] = [];
    const regex = /[^\s"]*"[^"]*"[^\s"]*|[^\s]+/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(query)) !== null) {
      if (match[0]) tokens.push(match[0]);
    }
    return tokens;
  };

  const stripQuotes = (value: string): string => {
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      return value.slice(1, -1);
    }
    return value.replace(/"/g, '');
  };

  const searchHighlightTerms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    const opPrefixes = ['in:', 'from:', 'to:', 'cc:', 'bcc:', 'subject:', 'filename:', 'after:', 'before:', 'size:', 'has:', 'is:', '-'];
    return tokenizeSearchQuery(q)
      .filter((t) => !opPrefixes.some((p) => t.startsWith(p)))
      .map((t) => stripQuotes(t).trim())
      .filter((t) => t.length >= 2);
  }, [searchQuery]);

  const highlightSearchText = (text: string): React.ReactNode => {
    if (!text || searchHighlightTerms.length === 0) return text;
    const escaped = searchHighlightTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
    const parts = text.split(regex);
    if (parts.length <= 1) return text;
    return parts.map((part, idx) =>
      regex.test(part) ? (
        <mark key={idx} className="bg-amber-200/80 text-slate-950 rounded-xs px-0.5 font-semibold">
          {part}
        </mark>
      ) : (
        part
      )
    );
  };

  const searchableTextById = useMemo(() => {
    const map = new Map<string, string>();
    for (const email of activeMailboxEmails) {
      const strippedHtml = email.bodyHtml
        ? email.bodyHtml
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/&quot;/gi, '"')
            .replace(/&#0?39;/gi, "'")
        : '';
      const fullText = [
        email.subject || '',
        email.from?.name || '',
        email.from?.email || '',
        email.deliveredTo || '',
        ...(email.to || []).flatMap((t) => [t.name || '', t.email || '']),
        ...(email.cc || []).flatMap((c) => [c.name || '', c.email || '']),
        ...(email.bcc || []).flatMap((b) => [b.name || '', b.email || '']),
        email.bodyText || '',
        strippedHtml,
        email.snippet || '',
        ...(email.attachments || []).map((a) => `${a.name || ''} ${a.type || ''}`),
      ]
        .join(' ')
        .replace(/\s+/g, ' ')
        .toLowerCase();
      map.set(email.id, fullText);
    }
    return map;
  }, [activeMailboxEmails]);

  const normalizeAddress = (raw: string) => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return '';
    if (trimmed.includes('@') && !trimmed.endsWith('@')) return trimmed.toLowerCase();
    const fallbackDomain =
      currentUser?.orgDomain ||
      activeMailbox?.primary_email.split('@')[1] ||
      'revlet.me';
    return `${trimmed.replace(/@+$/, '')}@${fallbackDomain}`.toLowerCase();
  };

  const aliasEmailSet = useMemo(() => {
    return new Set(activeMailboxAliases.map((a) => normalizeAddress(a.alias_email)).filter(Boolean));
  }, [activeMailboxAliases, currentUser?.orgDomain, activeMailbox?.primary_email]);

  const groupEmailSet = useMemo(() => {
    return new Set(activeMailboxGroups.map((g) => normalizeAddress(g.group_email)).filter(Boolean));
  }, [activeMailboxGroups, currentUser?.orgDomain, activeMailbox?.primary_email]);

  const sharedMailboxEmailSet = useMemo(() => {
    return new Set((sharedMailboxes || []).map((sm) => normalizeAddress(sm.email)).filter(Boolean));
  }, [sharedMailboxes, currentUser?.orgDomain, activeMailbox?.primary_email]);

  const selectedSharedMailbox = useMemo(() => {
    if (!selectedAliasFilter) return null;
    const norm = selectedAliasFilter.toLowerCase();
    return (sharedMailboxes || []).find((sm) => normalizeAddress(sm.email) === norm) || null;
  }, [sharedMailboxes, selectedAliasFilter]);

  const isReadOnlySharedView = selectedSharedMailbox?.accessLevel === 'READ_ONLY';

  const resolveEmailAliasOrGroup = (email: {
    deliveredTo?: string;
    to?: { email?: string }[];
    cc?: { email?: string }[];
  }): { kind: 'group' | 'alias'; address: string } | null => {
    const primaryLower = (activeMailbox?.primary_email || '').toLowerCase();
    const candidates = [
      email.deliveredTo || '',
      ...(email.to || []).map((t) => t.email || ''),
      ...(email.cc || []).map((c) => c.email || ''),
    ]
      .map((addr) => addr.trim().toLowerCase())
      .filter(Boolean);

    const matchedGroup = candidates.find((addr) => groupEmailSet.has(addr));
    if (matchedGroup) {
      return { kind: 'group', address: matchedGroup };
    }

    const matchedAlias = candidates.find((addr) => aliasEmailSet.has(addr));
    if (matchedAlias) {
      return { kind: 'alias', address: matchedAlias };
    }

    const delivered = (email.deliveredTo || '').trim().toLowerCase();
    if (delivered && delivered !== primaryLower) {
      return { kind: 'alias', address: email.deliveredTo || delivered };
    }

    return null;
  };

  // Filtered emails based on active folder, alias selection, search query, and blocked senders
  const filteredEmails = useMemo(() => {
    let blockedSendersList: string[] = [];
    if (typeof window !== 'undefined') {
      try {
        const bRaw = localStorage.getItem('revlet_blocked_senders');
        if (bRaw) blockedSendersList = JSON.parse(bRaw);
      } catch {}
    }

    const q = searchQuery.trim().toLowerCase();
    const tokens = q ? tokenizeSearchQuery(q) : [];
    const inToken = tokens.find((t) => t.startsWith('in:'));
    const searchScope = inToken ? stripQuotes(inToken.slice(3)) : null;

    const matching = activeMailboxEmails.filter((email) => {
      // 1. Blocked sender check
      const isBlocked =
        (Array.isArray(blockedSendersList) && blockedSendersList.includes(email.from.email.toLowerCase())) ||
        (userSettings?.blockedSenders || []).includes(email.from.email.toLowerCase());
      if (isBlocked) {
        if (activeFolder === 'inbox' && !searchScope) return false;
      }

      // Folder / Starred / Search Scope filter (Gmail-style: search spans All Mail by default)
      if (searchScope === 'anywhere') {
        // Include all folders including Trash and Spam
      } else if (searchScope === 'all') {
        if (email.folder === 'trash' || email.folder === 'spam') return false;
      } else if (searchScope === 'starred') {
        if (!email.isFlagged || email.folder === 'trash' || email.folder === 'spam') return false;
      } else if (searchScope) {
        if (email.folder !== searchScope) return false;
      } else if (q) {
        if (email.folder === 'trash' || email.folder === 'spam') return false;
      } else if (activeFolder === 'starred') {
        if (!email.isFlagged || email.folder === 'trash' || email.folder === 'spam') return false;
      } else if (
        selectedAliasFilter &&
        sharedMailboxEmailSet.has(selectedAliasFilter.toLowerCase()) &&
        activeFolder === 'inbox'
      ) {
        if (email.folder !== 'inbox' && email.folder !== 'sent') return false;
      } else if (email.folder !== activeFolder) {
        return false;
      }

      // Alias / Group View Filter
      if (selectedAliasFilter) {
        const targetLower = selectedAliasFilter.toLowerCase();
        const deliveredMatch = (email.deliveredTo || '').trim().toLowerCase() === targetLower;
        const toMatch = (email.to || []).some(
          (t) => (t.email || '').trim().toLowerCase() === targetLower
        );
        const ccMatch = (email.cc || []).some(
          (c) => (c.email || '').trim().toLowerCase() === targetLower
        );
        const fromMatch = (email.from?.email || '').trim().toLowerCase() === targetLower;
        if (!deliveredMatch && !toMatch && !ccMatch && !fromMatch) return false;
      }

      if (!q) return true;

      const fullText = searchableTextById.get(email.id) || '';

      for (const token of tokens) {
        if (token.startsWith('in:')) {
          continue;
        } else if (token.startsWith('from:')) {
          const val = stripQuotes(token.slice(5));
          if (val === 'me') {
            const myEmail = (currentUser?.email || activeMailbox?.primary_email || '').toLowerCase();
            if (!email.from.email.toLowerCase().includes(myEmail)) return false;
          } else if (
            val &&
            !email.from.email.toLowerCase().includes(val) &&
            !email.from.name.toLowerCase().includes(val)
          ) {
            return false;
          }
        } else if (token.startsWith('to:')) {
          const val = stripQuotes(token.slice(3));
          const targetVal =
            val === 'me'
              ? (currentUser?.email || activeMailbox?.primary_email || '').toLowerCase()
              : val;
          const inTo = (email.to || []).some(
            (t) => t.email.toLowerCase().includes(targetVal) || (t.name || '').toLowerCase().includes(targetVal)
          );
          const inCc = (email.cc || []).some(
            (c) => c.email.toLowerCase().includes(targetVal) || (c.name || '').toLowerCase().includes(targetVal)
          );
          const inDeliv = email.deliveredTo.toLowerCase().includes(targetVal);
          if (targetVal && !inTo && !inCc && !inDeliv) return false;
        } else if (token.startsWith('cc:')) {
          const val = stripQuotes(token.slice(3));
          const inCc = (email.cc || []).some(
            (c) => c.email.toLowerCase().includes(val) || (c.name || '').toLowerCase().includes(val)
          );
          if (val && !inCc) return false;
        } else if (token.startsWith('bcc:')) {
          const val = stripQuotes(token.slice(4));
          const inBcc = (email.bcc || []).some(
            (b) => b.email.toLowerCase().includes(val) || (b.name || '').toLowerCase().includes(val)
          );
          if (val && !inBcc) return false;
        } else if (token.startsWith('filename:')) {
          const val = stripQuotes(token.slice(9));
          const hasFile = (email.attachments || []).some((a) =>
            (a.name || '').toLowerCase().includes(val)
          );
          if (val && !hasFile) return false;
        } else if (token.startsWith('subject:')) {
          const val = stripQuotes(token.slice(8));
          if (val && !email.subject.toLowerCase().includes(val)) return false;
        } else if (token.startsWith('-from:')) {
          const val = stripQuotes(token.slice(6));
          if (val && (email.from.email.toLowerCase().includes(val) || email.from.name.toLowerCase().includes(val))) return false;
        } else if (token.startsWith('-to:')) {
          const val = stripQuotes(token.slice(4));
          if (val && (email.to || []).some((t) => t.email.toLowerCase().includes(val) || (t.name || '').toLowerCase().includes(val))) return false;
        } else if (token.startsWith('-subject:')) {
          const val = stripQuotes(token.slice(9));
          if (val && email.subject.toLowerCase().includes(val)) return false;
        } else if (token === '-has:attachment') {
          if (email.hasAttachment || (email.attachments && email.attachments.length > 0)) return false;
        } else if (token === '-is:unread') {
          if (email.isUnread) return false;
        } else if (token === '-is:starred') {
          if (email.isFlagged) return false;
        } else if (token.startsWith('-')) {
          const excludeVal = stripQuotes(token.slice(1));
          if (excludeVal && fullText.includes(excludeVal)) {
            return false;
          }
        } else if (token.startsWith('after:')) {
          const val = stripQuotes(token.slice(6));
          const afterDate = new Date(val);
          if (!isNaN(afterDate.getTime()) && new Date(email.receivedAt) < afterDate) {
            return false;
          }
        } else if (token.startsWith('before:')) {
          const val = stripQuotes(token.slice(7));
          const beforeDate = new Date(val);
          if (!isNaN(beforeDate.getTime())) {
            beforeDate.setUTCHours(23, 59, 59, 999);
            if (new Date(email.receivedAt) > beforeDate) {
              return false;
            }
          }
        } else if (token.startsWith('size:')) {
          const sizeExpr = token.slice(5);
          const isGreater = sizeExpr.startsWith('>');
          const isLess = sizeExpr.startsWith('<');
          const cleanSize = sizeExpr.replace(/^[><]/, '');
          const num = parseFloat(cleanSize);
          const mult = cleanSize.toLowerCase().endsWith('m')
            ? 1048576
            : cleanSize.toLowerCase().endsWith('k')
            ? 1024
            : 1;
          const targetBytes = num * mult;
          const emailSize =
            email.sizeBytes ||
            (email.bodyHtml?.length || 0) +
              (email.bodyText?.length || 0) +
              (email.attachments?.reduce((acc, a) => acc + (a.size || 0), 0) || 0);
          if (!isNaN(targetBytes)) {
            if (isGreater && emailSize <= targetBytes) return false;
            if (isLess && emailSize >= targetBytes) return false;
          }
        } else if (token === 'has:attachment') {
          if (!email.hasAttachment && !(email.attachments && email.attachments.length > 0)) return false;
        } else if (token === 'is:unread') {
          if (!email.isUnread) return false;
        } else if (token === 'is:read') {
          if (email.isUnread) return false;
        } else if (token === 'is:starred') {
          if (!email.isFlagged) return false;
        } else {
          const cleanToken = stripQuotes(token);
          if (cleanToken && !fullText.includes(cleanToken)) return false;
        }
      }

      return true;
    });

    if (userSettings?.conversationView === false) {
      return matching;
    }

    const seenThreads = new Set<string>();
    return matching.filter((email) => {
      const key = email.threadId || email.id;
      if (seenThreads.has(key)) return false;
      seenThreads.add(key);
      return true;
    });
  }, [activeMailboxEmails, searchableTextById, activeFolder, selectedAliasFilter, sharedMailboxEmailSet, searchQuery, settingsVersion, userSettings?.conversationView, userSettings?.blockedSenders, currentUser?.email, activeMailbox?.primary_email]);

  // Resolve selected email strictly from explicit selection/route (never auto-select filteredEmails[0])
  // Look up in activeMailboxEmails so thread deep links work even outside the active folder or filter.
  const selectedEmail: JmapEmail | null = useMemo(() => {
    if (!selectedEmailId) return null;
    return (
      activeMailboxEmails.find((e) => e.id === selectedEmailId) ||
      filteredEmails.find((e) => e.id === selectedEmailId) ||
      null
    );
  }, [activeMailboxEmails, filteredEmails, selectedEmailId]);

  // Matched Reply-From Identity for the currently open conversation
  const matchedReplyIdentity = useMemo(() => {
    if (!selectedEmail || !sortedJmapIdentities.length) return null;
    return StalwartAdminService.matchReplyFromIdentity(
      sortedJmapIdentities,
      selectedEmail.deliveredTo,
      selectedEmail.to
    );
  }, [selectedEmail, sortedJmapIdentities]);

  const folderCounts = useMemo(() => {
    const localInboxUnread = activeMailboxEmails.filter(
      (e) => e.folder === 'inbox' && e.isUnread
    ).length;
    const starredCount = activeMailboxEmails.filter(
      (e) => e.isFlagged && e.folder !== 'trash' && e.folder !== 'spam'
    ).length;
    const localSnoozed = activeMailboxEmails.filter(
      (e) => e.folder === 'snoozed'
    ).length;
    const localSent = activeMailboxEmails.filter((e) => e.folder === 'sent').length;
    const localDrafts = activeMailboxEmails.filter((e) => e.folder === 'drafts').length;
    const localSpam = activeMailboxEmails.filter((e) => e.folder === 'spam').length;
    const localTrash = activeMailboxEmails.filter((e) => e.folder === 'trash').length;

    return {
      inboxUnread: Math.max(serverFolderCounts.inbox?.unread || 0, localInboxUnread),
      starredCount,
      snoozedCount: Math.max(serverFolderCounts.snoozed?.total || 0, localSnoozed),
      sentCount: Math.max(serverFolderCounts.sent?.total || 0, localSent),
      draftsCount: Math.max(serverFolderCounts.drafts?.total || 0, localDrafts),
      spamCount: Math.max(serverFolderCounts.spam?.total || 0, localSpam),
      trashCount: Math.max(serverFolderCounts.trash?.total || 0, localTrash),
    };
  }, [activeMailboxEmails, serverFolderCounts]);

  // Global Gmail-Parity Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          Boolean(
            target.closest(
              'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"]'
            )
          ))
      ) {
        return;
      }

      // Cmd+K / Ctrl+K -> Command Palette
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      // Ignore all single-key shortcuts when any modal/dialog is open
      if (
        target?.closest('[role="dialog"], [aria-modal="true"]') ||
        document.querySelector('[role="dialog"], [aria-modal="true"]')
      ) {
        return;
      }

      // '/' -> Focus search input
      if (e.key === '/') {
        e.preventDefault();
        const searchInput = document.getElementById('webmail-search-input');
        searchInput?.focus();
        return;
      }

      // Check if user disabled keyboard shortcuts in settings
      const shortcutsEnabled =
        userSettings?.keyboardShortcuts !== false &&
        (typeof window !== 'undefined'
          ? localStorage.getItem('revlet_setting_shortcuts') !== 'false'
          : true);
      if (!shortcutsEnabled) return;

      // Do NOT trigger single-key shortcuts when modifier keys are held (preserves Cmd+C copy, etc.)
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // '?' -> Shortcuts help
      if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsHelpOpen(true);
        return;
      }

      // 'u' -> Deselect email / back to list
      if (e.key === 'u') {
        setSelectedEmailId(null);
        return;
      }

      // 'j' -> Next email thread
      if (e.key === 'j') {
        e.preventDefault();
        if (!filteredEmails.length) return;
        const currentIndex = filteredEmails.findIndex((m) => m.id === selectedEmailId);
        if (currentIndex === -1 || currentIndex >= filteredEmails.length - 1) {
          setSelectedEmailId(filteredEmails[0].id);
        } else {
          setSelectedEmailId(filteredEmails[currentIndex + 1].id);
        }
        return;
      }

      // 'k' -> Previous email thread
      if (e.key === 'k') {
        e.preventDefault();
        if (!filteredEmails.length) return;
        const currentIndex = filteredEmails.findIndex((m) => m.id === selectedEmailId);
        if (currentIndex <= 0) {
          setSelectedEmailId(filteredEmails[filteredEmails.length - 1].id);
        } else {
          setSelectedEmailId(filteredEmails[currentIndex - 1].id);
        }
        return;
      }

      // 'x' -> Toggle select row
      if (e.key === 'x') {
        e.preventDefault();
        if (selectedEmail) {
          toggleSelectRow(selectedEmail.id);
        }
        return;
      }

      // 'e' -> Archive active thread
      if (e.key === 'e') {
        e.preventDefault();
        if (checkedIds.size > 0) {
          handleBatch('archive');
        } else if (selectedEmail && selectedEmail.folder !== 'archive' && selectedEmail.folder !== 'trash' && selectedEmail.folder !== 'drafts') {
          void handleThreadMove('archive', 'Archived conversation');
        }
        return;
      }

      // 's' -> Star / Unstar active thread or selected conversations (Gmail shortcut)
      if (e.key === 's') {
        e.preventDefault();
        if (checkedIds.size > 0) {
          const allStarred = Array.from(checkedIds).every((id) => {
            const item = activeMailboxEmails.find((em) => em.id === id);
            return Boolean(item?.isFlagged || (item?.threadId && starredThreadIds.has(item.threadId)));
          });
          handleBatch(allStarred ? 'unstar' : 'star');
        } else if (selectedEmail) {
          handleThreadStarToggle();
        }
        return;
      }

      // '#' -> Delete / Trash active conversation (or permanently delete in Trash / discard Draft)
      if (e.key === '#') {
        e.preventDefault();
        if (checkedIds.size > 0) {
          handleBatch(activeFolder === 'trash' ? 'destroy' : 'delete');
        } else if (selectedEmail) {
          if (selectedEmail.folder === 'drafts') {
            permanentlyDeleteEmails([selectedEmail.id]);
            setSelectedEmailId(null);
            toast({ title: 'Draft discarded' });
          } else if (selectedEmail.folder === 'trash') {
            handleThreadDestroy();
          } else {
            handleThreadMove('trash', 'Moved conversation to trash');
          }
        }
        return;
      }

      // '!' -> Report spam (or Not spam if already in Spam)
      if (e.key === '!') {
        e.preventDefault();
        if (selectedEmail && selectedEmail.folder !== 'drafts') {
          if (selectedEmail.folder === 'spam') {
            handleThreadMove('inbox', 'Moved to Inbox (Marked as not spam)');
          } else {
            handleThreadMove('spam', 'Reported as spam');
          }
        }
        return;
      }

      // 'Shift+I' -> Mark selected or active conversation as read
      if (e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        if (checkedIds.size > 0) {
          handleBatch('read');
        } else if (activeThreadIds.length > 0) {
          batchActionEmails(activeThreadIds, 'read');
          toast({ title: 'Marked conversation as read' });
        }
        return;
      }

      // 'Shift+U' -> Mark selected or active conversation as unread
      if (e.shiftKey && e.key.toLowerCase() === 'u') {
        e.preventDefault();
        if (checkedIds.size > 0) {
          handleBatch('unread');
        } else if (activeThreadIds.length > 0) {
          batchActionEmails(activeThreadIds, 'unread');
          setSelectedEmailId(null);
          toast({ title: 'Marked conversation as unread' });
        }
        return;
      }

      // 's' -> Star / Unstar active conversation
      if (e.key === 's') {
        e.preventDefault();
        if (selectedEmail) {
          handleThreadStarToggle();
        }
        return;
      }

      // 'r' -> Reply to active email
      if (e.key === 'r') {
        e.preventDefault();
        if (selectedEmail && selectedEmail.folder !== 'drafts') {
          openSmartReply(selectedEmail);
        }
        return;
      }

      // 'f' -> Forward active email
      if (e.key === 'f') {
        e.preventDefault();
        if (selectedEmail && selectedEmail.folder !== 'drafts') {
          openSmartForward(selectedEmail);
        }
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    filteredEmails,
    selectedEmailId,
    selectedEmail,
    checkedIds,
    openComposeNew,
    openSmartReply,
    openSmartForward,
    moveEmailToFolder,
    toggleEmailStar,
    permanentlyDeleteEmails,
    userSettings?.keyboardShortcuts,
  ]);

  const toggleSelectRow = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const [defaultReplyPref, setDefaultReplyPref] = useState<'reply' | 'reply_all'>(
    () => userSettings?.defaultReplyMode || 'reply'
  );

  useEffect(() => {
    if (userSettings?.defaultReplyMode) setDefaultReplyPref(userSettings.defaultReplyMode);
  }, [userSettings?.defaultReplyMode]);

  useEffect(() => {
    const syncFromSettings = () => {
      if (typeof window !== 'undefined') {
        const savedReply = localStorage.getItem('revlet_setting_default_reply');
        if (savedReply === 'reply' || savedReply === 'reply_all') {
          setDefaultReplyPref(savedReply);
        }
      }
      setSettingsVersion((v) => v + 1);
    };

    const handleOpenSettingsTab = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail && ['general', 'accounts', 'snippets', 'password', 'filters', 'mfa'].includes(detail)) {
        setSettingsInitialTab(detail as 'general' | 'accounts' | 'snippets' | 'password' | 'filters' | 'mfa');
      }
      setIsSettingsModalOpen(true);
    };

    window.addEventListener('revlet_settings_updated', syncFromSettings);
    window.addEventListener('revlet_open_settings_tab', handleOpenSettingsTab);
    return () => {
      window.removeEventListener('revlet_settings_updated', syncFromSettings);
      window.removeEventListener('revlet_open_settings_tab', handleOpenSettingsTab);
    };
  }, []);

  const [currentPage, setCurrentPage] = useState(1);
  const [requestedPage, setRequestedPage] = useState<number | null>(null);
  const [isLoadingSearchPage, setIsLoadingSearchPage] = useState(false);
  const pageRequestRef = React.useRef(0);
  const listScrollRef = React.useRef<HTMLDivElement>(null);
  const trimmedSearch = searchQuery.trim();
  const hasMorePages = trimmedSearch
    ? searchPage?.query === trimmedSearch && searchPage.hasMore
    : hasMoreEmails;
  const isLoadingPage = isLoadingMore || isLoadingSearchPage;
  const isFilteredList = Boolean(trimmedSearch || selectedAliasFilter || userSettings?.blockedSenders?.length);
  const exactTotal = !hasMorePages
    ? filteredEmails.length
    : !isFilteredList && emailTotal >= filteredEmails.length ? emailTotal : null;

  useEffect(() => {
    pageRequestRef.current += 1;
    setCurrentPage(1);
    setRequestedPage(null);
    setIsLoadingSearchPage(false);
    setCheckedIds(new Set());
  }, [activeFolder, selectedAliasFilter, searchQuery, pageSize, currentUser?.userId, currentUser?.orgId, userSettings?.conversationView]);

  const loadedPages = Math.max(1, Math.ceil(filteredEmails.length / pageSize));
  const safePage = Math.min(currentPage, loadedPages);
  const canGoNext = safePage < loadedPages || Boolean(hasMorePages);

  useEffect(() => {
    if (currentPage > loadedPages) setCurrentPage(loadedPages);
  }, [currentPage, loadedPages]);

  const selectPage = useCallback((page: number) => {
    setCurrentPage(page);
    setCheckedIds(new Set());
    listScrollRef.current?.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (requestedPage === null) return;
    if (requestedPage <= loadedPages) selectPage(requestedPage);
    setRequestedPage(null);
  }, [requestedPage, loadedPages, selectPage]);

  const paginatedEmails = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredEmails.slice(start, start + pageSize);
  }, [filteredEmails, safePage, pageSize]);

  const goToPage = async (nextPage: number) => {
    if (isLoadingPage || nextPage < 1) return;
    if (nextPage <= loadedPages) {
      selectPage(nextPage);
      return;
    }
    if (!hasMorePages) return;

    const request = ++pageRequestRef.current;
    if (trimmedSearch) setIsLoadingSearchPage(true);
    try {
      const loaded = trimmedSearch
        ? await serverSearchEmails(trimmedSearch, true)
        : await loadMoreEmails();
      if (loaded && request === pageRequestRef.current) setRequestedPage(nextPage);
    } finally {
      if (request === pageRequestRef.current) setIsLoadingSearchPage(false);
    }
  };

  // Precompute thread message counts across email store (preferring server-computed threadMessageCount)
  const threadCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of activeMailboxEmails) {
      if (!e.threadId) continue;
      if (activeFolder !== 'trash' && activeFolder !== 'spam' && (e.folder === 'trash' || e.folder === 'spam')) {
        continue;
      }
      const nextCount = (map.get(e.threadId) || 0) + 1;
      const serverCount = typeof e.threadMessageCount === 'number' ? e.threadMessageCount : 0;
      map.set(e.threadId, Math.max(nextCount, serverCount));
    }
    return map;
  }, [activeMailboxEmails, activeFolder]);

  // Preserve list scroll position & page per (account, folder, search) across folder switches & thread opens
  const folderViewStateRef = React.useRef<
    Map<string, { scrollTop: number; page: number }>
  >(new Map());
  const prevViewKeyRef = React.useRef<string>('');
  const currentViewKey = `${activeMailbox?.id || 'default'}::${activeFolder}::${selectedAliasFilter ?? ''}::${searchQuery.trim()}::${pageSize}`;

  // Fetch summaries for this folder and the current page size.
  useEffect(() => {
    if (!currentUser || currentUser.mfaPending) return;
    void loadFolderEmails(activeFolder);
  }, [activeFolder, currentUser, loadFolderEmails, pageSize, userSettings?.conversationView]);

  // Save & restore scroll position + page when switching folders or returning from a thread
  useEffect(() => {
    const prevKey = prevViewKeyRef.current;
    if (prevKey && prevKey !== currentViewKey && listScrollRef.current) {
      folderViewStateRef.current.set(prevKey, {
        scrollTop: listScrollRef.current.scrollTop,
        page: currentPage,
      });
    }
    prevViewKeyRef.current = currentViewKey;
    const saved = folderViewStateRef.current.get(currentViewKey);
    if (saved) {
      if (saved.page !== currentPage) setCurrentPage(saved.page);
      requestAnimationFrame(() => {
        if (listScrollRef.current) {
          listScrollRef.current.scrollTop = saved.scrollTop;
        }
      });
    }
  }, [currentViewKey]);

  // Restore exact scroll position when closing a thread back to the list
  const lastListScrollBeforeOpenRef = React.useRef<number>(0);
  useEffect(() => {
    if (selectedEmailId) {
      if (listScrollRef.current) {
        lastListScrollBeforeOpenRef.current = listScrollRef.current.scrollTop;
        folderViewStateRef.current.set(currentViewKey, {
          scrollTop: listScrollRef.current.scrollTop,
          page: currentPage,
        });
      }
    } else if (lastListScrollBeforeOpenRef.current > 0) {
      const targetTop = lastListScrollBeforeOpenRef.current;
      requestAnimationFrame(() => {
        if (listScrollRef.current) {
          listScrollRef.current.scrollTop = targetTop;
        }
      });
    }
  }, [selectedEmailId, currentViewKey, currentPage]);

  // Fetch full thread bodies & attachments on demand when opening a summary row
  const fetchedThreadsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!selectedEmail) return;
    const key = selectedEmail.threadId || selectedEmail.id;
    const localCount = activeMailboxEmails.filter(
      (e) => e.threadId === selectedEmail.threadId
    ).length;
    const needsFullThread =
      Boolean(selectedEmail.isSummaryOnly) ||
      (typeof selectedEmail.threadMessageCount === 'number' &&
        selectedEmail.threadMessageCount > localCount &&
        !fetchedThreadsRef.current.has(key));
    if (needsFullThread) {
      fetchedThreadsRef.current.add(key);
      void loadFullThread(selectedEmail.threadId, selectedEmail.id);
    }
  }, [selectedEmail, activeMailboxEmails, loadFullThread]);

  // Route is the single source of truth for folder, thread, and compose-draft destinations.
  // Deliberate user actions push history entries; state changes NEVER auto-push URLs.
  const [routeThreadStatus, setRouteThreadStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [routeThreadRetryNonce, setRouteThreadRetryNonce] = useState(0);
  const [unknownFolderSlug, setUnknownFolderSlug] = useState<string | null>(null);
  const threadOpenedInAppRef = React.useRef(false);
  const composeOpenedInAppRef = React.useRef(false);
  const openedRouteDraftRef = React.useRef<string | null>(null);
  const prevComposeOpenRef = React.useRef(composeState.isOpen);

  useEffect(() => {
    if (!pathname) return;
    const controller = new AbortController();

    const composeMatch = pathname.match(/^\/mail\/compose\/([^/]+)/);
    if (composeMatch) {
      setUnknownFolderSlug(null);
      setRouteThreadStatus('idle');
      const targetDraftId = decodeURIComponent(composeMatch[1]);
      if (openedRouteDraftRef.current !== targetDraftId) {
        const existingDraft = activeMailboxEmails.find((e) => e.id === targetDraftId);
        if (existingDraft && !existingDraft.isSummaryOnly) {
          openedRouteDraftRef.current = targetDraftId;
          setActiveFolder('drafts');
          openComposeDraft(existingDraft);
        } else if (currentUser && !currentUser.mfaPending) {
          void loadFullThread('', targetDraftId, {
            byMessageId: true,
            signal: controller.signal,
          }).then((msgs) => {
            if (controller.signal.aborted) return;
            const found = msgs.find((m) => m.id === targetDraftId) || msgs[0];
            if (found) {
              openedRouteDraftRef.current = targetDraftId;
              setActiveFolder('drafts');
              openComposeDraft(found);
            }
          });
        }
      }
      return () => controller.abort();
    }
    openedRouteDraftRef.current = null;

    const threadMatch = pathname.match(/^\/mail\/thread\/([^/]+)/);
    if (threadMatch) {
      setUnknownFolderSlug(null);
      const targetThreadId = decodeURIComponent(threadMatch[1]);
      const matching = activeMailboxEmails
        .filter((e) => e.threadId === targetThreadId || e.id === targetThreadId)
        .sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime());
      if (matching.length > 0) {
        setRouteThreadStatus('ready');
        if (selectedEmailId !== matching[0].id) {
          setSelectedEmailId(matching[0].id);
        }
      } else if (currentUser && !currentUser.mfaPending) {
        setRouteThreadStatus('loading');
        void loadFullThread(targetThreadId, undefined, { signal: controller.signal }).then((msgs) => {
          if (controller.signal.aborted) return;
          if (msgs.length > 0) {
            setRouteThreadStatus('ready');
            setSelectedEmailId(msgs[msgs.length - 1].id);
          } else {
            setRouteThreadStatus('unavailable');
          }
        });
      }
      return () => controller.abort();
    }

    setRouteThreadStatus('idle');
    const folderMatch = pathname.match(/^\/mail\/([^/]+)(?:\/|$)/i);
    if (folderMatch) {
      const slug = decodeURIComponent(folderMatch[1]).toLowerCase() as JmapFolderRole;
      if (VALID_URL_FOLDERS.has(slug)) {
        setUnknownFolderSlug(null);
        if (activeFolder !== slug) {
          setActiveFolder(slug);
        }
        if (selectedEmailId !== null) {
          setSelectedEmailId(null);
        }
      } else {
        setUnknownFolderSlug(decodeURIComponent(folderMatch[1]));
        if (selectedEmailId !== null) {
          setSelectedEmailId(null);
        }
      }
    }

    return () => controller.abort();
  }, [
    pathname,
    activeMailboxEmails,
    currentUser,
    loadFullThread,
    openComposeDraft,
    VALID_URL_FOLDERS,
    routeThreadRetryNonce,
  ]);

  // When closing the composer on a /mail/compose/[draftId] route, return to originating folder or Drafts
  useEffect(() => {
    const wasOpen = prevComposeOpenRef.current;
    prevComposeOpenRef.current = composeState.isOpen;
    if (wasOpen && !composeState.isOpen && pathname?.startsWith('/mail/compose/')) {
      if (composeOpenedInAppRef.current) {
        composeOpenedInAppRef.current = false;
        router.back();
      } else {
        router.replace('/mail/drafts');
      }
    }
  }, [composeState.isOpen, pathname, router]);

  // Non-jumping "New messages" pill when new inbox rows arrive while user is scrolled down
  const [newMessagesPillCount, setNewMessagesPillCount] = useState(0);
  const prevTopEmailIdRef = React.useRef<string | null>(null);
  const prevPillFolderRef = React.useRef<string>(activeFolder);
  useEffect(() => {
    if (prevPillFolderRef.current !== activeFolder) {
      prevPillFolderRef.current = activeFolder;
      prevTopEmailIdRef.current = null;
      setNewMessagesPillCount(0);
    }
  }, [activeFolder]);

  useEffect(() => {
    if (activeFolder !== 'inbox' || searchQuery.trim()) {
      prevTopEmailIdRef.current = null;
      setNewMessagesPillCount(0);
      return;
    }
    const topId = activeMailboxEmails.find((e) => e.folder === 'inbox')?.id || null;
    if (!topId) return;
    if (!prevTopEmailIdRef.current) {
      prevTopEmailIdRef.current = topId;
      return;
    }
    if (prevTopEmailIdRef.current !== topId) {
      const scrolledDown = (listScrollRef.current?.scrollTop ?? 0) > 80;
      if (scrolledDown) {
        setNewMessagesPillCount((c) => c + 1);
      }
      prevTopEmailIdRef.current = topId;
    }
  }, [activeMailboxEmails, activeFolder, searchQuery]);

  // Messages belonging to the same thread as the currently selected email
  const activeThreadEmails = useMemo(() => {
    if (!selectedEmail) return [];
    if (userSettings?.conversationView === false || !selectedEmail.threadId) {
      return [selectedEmail];
    }
    const msgs = activeMailboxEmails
      .filter((e) => {
        if (e.threadId !== selectedEmail.threadId) return false;
        if (
          activeFolder !== 'trash' &&
          activeFolder !== 'spam' &&
          (e.folder === 'trash' || e.folder === 'spam')
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());
    return userSettings?.newestOnTop ? [...msgs].reverse() : msgs;
  }, [activeMailboxEmails, selectedEmail, activeFolder, userSettings?.conversationView, userSettings?.newestOnTop]);

  // Check if current message is a reply to an earlier thread message or has Re: in subject
  const isCurrentEmailReply = useMemo(() => {
    if (!selectedEmail) return false;
    const subj = (selectedEmail.subject || '').trim().toLowerCase();
    return (
      subj.startsWith('re:') ||
      (activeThreadEmails.length > 1 && activeThreadEmails[0].id !== selectedEmail.id)
    );
  }, [selectedEmail, activeThreadEmails]);

  const latestThreadMessage = useMemo(() => {
    if (activeThreadEmails.length > 0) {
      return userSettings?.newestOnTop
        ? activeThreadEmails[0]
        : activeThreadEmails[activeThreadEmails.length - 1];
    }
    return selectedEmail;
  }, [activeThreadEmails, selectedEmail, userSettings?.newestOnTop]);

  // Execute active Sieve filter rules against Inbox emails and persist actions to Stalwart JMAP
  const appliedSieveKeysRef = React.useRef<Set<string>>(new Set());

  const runSieveRulesOnInbox = React.useCallback(
    (forceReset = false) => {
      if (typeof window === 'undefined') return;
      if (forceReset) {
        appliedSieveKeysRef.current.clear();
      }
      let userRules: any[] = [];
      try {
        const rRaw = localStorage.getItem('revletmail_sieve_rules');
        if (rRaw) userRules = JSON.parse(rRaw);
      } catch {
        return;
      }
      if (!Array.isArray(userRules) || userRules.length === 0) return;

      const activeRules = userRules.filter((r) => r && r.is_active && (r.conditionValue || '').trim());
      if (activeRules.length === 0) return;

      const matchValue = (candidates: string[], operator: string, target: string) => {
        const needle = target.trim().toLowerCase();
        if (!needle) return false;
        return candidates.some((raw) => {
          const hay = (raw || '').trim().toLowerCase();
          if (!hay) return false;
          if (operator === 'is') return hay === needle;
          if (operator === 'starts_with') return hay.startsWith(needle);
          return hay.includes(needle);
        });
      };

      const inboxEmails = activeMailboxEmails.filter((e) => e.folder === 'inbox');
      for (const email of inboxEmails) {
        for (const rule of activeRules) {
          const execKey = `${email.id}::${rule.id}::${rule.action}::${rule.actionTarget || ''}`;
          if (appliedSieveKeysRef.current.has(execKey)) continue;

          let candidates: string[] = [];
          if (rule.conditionField === 'from') {
            candidates = [email.from?.email || '', email.from?.name || ''];
          } else if (rule.conditionField === 'subject') {
            candidates = [email.subject || ''];
          } else if (rule.conditionField === 'to') {
            candidates = [
              email.deliveredTo || '',
              ...(email.to || []).flatMap((t) => [t.email || '', t.name || '']),
              ...(email.cc || []).flatMap((c) => [c.email || '', c.name || '']),
            ];
          } else if (rule.conditionField === 'body') {
            candidates = [searchableTextById.get(email.id) || email.bodyText || email.snippet || ''];
          }

          if (!matchValue(candidates, rule.conditionOperator, rule.conditionValue)) {
            continue;
          }

          appliedSieveKeysRef.current.add(execKey);

          if (rule.action === 'apply_folder' && rule.actionTarget && rule.actionTarget !== 'inbox') {
            moveEmailToFolder(email.id, rule.actionTarget as JmapFolderRole);
          } else if (rule.action === 'star' && !email.isFlagged) {
            toggleEmailStar(email.id);
          } else if (rule.action === 'mark_read' && email.isUnread) {
            toggleEmailRead(email.id, true);
          }
        }
      }
    },
    [activeMailboxEmails, searchableTextById, moveEmailToFolder, toggleEmailStar, toggleEmailRead]
  );

  useEffect(() => {
    runSieveRulesOnInbox(false);
  }, [runSieveRulesOnInbox, settingsVersion]);

  useEffect(() => {
    const handleRunNow = () => runSieveRulesOnInbox(true);
    window.addEventListener('revlet_sieve_run_now', handleRunNow);
    return () => window.removeEventListener('revlet_sieve_run_now', handleRunNow);
  }, [runSieveRulesOnInbox]);

  const activeThreadIds = useMemo(() => {
    if (activeThreadEmails.length > 0) return activeThreadEmails.map((m) => m.id);
    return selectedEmail ? [selectedEmail.id] : [];
  }, [activeThreadEmails, selectedEmail]);

  const starredThreadIds = useMemo(() => {
    const set = new Set<string>();
    for (const m of activeMailboxEmails) {
      if (m.threadId && m.isFlagged && m.folder !== 'trash' && m.folder !== 'spam') {
        set.add(m.threadId);
      }
    }
    return set;
  }, [activeMailboxEmails]);

  const unreadThreadIds = useMemo(() => {
    const set = new Set<string>();
    for (const m of activeMailboxEmails) {
      if (m.threadId && m.isUnread && m.folder !== 'trash') {
        set.add(m.threadId);
      }
    }
    return set;
  }, [activeMailboxEmails]);

  const isThreadStarred = useMemo(
    () => activeThreadEmails.some((m) => m.isFlagged) || Boolean(selectedEmail?.isFlagged),
    [activeThreadEmails, selectedEmail]
  );

  const isThreadUnread = useMemo(
    () => activeThreadEmails.some((m) => m.isUnread) || Boolean(selectedEmail?.isUnread),
    [activeThreadEmails, selectedEmail]
  );

  const handleThreadStarToggle = () => {
    if (!selectedEmail) return;
    if (isThreadStarred) {
      const starredIds = activeThreadEmails.filter((m) => m.isFlagged).map((m) => m.id);
      const targetIds = starredIds.length > 0 ? starredIds : [selectedEmail.id];
      if (targetIds.length > 1) {
        batchActionEmails(targetIds, 'unstar');
      } else {
        toggleEmailStar(targetIds[0], false);
      }
      toast({
        title: 'Removed from starred',
        action: (
          <button
            type="button"
            onClick={() => {
              if (targetIds.length > 1) batchActionEmails(targetIds, 'star');
              else toggleEmailStar(targetIds[0], true);
              toast({ title: 'Action undone' });
            }}
            className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
          >
            Undo
          </button>
        ),
      });
    } else {
      const target = latestThreadMessage || selectedEmail;
      toggleEmailStar(target.id, true);
      toast({ title: 'Starred conversation' });
    }
  };

  const handleThreadReadToggle = () => {
    if (activeThreadIds.length === 0) return;
    const targetIds = [...activeThreadIds];
    if (isThreadUnread) {
      const previouslyUnreadIds = activeThreadEmails.filter((m) => m.isUnread).map((m) => m.id);
      batchActionEmails(targetIds, 'read');
      toast({
        title: 'Marked conversation as read',
        action: (
          <button
            type="button"
            onClick={() => {
              batchActionEmails(previouslyUnreadIds.length > 0 ? previouslyUnreadIds : targetIds, 'unread');
              toast({ title: 'Action undone' });
            }}
            className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
          >
            Undo
          </button>
        ),
      });
    } else {
      batchActionEmails(targetIds, 'unread');
      setSelectedEmailId(null);
      toast({
        title: 'Marked conversation as unread',
        action: (
          <button
            type="button"
            onClick={() => {
              batchActionEmails(targetIds, 'read');
              toast({ title: 'Action undone' });
            }}
            className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
          >
            Undo
          </button>
        ),
      });
    }
  };

  const isSenderBlocked = (senderEmail?: string | null) => {
    const clean = (senderEmail || '').trim().toLowerCase();
    if (!clean) return false;
    return (userSettings?.blockedSenders || []).some((s) => s.toLowerCase() === clean);
  };

  const handleBlockSender = async (senderEmail?: string | null) => {
    const clean = (senderEmail || '').trim().toLowerCase();
    if (!clean || !clean.includes('@')) return;
    const prevBlocked = userSettings?.blockedSenders || [];
    const nextBlocked = prevBlocked.includes(clean) ? prevBlocked : [...prevBlocked, clean];
    await updateUserSettings({ blockedSenders: nextBlocked });

    const idsToSpam = activeMailboxEmails
      .filter(
        (e) =>
          e.from.email.toLowerCase() === clean &&
          e.folder !== 'spam' &&
          e.folder !== 'trash'
      )
      .map((e) => e.id);

    if (idsToSpam.length > 0) {
      await batchActionEmails(idsToSpam, 'spam');
      if (activeFolder !== 'spam') {
        setSelectedEmailId(null);
      }
    }

    toast({
      title: `Blocked ${clean}`,
      description: 'Future messages from this sender will go to Spam.',
      action: (
        <button
          type="button"
          onClick={() => {
            void (async () => {
              await updateUserSettings({
                blockedSenders: (userSettings?.blockedSenders || []).filter((s) => s !== clean),
              });
              if (idsToSpam.length > 0) {
                await batchActionEmails(idsToSpam, 'inbox');
              }
              toast({ title: `Unblocked ${clean}` });
            })();
          }}
          className="px-2.5 py-1 rounded bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
        >
          Undo
        </button>
      ),
    });
  };

  const handleUnblockSender = async (senderEmail?: string | null) => {
    const clean = (senderEmail || '').trim().toLowerCase();
    if (!clean) return;
    const nextBlocked = (userSettings?.blockedSenders || []).filter(
      (s) => s.toLowerCase() !== clean
    );
    await updateUserSettings({ blockedSenders: nextBlocked });
    toast({
      title: `Unblocked ${clean}`,
      description: 'Future messages from this sender will arrive in your Inbox.',
    });
  };

  const handleThreadMove = async (targetFolder: JmapFolderRole, successTitle: string) => {
    if (isReadOnlySharedView) {
      toast({
        title: 'Read-only access',
        description: 'You have Read Only access to this shared mailbox and cannot move or delete messages.',
        variant: 'destructive',
      });
      return;
    }
    if (activeThreadIds.length === 0) return;
    const movedIds = [...activeThreadIds];
    const previousFolder = selectedEmail?.folder || activeFolder;
    if (targetFolder === 'archive') {
      await batchActionEmails(movedIds, 'archive');
    } else if (targetFolder === 'trash') {
      await batchActionEmails(movedIds, 'delete');
    } else if (targetFolder === 'inbox') {
      await batchActionEmails(movedIds, 'inbox');
    } else if (targetFolder === 'spam') {
      await batchActionEmails(movedIds, 'spam');
    } else {
      await Promise.all(movedIds.map((id) => moveEmailToFolder(id, targetFolder)));
    }
    if (activeFolder !== targetFolder) {
      setSelectedEmailId(null);
    }
    if (
      (targetFolder === 'trash' ||
        targetFolder === 'archive' ||
        targetFolder === 'spam' ||
        (previousFolder === 'spam' && targetFolder === 'inbox') ||
        (previousFolder === 'trash' && targetFolder === 'inbox')) &&
      previousFolder !== 'drafts' &&
      previousFolder !== targetFolder
    ) {
      toast({
        title: successTitle,
        action: (
          <button
            type="button"
            onClick={() => {
              const restoreFolder: JmapFolderRole =
                previousFolder === 'starred' || previousFolder === 'snoozed'
                  ? 'inbox'
                  : (previousFolder as JmapFolderRole);
              if (restoreFolder === 'inbox') {
                batchActionEmails(movedIds, 'inbox');
              } else {
                movedIds.forEach((id) => moveEmailToFolder(id, restoreFolder));
              }
              toast({ title: 'Action undone' });
            }}
            className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
          >
            Undo
          </button>
        ),
      });
    } else {
      toast({ title: successTitle });
    }
  };

  const handleThreadSnooze = (target: SnoozePreset | Date) => {
    if (activeThreadIds.length === 0) return;
    const d = resolveSnoozeTarget(target);
    if (!d) return;
    const ids = [...activeThreadIds];
    batchSnoozeEmails(ids, d);
    setSelectedEmailId(null);
    showSnoozeToast(ids, d, 'Conversation snoozed');
  };

  const handleThreadUnsnooze = () => {
    if (activeThreadIds.length === 0) return;
    const ids = [...activeThreadIds];
    unsnoozeEmails(ids);
    if (activeFolder === 'snoozed') {
      setSelectedEmailId(null);
    }
    toast({
      title: 'Moved back to Inbox',
      description: 'Conversation unsnoozed.',
    });
  };

  const handleThreadDestroy = async () => {
    if (activeThreadIds.length === 0) return;
    await permanentlyDeleteEmails(activeThreadIds);
    setSelectedEmailId(null);
    toast({
      title:
        activeThreadIds.length > 1
          ? `Permanently deleted ${activeThreadIds.length} messages`
          : 'Message permanently deleted',
    });
  };

  useEffect(() => {
    if (!selectedEmail) {
      setExpandedThreadIds(new Set());
      return;
    }
    const latestId =
      activeThreadEmails.length > 0
        ? activeThreadEmails[activeThreadEmails.length - 1].id
        : selectedEmail.id;
    setExpandedThreadIds(new Set([selectedEmail.id, latestId]));
  }, [selectedEmail?.id, activeThreadEmails.length]);

  const startIdx = filteredEmails.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(safePage * pageSize, filteredEmails.length);
  const folderTitle =
    activeFolder === 'inbox'
      ? 'Inbox'
      : activeFolder === 'starred'
      ? 'Starred'
      : activeFolder === 'sent'
      ? 'Sent'
      : activeFolder === 'drafts'
      ? 'Drafts'
      : activeFolder === 'archive'
      ? 'Archive'
      : activeFolder === 'spam'
      ? 'Spam'
      : activeFolder === 'trash'
      ? 'Trash'
      : activeFolder;

  const formatChatListDate = (dateInput: string | Date | number): string => {
    if (!dateInput) return '';
    const date = new Date(dateInput);
    if (isNaN(date.getTime())) return '';

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const itemDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const diffDays = Math.round((today.getTime() - itemDate.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) {
      return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
    }
    if (diffDays === 1) {
      return 'Yesterday';
    }
    if (diffDays > 1 && diffDays < 7) {
      return date.toLocaleDateString([], { weekday: 'short' });
    }
    if (date.getFullYear() === now.getFullYear()) {
      return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
    return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const formatFullDate = (dateInput: string | Date | number): string => {
    if (!dateInput) return '';
    const date = new Date(dateInput);
    if (isNaN(date.getTime())) return '';

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = months[date.getMonth()];
    const day = date.getDate();
    const year = date.getFullYear();

    let hours = date.getHours();
    const minutes = date.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;

    return `${month} ${day}, ${year} ${hours}:${minutes} ${ampm}`;
  };

  const handleBatch = (
    action:
      | 'archive'
      | 'delete'
      | 'read'
      | 'unread'
      | 'star'
      | 'unstar'
      | 'spam'
      | 'inbox'
      | 'not_spam'
      | 'destroy'
  ) => {
    const selectedIds = Array.from(checkedIds);
    if (!selectedIds.length) return;

    // In conversation view, expand checked representative IDs to all messages in their thread
    const ids = (() => {
      if (userSettings?.conversationView === false) return selectedIds;
      const expanded = new Set<string>(selectedIds);
      const selectedThreadIds = new Set(
        activeMailboxEmails
          .filter((e) => expanded.has(e.id) && e.threadId)
          .map((e) => e.threadId as string)
      );
      if (selectedThreadIds.size > 0) {
        for (const m of activeMailboxEmails) {
          if (!m.threadId || !selectedThreadIds.has(m.threadId)) continue;
          if (activeFolder === 'trash' && m.folder !== 'trash') continue;
          if (activeFolder === 'spam' && m.folder !== 'spam') continue;
          if (activeFolder !== 'trash' && activeFolder !== 'spam' && (m.folder === 'trash' || m.folder === 'spam')) continue;
          expanded.add(m.id);
        }
      }
      return Array.from(expanded);
    })();

    if (action === 'destroy' || (action === 'delete' && activeFolder === 'trash')) {
      permanentlyDeleteEmails(ids);
      toast({
        title: `Permanently deleted ${ids.length} message${ids.length === 1 ? '' : 's'}`,
      });
    } else if (action === 'delete' && activeFolder === 'drafts') {
      permanentlyDeleteEmails(ids);
      toast({
        title: `Discarded ${ids.length} draft${ids.length === 1 ? '' : 's'}`,
      });
    } else if (action === 'archive') {
      batchActionEmails(ids, 'archive');
      toast({
        title: `Archived ${ids.length} message${ids.length === 1 ? '' : 's'}`,
        action: (
          <button
            type="button"
            onClick={() => {
              batchActionEmails(ids, 'inbox');
              toast({ title: 'Restored to inbox' });
            }}
            className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
          >
            Undo
          </button>
        ),
      });
    } else if (action === 'delete') {
      batchActionEmails(ids, 'delete');
      toast({
        title: `Moved ${ids.length} message${ids.length === 1 ? '' : 's'} to trash`,
        action: (
          <button
            type="button"
            onClick={() => {
              batchActionEmails(ids, 'inbox');
              toast({ title: 'Restored to inbox' });
            }}
            className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
          >
            Undo
          </button>
        ),
      });
    } else if (action === 'not_spam') {
      batchActionEmails(ids, 'inbox');
      toast({
        title: `Marked ${ids.length} message${ids.length === 1 ? '' : 's'} as not spam`,
        action: (
          <button
            type="button"
            onClick={() => {
              batchActionEmails(ids, 'spam');
              toast({ title: 'Action undone' });
            }}
            className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
          >
            Undo
          </button>
        ),
      });
    } else if (action === 'inbox') {
      const wasTrash = activeFolder === 'trash';
      batchActionEmails(ids, 'inbox');
      toast({
        title: wasTrash
          ? `Restored ${ids.length} message${ids.length === 1 ? '' : 's'} to inbox`
          : `Moved ${ids.length} message${ids.length === 1 ? '' : 's'} to inbox`,
        ...(wasTrash
          ? {
              action: (
                <button
                  type="button"
                  onClick={() => {
                    batchActionEmails(ids, 'delete');
                    toast({ title: 'Action undone' });
                  }}
                  className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
                >
                  Undo
                </button>
              ),
            }
          : {}),
      });
    } else if (action === 'spam') {
      batchActionEmails(ids, 'spam');
      toast({
        title: `Reported ${ids.length} message${ids.length === 1 ? '' : 's'} as spam`,
        action: (
          <button
            type="button"
            onClick={() => {
              batchActionEmails(ids, 'inbox');
              toast({ title: 'Moved back to inbox' });
            }}
            className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
          >
            Undo
          </button>
        ),
      });
    } else if (action === 'read' || action === 'unread') {
      const selectedThreadIds = new Set(
        ids
          .map((id) => activeMailboxEmails.find((e) => e.id === id)?.threadId)
          .filter((tid): tid is string => Boolean(tid))
      );
      const threadMsgIds = Array.from(
        new Set([
          ...ids,
          ...activeMailboxEmails
            .filter((e) => e.threadId && selectedThreadIds.has(e.threadId))
            .map((e) => e.id),
        ])
      );
      const undoTargetIds =
        action === 'read'
          ? activeMailboxEmails
              .filter((e) => threadMsgIds.includes(e.id) && e.isUnread)
              .map((e) => e.id)
          : threadMsgIds;
      batchActionEmails(threadMsgIds, action);
      toast({
        title:
          action === 'read'
            ? `Marked ${ids.length} conversation${ids.length === 1 ? '' : 's'} as read`
            : `Marked ${ids.length} conversation${ids.length === 1 ? '' : 's'} as unread`,
        action: (
          <button
            type="button"
            onClick={() => {
              batchActionEmails(
                undoTargetIds.length > 0 ? undoTargetIds : threadMsgIds,
                action === 'read' ? 'unread' : 'read'
              );
              toast({ title: 'Action undone' });
            }}
            className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
          >
            Undo
          </button>
        ),
      });
    } else if (action === 'star' || action === 'unstar') {
      const selectedThreadIds = new Set(
        ids
          .map((id) => activeMailboxEmails.find((e) => e.id === id)?.threadId)
          .filter((tid): tid is string => Boolean(tid))
      );
      const targetIds =
        action === 'unstar'
          ? Array.from(
              new Set([
                ...ids,
                ...activeMailboxEmails
                  .filter((e) => e.isFlagged && e.threadId && selectedThreadIds.has(e.threadId))
                  .map((e) => e.id),
              ])
            )
          : ids;
      batchActionEmails(targetIds, action);
      toast({
        title:
          action === 'star'
            ? `Starred ${ids.length} conversation${ids.length === 1 ? '' : 's'}`
            : `Removed star from ${ids.length} conversation${ids.length === 1 ? '' : 's'}`,
        action: (
          <button
            type="button"
            onClick={() => {
              batchActionEmails(targetIds, action === 'star' ? 'unstar' : 'star');
              toast({ title: 'Action undone' });
            }}
            className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
          >
            Undo
          </button>
        ),
      });
    } else {
      batchActionEmails(ids, action);
      toast({
        title: `Updated ${ids.length} message${ids.length === 1 ? '' : 's'}`,
      });
    }
    setCheckedIds(new Set());
  };

  const escapeHtml = (text: string): string => {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  };

  const formatRecipientList = (list?: { name?: string; email: string }[], fallback?: string) => {
    if (!list || list.length === 0) return fallback || '';
    return list
      .map((a) =>
        a.name && a.name.toLowerCase() !== a.email.toLowerCase()
          ? `${a.name} <${a.email}>`
          : a.email
      )
      .join(', ');
  };

  const prepareEmailHtmlForExport = (
    rawHtml: string,
    scopeId: string
  ): { styles: string; bodyHtml: string } => {
    const sanitizedBody = sanitizeEmailHtml(rawHtml, { resolveBlockedImages: true });
    return {
      styles: '',
      bodyHtml: `<div id="${scopeId}"><div class="email-root">${sanitizedBody}</div></div>`,
    };
  };

  const buildExportHtmlDocument = (messages: JmapEmail[], title: string) => {
    const collectedStyles: string[] = [];
    const blocks = messages
      .map((msg, idx) => {
        const toText = formatRecipientList(msg.to, msg.deliveredTo);
        const ccText = formatRecipientList(msg.cc);
        let bodyMarkup: string;
        if (msg.bodyHtml && msg.bodyHtml.trim()) {
          const prepared = prepareEmailHtmlForExport(
            msg.bodyHtml,
            `revlet-export-msg-${idx}`
          );
          if (prepared.styles) {
            collectedStyles.push(prepared.styles);
          }
          bodyMarkup = prepared.bodyHtml;
        } else {
          bodyMarkup = `<pre style="white-space: pre-wrap; font-family: inherit; margin: 0;">${escapeHtml(
            msg.bodyText || msg.snippet || ''
          )}</pre>`;
        }
        const attMarkup =
          msg.attachments && msg.attachments.length > 0
            ? `<div class="attachments"><strong>Attachments (${msg.attachments.length}):</strong> ${msg.attachments
                .map((att) => `${escapeHtml(att.name)} (${Math.max(1, Math.round(att.size / 1024))} KB)`)
                .join(', ')}</div>`
            : '';

        return `
        <article class="message ${idx > 0 ? 'message-reply' : ''}">
          <div class="meta">
            <div class="meta-row"><span class="meta-label">From:</span> ${escapeHtml(
              msg.from.name ? `${msg.from.name} <${msg.from.email}>` : msg.from.email
            )}</div>
            <div class="meta-row"><span class="meta-label">To:</span> ${escapeHtml(toText)}</div>
            ${
              ccText
                ? `<div class="meta-row"><span class="meta-label">Cc:</span> ${escapeHtml(ccText)}</div>`
                : ''
            }
            <div class="meta-row"><span class="meta-label">Date:</span> ${escapeHtml(
              new Date(msg.receivedAt).toLocaleString()
            )}</div>
          </div>
          <div class="body-content">${bodyMarkup}</div>
          ${attMarkup}
        </article>`;
      })
      .join('\n');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(title)}</title>
  <style>
    @media print {
      body { margin: 0; padding: 10mm; font-size: 11pt; }
      @page { margin: 12mm; }
      .meta, .attachments { break-inside: avoid; }
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      max-width: 820px;
      margin: 28px auto;
      padding: 0 24px 40px 24px;
      line-height: 1.6;
      color: #0f172a;
      background: #ffffff;
    }
    .doc-header {
      border-bottom: 2px solid #e2e8f0;
      padding-bottom: 14px;
      margin-bottom: 20px;
    }
    .subject {
      font-size: 20px;
      font-weight: 700;
      margin: 0 0 4px 0;
      color: #020617;
    }
    .thread-count {
      font-size: 12px;
      color: #64748b;
    }
    .message {
      padding: 16px 0;
    }
    .message-reply {
      border-top: 1px solid #e2e8f0;
      margin-top: 8px;
    }
    .meta {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 14px;
      margin-bottom: 14px;
    }
    .meta-row {
      font-size: 12px;
      color: #475569;
      margin-bottom: 3px;
      word-break: break-word;
    }
    .meta-row:last-child { margin-bottom: 0; }
    .meta-label {
      font-weight: 600;
      color: #0f172a;
      display: inline-block;
      min-width: 48px;
    }
    .body-content {
      font-size: 14px;
      color: #0f172a;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .body-content .email-root {
      overflow-x: hidden;
    }
    .body-content img {
      max-width: 100% !important;
      height: auto !important;
    }
    .body-content table {
      max-width: 100% !important;
    }
    .body-content a {
      color: #2563eb;
      text-decoration: underline;
    }
    .body-content .email-header a,
    .body-content .email-header a:link,
    .body-content .email-header a:visited {
      color: #ffffff !important;
      text-decoration: none !important;
    }
    .body-content ul, .body-content ol {
      padding-left: 24px;
    }
    .body-content pre, .body-content code {
      white-space: pre-wrap;
      word-break: break-word;
    }
    .body-content blockquote {
      margin: 8px 0 0 0;
      padding-left: 12px;
      border-left: 2px solid #cbd5e1;
      color: #475569;
    }
    .attachments {
      margin-top: 12px;
      padding: 8px 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      font-size: 12px;
      color: #334155;
    }
  </style>
  ${collectedStyles.length ? `<style>${collectedStyles.join('\n')}</style>` : ''}
</head>
<body>
  <div class="doc-header">
    <h1 class="subject">${escapeHtml(title)}</h1>
    <div class="thread-count">RevletMail &middot; ${messages.length} ${
      messages.length === 1 ? 'message' : 'messages'
    }</div>
  </div>
  ${blocks}
</body>
</html>`;
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const sanitizeFilename = (subject?: string) =>
    (subject || 'message')
      .replace(/[^a-zA-Z0-9_\-\s]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'message';

  const downloadMessageAsHtml = (email: JmapEmail) => {
    const safeSubject = sanitizeFilename(email.subject);
    const threadMessages =
      activeThreadEmails.length > 1 && activeThreadEmails.some((m) => m.id === email.id)
        ? activeThreadEmails
        : [email];
    const htmlContent = buildExportHtmlDocument(
      threadMessages,
      email.subject || '(No Subject)'
    );
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    triggerBlobDownload(blob, `${safeSubject}.html`);
    toast({ title: 'Message downloaded', description: `${safeSubject}.html` });
  };

  const downloadMessageAsEml = async (email: JmapEmail) => {
    const safeSubject = sanitizeFilename(email.subject);
    if (email.blobId) {
      try {
        const res = await fetch(
          `/api/mail/raw?blobId=${encodeURIComponent(email.blobId)}&download=1&name=${encodeURIComponent(safeSubject)}`
        );
        if (res.ok) {
          const blob = await res.blob();
          triggerBlobDownload(blob, `${safeSubject}.eml`);
          toast({ title: 'Original message downloaded', description: `${safeSubject}.eml` });
          return;
        }
      } catch {
        // Fallback to synthesized EML below
      }
    }
    const boundary = `----=_RevletMail_${Date.now()}`;
    const toHeader = formatRecipientList(email.to, email.deliveredTo);
    const ccHeader = formatRecipientList(email.cc);
    const fromHeader = email.from.name
      ? `"${email.from.name.replace(/"/g, '\\"')}" <${email.from.email}>`
      : `<${email.from.email}>`;
    const dateHeader = new Date(email.receivedAt).toUTCString();
    const messageIdHeader = email.headers?.messageId
      ? `<${email.headers.messageId.replace(/^<|>$/g, '')}>`
      : `<${email.id}@revlet.me>`;

    const headers = [
      `MIME-Version: 1.0`,
      `Date: ${dateHeader}`,
      `Message-ID: ${messageIdHeader}`,
      ...(email.headers?.inReplyTo?.length
        ? [`In-Reply-To: ${email.headers.inReplyTo.map((id) => `<${id.replace(/^<|>$/g, '')}>`).join(' ')}`]
        : []),
      ...(email.headers?.references?.length
        ? [`References: ${email.headers.references.map((id) => `<${id.replace(/^<|>$/g, '')}>`).join(' ')}`]
        : []),
      `Subject: ${email.subject || '(No Subject)'}`,
      `From: ${fromHeader}`,
      `To: ${toHeader}`,
      ...(ccHeader ? [`Cc: ${ccHeader}`] : []),
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ];

    const plainBody = email.bodyText || email.snippet || '';
    const htmlBody =
      email.bodyHtml ||
      `<html><body><pre style="white-space:pre-wrap;font-family:sans-serif;">${escapeHtml(plainBody)}</pre></body></html>`;

    const emlContent = [
      ...headers,
      '',
      `--${boundary}`,
      `Content-Type: text/plain; charset="UTF-8"`,
      `Content-Transfer-Encoding: 8bit`,
      '',
      plainBody,
      '',
      `--${boundary}`,
      `Content-Type: text/html; charset="UTF-8"`,
      `Content-Transfer-Encoding: 8bit`,
      '',
      htmlBody,
      '',
      `--${boundary}--`,
      '',
    ].join('\r\n');

    const blob = new Blob([emlContent], { type: 'message/rfc822;charset=utf-8' });
    triggerBlobDownload(blob, `${safeSubject}.eml`);
    toast({ title: 'Original message downloaded', description: `${safeSubject}.eml` });
  };

  const saveMessageAsPdf = (email: JmapEmail) => {
    const threadMessages =
      activeThreadEmails.length > 1 && activeThreadEmails.some((m) => m.id === email.id)
        ? activeThreadEmails
        : [email];
    const htmlContent = buildExportHtmlDocument(
      threadMessages,
      email.subject || '(No Subject)'
    );

    const existingFrame = document.getElementById('revlet-print-frame');
    if (existingFrame) existingFrame.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'revlet-print-frame';
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('sandbox', 'allow-same-origin allow-modals');
    iframe.style.position = 'fixed';
    iframe.style.left = '-10000px';
    iframe.style.top = '0';
    iframe.style.width = '820px';
    iframe.style.height = '1000px';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    const cleanup = () => {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1000);
    };

    let printed = false;
    const waitForAssetsAndPrint = async () => {
      if (printed) return;
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      const win = iframe.contentWindow;
      if (!doc || !win) {
        cleanup();
        toast({
          title: 'Unable to print',
          description: 'Could not initialize print frame in this browser.',
          variant: 'destructive',
        });
        return;
      }

      win.addEventListener('afterprint', cleanup, { once: true });

      try {
        const images = Array.from(doc.images || []);
        const imagePromises = images.map((img) => {
          if (img.complete) {
            return typeof img.decode === 'function'
              ? img.decode().catch(() => undefined)
              : Promise.resolve();
          }
          return new Promise<void>((resolve) => {
            const done = () => {
              img.removeEventListener('load', done);
              img.removeEventListener('error', done);
              if (typeof img.decode === 'function') {
                img.decode().catch(() => undefined).finally(resolve);
              } else {
                resolve();
              }
            };
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
          });
        });

        const fontsReady =
          doc.fonts && typeof doc.fonts.ready?.then === 'function'
            ? doc.fonts.ready.catch(() => undefined)
            : Promise.resolve();

        await Promise.race([
          Promise.all([...imagePromises, fontsReady]),
          new Promise<void>((resolve) => setTimeout(resolve, 4500)),
        ]);

        await new Promise<void>((resolve) => {
          win.requestAnimationFrame(() => setTimeout(resolve, 50));
        });

        if (printed) return;
        printed = true;
        win.focus();
        win.print();
      } catch {
        cleanup();
      }
    };

    iframe.addEventListener('load', () => void waitForAssetsAndPrint(), { once: true });
    iframe.srcdoc = htmlContent;
    document.body.appendChild(iframe);
    setTimeout(() => void waitForAssetsAndPrint(), 500);
  };

  // User display name & org display name from database
  const userDisplayName =
    currentUser?.displayName ||
    (currentUser?.firstName
      ? `${currentUser.firstName} ${currentUser?.lastName || ''}`.trim()
      : activeMailbox?.display_name || 'User');
  const orgDisplayName = currentUser?.orgName || activeOrg?.name || 'Revlet';
  const userPrimaryEmail =
    currentUser?.email || activeMailbox?.primary_email || 'hello@shivamyadav.com.np';

  const renderSidebarNav = (isMobileDrawer: boolean = false) => {
    return (
      <div className="flex flex-col h-full bg-slate-50 select-none">
        {/* Brand Lockup */}
        <div className="px-5 pt-5 pb-4 shrink-0 flex items-center justify-between">
          <div className="inline-flex items-center gap-2.5">
            <img src="/brand/revletmail-mark.svg" alt="RevletMail" className="w-6 h-6 shrink-0" />
            <span className="font-bold text-[18px] tracking-tight text-slate-950 font-headline">
              Revlet<span className="font-medium text-zinc-500">Mail</span>
            </span>
          </div>
          {isMobileDrawer && (
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
              title="Close drawer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Compose Action */}
        <div className={cn("shrink-0", isMobileDrawer ? "px-4 pb-4 pt-1" : "px-3 pb-3.5")}>
          <button
            type="button"
            onClick={() => {
              openComposeNew(selectedAliasFilter || undefined);
              if (isMobileDrawer) setIsMobileDrawerOpen(false);
            }}
            className={cn(
              "w-full flex items-center justify-start gap-2.5 bg-zinc-950 hover:bg-zinc-800 active:bg-zinc-900 text-white font-medium shadow-xs hover:shadow transition-all tracking-tight group",
              isMobileDrawer
                ? "px-4 h-11 rounded-xl text-sm font-semibold"
                : "px-3 h-9 rounded-lg text-xs"
            )}
          >
            <Plus className={cn("stroke-[2.25] text-white/90 group-hover:text-white transition-colors", isMobileDrawer ? "w-5 h-5" : "w-4 h-4")} />
            <span>Compose</span>
          </button>
        </div>

        {/* Scrollable Folders & Navigation */}
        <nav className="flex-1 min-h-0 overflow-y-auto px-3 custom-scrollbar space-y-0.5">
          {(
            [
              { id: 'inbox', label: 'Inbox', icon: Inbox, count: folderCounts.inboxUnread },
              { id: 'starred', label: 'Starred', icon: Star, count: folderCounts.starredCount },
              { id: 'snoozed', label: 'Snoozed', icon: Clock, count: folderCounts.snoozedCount },
              { id: 'sent', label: 'Sent', icon: Send, count: 0 },
              { id: 'drafts', label: 'Drafts', icon: FileEdit, count: folderCounts.draftsCount },
              { id: 'archive', label: 'Archive', icon: Archive, count: 0 },
              { id: 'spam', label: 'Spam', icon: AlertOctagon, count: folderCounts.spamCount },
              { id: 'trash', label: 'Trash', icon: Trash2, count: folderCounts.trashCount },
            ] as const
          ).map((folder) => {
            const isActive = activeFolder === folder.id && !selectedAliasFilter;
            const showBadge = folder.id !== 'sent' && folder.count > 0;

            return (
              <button
                key={folder.id}
                type="button"
                onDragOver={(e) => {
                  if (folder.id === 'drafts') return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverFolder !== folder.id) setDragOverFolder(folder.id);
                }}
                onDragLeave={() => {
                  if (dragOverFolder === folder.id) setDragOverFolder(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverFolder(null);
                  const droppedId = e.dataTransfer.getData('text/plain');
                  if (!droppedId) return;
                  if (folder.id === 'starred') {
                    toggleEmailStar(droppedId);
                    toast({ title: 'Message starred' });
                  } else if (folder.id !== 'drafts') {
                    moveEmailToFolder(droppedId, folder.id);
                    toast({ title: `Moved to ${folder.label}` });
                  }
                }}
                onClick={() => {
                  setSelectedAliasFilter(null);
                  setSelectedEmailId(null);
                  setActiveFolder(folder.id);
                  router.push(`/mail/${folder.id}`);
                  if (isMobileDrawer) setIsMobileDrawerOpen(false);
                }}
                className={cn(
                  "w-full flex items-center justify-between px-2.5 h-[34px] rounded-lg text-xs transition-colors group",
                  dragOverFolder === folder.id
                    ? "bg-zinc-100 text-zinc-950 border border-zinc-300 font-semibold"
                    : isActive
                    ? "bg-white text-slate-950 font-semibold border border-slate-200 shadow-xs"
                    : "text-slate-700 hover:bg-slate-100 hover:text-slate-950 font-medium"
                )}
              >
                <div className="flex items-center gap-2.5 truncate">
                  <folder.icon
                    className={cn(
                      "w-4 h-4 shrink-0 transition-colors",
                      isActive ? "text-slate-950 stroke-[2]" : "text-slate-500 group-hover:text-slate-700"
                    )}
                  />
                  <span className="truncate">{folder.label}</span>
                </div>

                {showBadge && (
                  <span
                    className={cn(
                      "text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded font-semibold transition-colors",
                      isActive
                        ? "bg-slate-100 text-slate-800"
                        : "text-slate-600 bg-slate-200/80"
                    )}
                  >
                    {folder.count}
                  </span>
                )}
              </button>
            );
          })}

          {/* Aliases Section with Expand / Collapse */}
          {activeMailboxAliases.length > 0 && (
            <div className="pt-3 border-t border-slate-200 mt-2 space-y-0.5">
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setIsAliasesExpanded(!isAliasesExpanded)}
                  className="flex items-center gap-1.5 text-slate-500 hover:text-slate-800 transition-colors uppercase tracking-wider"
                  title={isAliasesExpanded ? 'Collapse aliases' : 'Expand aliases'}
                >
                  <ChevronRight
                    className={cn(
                      "w-3.5 h-3.5 transition-transform duration-150",
                      isAliasesExpanded && "rotate-90"
                    )}
                  />
                  <span>Aliases ({activeMailboxAliases.length})</span>
                </button>
              </div>
              {isAliasesExpanded &&
                activeMailboxAliases.map((alias) => {
                  const cleanAliasEmail = normalizeAddress(alias.alias_email);
                  const isSelected = selectedAliasFilter?.toLowerCase() === cleanAliasEmail;
                  const unreadCount = activeMailboxEmails.filter(
                    (e) =>
                      e.isUnread &&
                      ((e.deliveredTo || '').trim().toLowerCase() === cleanAliasEmail ||
                        e.to?.some((t) => (t.email || '').trim().toLowerCase() === cleanAliasEmail) ||
                        e.cc?.some((c) => (c.email || '').trim().toLowerCase() === cleanAliasEmail)) &&
                      e.folder !== 'trash' &&
                      e.folder !== 'spam' &&
                      e.folder !== 'drafts' &&
                      e.folder !== 'sent'
                  ).length;

                  return (
                    <button
                      key={alias.id}
                      type="button"
                      onClick={() => {
                        setActiveFolder('inbox');
                        setSelectedAliasFilter(isSelected ? null : cleanAliasEmail);
                        setSelectedEmailId(null);
                        if (isMobileDrawer) setIsMobileDrawerOpen(false);
                      }}
                      className={cn(
                        "w-full flex items-center justify-between px-2.5 h-[34px] rounded-lg text-xs transition-colors group",
                        isSelected
                          ? "bg-white text-slate-900 font-semibold border border-slate-200 shadow-xs"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-normal"
                      )}
                    >
                      <div className="flex items-center gap-2.5 truncate">
                        <AtSign
                          className={cn(
                            "w-4 h-4 shrink-0 transition-colors",
                            isSelected ? "text-slate-900" : "text-slate-400 group-hover:text-slate-600"
                          )}
                        />
                        <span className="font-mono text-[11px] truncate" title={cleanAliasEmail}>
                          {cleanAliasEmail}
                        </span>
                      </div>
                      {unreadCount > 0 && (
                        <span className="text-[10px] font-mono font-bold tabular-nums text-slate-800 bg-slate-200/80 px-1.5 py-0.5 rounded">
                          {unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          )}

          {/* Groups Section with Expand / Collapse */}
          {activeMailboxGroups.length > 0 && (
            <div className="pt-3 border-t border-slate-200 mt-2 space-y-0.5">
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setIsGroupsExpanded(!isGroupsExpanded)}
                  className="flex items-center gap-1.5 text-slate-500 hover:text-slate-800 transition-colors uppercase tracking-wider"
                  title={isGroupsExpanded ? 'Collapse groups' : 'Expand groups'}
                >
                  <ChevronRight
                    className={cn(
                      "w-3.5 h-3.5 transition-transform duration-150",
                      isGroupsExpanded && "rotate-90"
                    )}
                  />
                  <span>Groups ({activeMailboxGroups.length})</span>
                </button>
              </div>
              {isGroupsExpanded &&
                activeMailboxGroups.map((grp) => {
                  const cleanGroupEmail = normalizeAddress(grp.group_email);
                  const isSelected = selectedAliasFilter?.toLowerCase() === cleanGroupEmail;
                  const unreadCount = activeMailboxEmails.filter(
                    (e) =>
                      e.isUnread &&
                      ((e.deliveredTo || '').trim().toLowerCase() === cleanGroupEmail ||
                        e.to?.some((t) => (t.email || '').trim().toLowerCase() === cleanGroupEmail) ||
                        e.cc?.some((c) => (c.email || '').trim().toLowerCase() === cleanGroupEmail)) &&
                      e.folder !== 'trash' &&
                      e.folder !== 'spam' &&
                      e.folder !== 'drafts' &&
                      e.folder !== 'sent'
                  ).length;

                  return (
                    <button
                      key={grp.id}
                      type="button"
                      onClick={() => {
                        setActiveFolder('inbox');
                        setSelectedAliasFilter(isSelected ? null : cleanGroupEmail);
                        setSelectedEmailId(null);
                        if (isMobileDrawer) setIsMobileDrawerOpen(false);
                      }}
                      className={cn(
                        "w-full flex items-center justify-between px-2.5 h-[36px] rounded-lg text-xs transition-colors group",
                        isSelected
                          ? "bg-white text-slate-900 font-semibold border border-slate-200 shadow-xs"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-normal"
                      )}
                      title={`${grp.name || cleanGroupEmail} (${cleanGroupEmail}) · ${grp.member_emails?.length || 0} member(s)`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Users
                          className={cn(
                            "w-4 h-4 shrink-0 transition-colors",
                            isSelected ? "text-slate-900" : "text-slate-400 group-hover:text-slate-600"
                          )}
                        />
                        <div className="min-w-0 text-left">
                          <div className="text-[11px] font-medium truncate leading-tight">
                            {grp.name || cleanGroupEmail}
                          </div>
                          {grp.name && (
                            <div className="font-mono text-[10px] text-slate-400 truncate leading-tight">
                              {cleanGroupEmail}
                            </div>
                          )}
                        </div>
                      </div>
                      {unreadCount > 0 && (
                        <span className="text-[10px] font-mono font-bold tabular-nums text-slate-800 bg-slate-200/80 px-1.5 py-0.5 rounded shrink-0">
                          {unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          )}

          {/* Shared Mailboxes Section */}
          {sharedMailboxes && sharedMailboxes.length > 0 && (
            <div className="pt-3 border-t border-slate-200 mt-2 space-y-0.5">
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Shared Mailboxes ({sharedMailboxes.length})
              </div>
              {sharedMailboxes.map((sm) => {
                const cleanSharedEmail = normalizeAddress(sm.email);
                const isSelected = selectedAliasFilter?.toLowerCase() === cleanSharedEmail;
                return (
                  <button
                    key={sm.id}
                    type="button"
                    onClick={() => {
                      setActiveFolder('inbox');
                      setSelectedAliasFilter(isSelected ? null : cleanSharedEmail);
                      setSelectedEmailId(null);
                      if (isMobileDrawer) setIsMobileDrawerOpen(false);
                    }}
                    className={cn(
                      "w-full flex items-center justify-between px-2.5 h-[34px] rounded-lg text-xs transition-colors group",
                      isSelected
                        ? "bg-white text-slate-900 font-semibold border border-slate-200 shadow-xs"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-normal"
                    )}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <Inbox
                        className={cn(
                          "w-4 h-4 shrink-0 transition-colors",
                          isSelected ? "text-slate-900" : "text-slate-400 group-hover:text-slate-600"
                        )}
                      />
                      <span className="font-mono text-[11px] truncate" title={`${sm.displayName} (${sm.accessLevel})`}>
                        {cleanSharedEmail}
                      </span>
                    </div>
                    <span className="text-[9px] font-mono uppercase text-slate-400 bg-slate-200/60 px-1 py-0.5 rounded">
                      {sm.accessLevel === 'FULL_ACCESS' ? 'FULL' : sm.accessLevel === 'SEND_AS' ? 'SEND' : 'READ'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        {/* Bottom Pinned Items */}
        <div className="p-3 border-t border-slate-200 space-y-1 bg-slate-50 shrink-0 mt-auto">
          {!isMobileDrawer && (
            <button
              type="button"
              onClick={() => setIsShortcutsHelpOpen(true)}
              className="w-full flex items-center gap-2.5 px-3 h-8 rounded-lg text-xs font-semibold text-slate-800 hover:text-slate-950 hover:bg-slate-200/70 border border-transparent hover:border-slate-300/80 transition-all group"
              title="Keyboard shortcuts cheat sheet"
            >
              <Keyboard className="w-4 h-4 shrink-0 text-slate-600 group-hover:text-slate-950 transition-all stroke-[2]" />
              <span>Shortcuts</span>
              <kbd className="ml-auto text-[10px] font-mono text-slate-500 bg-slate-200/80 px-1 rounded">?</kbd>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSettingsInitialTab('general');
              setIsSettingsModalOpen(true);
              if (isMobileDrawer) setIsMobileDrawerOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 h-8 rounded-lg text-xs font-semibold text-slate-800 hover:text-slate-950 hover:bg-slate-200/70 border border-transparent hover:border-slate-300/80 transition-all group"
            title="RevletMail Settings"
          >
            <Settings className="w-4 h-4 shrink-0 text-slate-600 group-hover:text-slate-950 group-hover:rotate-45 transition-all stroke-[2]" />
            <span>Settings</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="h-screen h-[100dvh] w-full flex bg-white overflow-hidden text-zinc-900 antialiased pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* 1. LEFT NAVIGATION RAIL (Desktop: permanent; untouched layout) */}
      <aside className="hidden lg:flex w-60 bg-slate-50 border-r border-slate-200 flex-col shrink-0 h-full select-none">
        {renderSidebarNav(false)}
      </aside>

      {/* Mobile & Tablet Navigation Drawer */}
      <Sheet open={isMobileDrawerOpen} onOpenChange={setIsMobileDrawerOpen}>
        <SheetContent side="left" className="w-[280px] sm:w-[320px] p-0 bg-slate-50 border-r border-slate-200 flex flex-col h-full [&>button]:hidden">
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation Menu</SheetTitle>
          </SheetHeader>
          {renderSidebarNav(true)}
        </SheetContent>
      </Sheet>

      {/* 2. MAIN WORKSPACE: HEADER + SPLIT THREAD LIST & READING PANE */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-white">
        {/* Top Header Bar: Responsive height (h-14 sm:h-16) */}
        <header className="h-14 sm:h-16 border-b border-zinc-200/80 px-3 sm:px-5 flex items-center justify-between gap-2.5 sm:gap-4 shrink-0 bg-white">
          {/* Mobile & Tablet Drawer Trigger + Brand Logo */}
          <div className="lg:hidden flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              className="p-1.5 -ml-1 text-slate-700 hover:text-slate-950 hover:bg-slate-100 rounded-lg transition-colors"
              title="Open Navigation"
            >
              <Menu className="w-5 h-5 stroke-[2.25]" />
            </button>
            <div className="hidden xs:inline-flex items-center gap-2">
              <img src="/brand/revletmail-mark.svg" alt="RevletMail" className="w-5 h-5 shrink-0" />
              <span className="font-bold text-[16px] tracking-tight text-slate-950 font-headline">
                Revlet<span className="font-medium text-zinc-500">Mail</span>
              </span>
            </div>
          </div>

          {/* Search Bar */}
          <div ref={searchContainerRef} className="relative flex-1 min-w-0 max-w-2xl">
            <div className="relative flex items-center">
              {isSearchingServer ? (
                <Loader2 className="w-4 h-4 text-zinc-700 animate-spin absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              ) : (
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              )}
              <input
                id="webmail-search-input"
                type="text"
                value={searchQuery}
                onFocus={() => setIsSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setIsSearchFocused(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setIsSearchFilterOpen(false);
                    setIsSearchFocused(false);
                  } else if (e.key === 'Escape') {
                    setIsSearchFocused(false);
                  }
                }}
                placeholder="Search all mail (e.g. from:alice has:attachment)..."
                className="w-full h-10 pl-9 sm:pl-10 pr-20 sm:pr-24 rounded-lg border border-slate-300 bg-slate-50/70 focus:bg-white text-base sm:text-sm font-medium text-slate-950 placeholder:text-slate-500 focus:outline-none focus:border-slate-500 transition-colors shadow-2xs"
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={handleResetFilter}
                    className="p-1 text-slate-400 hover:text-slate-700 rounded transition"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCommandPaletteOpen(true)}
                  className="hidden sm:inline-flex items-center text-[10px] font-mono font-medium text-slate-500 bg-slate-200/80 hover:bg-slate-300 px-1.5 py-0.5 rounded border border-slate-300 transition"
                  title="Command Palette (Cmd+K)"
                >
                  ⌘K
                </button>
                {/* Gmail-Style Filter Trailing Button */}
                <button
                  ref={filterButtonRef}
                  type="button"
                  onClick={() => setIsSearchFilterOpen((prev) => !prev)}
                  className={cn(
                    "p-1.5 rounded-md text-slate-600 hover:text-slate-950 hover:bg-slate-200/70 transition-colors",
                    isSearchFilterOpen && "bg-slate-200 text-slate-950 font-semibold"
                  )}
                  title="Show search options"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Gmail-Style Instant Search Suggestions & Operator Chips */}
            {isSearchFocused && !isSearchFilterOpen && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                <div className="px-3 py-2 border-b border-slate-100 flex flex-wrap items-center gap-1.5 bg-slate-50/70">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
                    Filters:
                  </span>
                  {['has:attachment', 'is:unread', 'is:starred', 'from:me', 'in:sent', 'in:anywhere'].map((op) => {
                    const active = searchQuery.toLowerCase().includes(op);
                    return (
                      <button
                        key={op}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setSearchQuery((prev) => {
                            const next = active
                              ? prev.replace(new RegExp(`\\b${op.replace(':', '\\:')}\\b`, 'gi'), '').replace(/\s+/g, ' ').trim()
                              : `${prev.trim()} ${op}`.trim();
                            return next;
                          });
                        }}
                        className={cn(
                          'px-2 py-0.5 rounded-full text-[11px] font-mono border transition-colors',
                          active
                            ? 'bg-zinc-900 text-white border-zinc-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        )}
                      >
                        {op}
                      </button>
                    );
                  })}
                </div>
                {searchQuery.trim() && (
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {filteredEmails.length === 0 ? (
                      <div className="px-4 py-4 text-xs text-slate-500 text-center">
                        {isSearchingServer ? 'Searching mail server...' : `No messages matching "${searchQuery.trim()}"`}
                      </div>
                    ) : (
                      filteredEmails.slice(0, 5).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setSelectedEmailId(item.id);
                            setIsSearchFocused(false);
                          }}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3 transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {highlightSearchText(item.subject || '(No Subject)')}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {item.from?.name || item.from?.email} · {item.snippet}
                            </div>
                          </div>
                          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                            {item.folder}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* RevletMail Brand-Themed Advanced Search Filter Widget */}
            {isSearchFilterOpen && (
              <div
                ref={searchFilterRef}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName !== 'BUTTON') {
                    e.preventDefault();
                    handleApplyFilterSearch();
                    setIsSearchFocused(false);
                  } else if (e.key === 'Escape') {
                    setIsSearchFilterOpen(false);
                  }
                }}
                className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white border border-slate-200 rounded-xl shadow-xl p-5 sm:p-6 space-y-3.5 min-w-[320px] sm:min-w-[580px] select-none text-slate-900"
              >
                {/* From */}
                <div className="flex items-center gap-4">
                  <label className="w-28 sm:w-32 text-xs sm:text-[13px] text-slate-600 shrink-0 font-medium">From</label>
                  <input
                    type="text"
                    value={filterFrom}
                    onChange={(e) => setFilterFrom(e.target.value)}
                    placeholder="sender@domain.com"
                    className="flex-1 bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 placeholder:text-slate-400 py-1.5 transition-colors"
                  />
                </div>

                {/* To */}
                <div className="flex items-center gap-4">
                  <label className="w-28 sm:w-32 text-xs sm:text-[13px] text-slate-600 shrink-0 font-medium">To</label>
                  <input
                    type="text"
                    value={filterTo}
                    onChange={(e) => setFilterTo(e.target.value)}
                    placeholder="recipient@domain.com"
                    className="flex-1 bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 placeholder:text-slate-400 py-1.5 transition-colors"
                  />
                </div>

                {/* Subject */}
                <div className="flex items-center gap-4">
                  <label className="w-28 sm:w-32 text-xs sm:text-[13px] text-slate-600 shrink-0 font-medium">Subject</label>
                  <input
                    type="text"
                    value={filterSubject}
                    onChange={(e) => setFilterSubject(e.target.value)}
                    className="flex-1 bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 transition-colors"
                  />
                </div>

                {/* Has the words */}
                <div className="flex items-center gap-4">
                  <label className="w-28 sm:w-32 text-xs sm:text-[13px] text-slate-600 shrink-0 font-medium">Has the words</label>
                  <input
                    type="text"
                    value={filterHasWords}
                    onChange={(e) => setFilterHasWords(e.target.value)}
                    className="flex-1 bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 transition-colors"
                  />
                </div>

                {/* Doesn't have */}
                <div className="flex items-center gap-4">
                  <label className="w-28 sm:w-32 text-xs sm:text-[13px] text-slate-600 shrink-0 font-medium">Doesn&apos;t have</label>
                  <input
                    type="text"
                    value={filterDoesntHave}
                    onChange={(e) => setFilterDoesntHave(e.target.value)}
                    className="flex-1 bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 transition-colors"
                  />
                </div>

                {/* Size */}
                <div className="flex items-center gap-4">
                  <label className="w-28 sm:w-32 text-xs sm:text-[13px] text-slate-600 shrink-0 font-medium">Size</label>
                  <div className="flex-1 flex items-center gap-4">
                    <div className="relative w-40 sm:w-44 flex items-center">
                      <select
                        value={filterSizeOp}
                        onChange={(e) => setFilterSizeOp(e.target.value as 'greater' | 'less')}
                        className="w-full appearance-none bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 pl-1 pr-9 cursor-pointer"
                      >
                        <option value="greater">greater than</option>
                        <option value="less">less than</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                    <input
                      type="number"
                      value={filterSizeVal}
                      onChange={(e) => setFilterSizeVal(e.target.value)}
                      className="flex-1 min-w-[60px] bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 text-left"
                    />
                    <div className="relative w-24 sm:w-28 flex items-center">
                      <select
                        value={filterSizeUnit}
                        onChange={(e) => setFilterSizeUnit(e.target.value as 'MB' | 'KB' | 'Bytes')}
                        className="w-full appearance-none bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 pl-1 pr-9 cursor-pointer"
                      >
                        <option value="MB">MB</option>
                        <option value="KB">KB</option>
                        <option value="Bytes">Bytes</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                </div>

                {/* Date within */}
                <div className="flex items-center gap-4">
                  <label className="w-28 sm:w-32 text-xs sm:text-[13px] text-slate-600 shrink-0 font-medium">Date within</label>
                  <div className="flex-1 flex items-center gap-4">
                    <div className="relative w-40 sm:w-44 flex items-center">
                      <select
                        value={filterDateWithin}
                        onChange={(e) => setFilterDateWithin(e.target.value)}
                        className="w-full appearance-none bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 pl-1 pr-9 cursor-pointer"
                      >
                        <option value="1 day">1 day</option>
                        <option value="3 days">3 days</option>
                        <option value="1 week">1 week</option>
                        <option value="2 weeks">2 weeks</option>
                        <option value="1 month">1 month</option>
                        <option value="2 months">2 months</option>
                        <option value="6 months">6 months</option>
                        <option value="1 year">1 year</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                    <div
                      className="relative flex-1 flex items-center cursor-pointer"
                      onClick={(e) => {
                        const input = e.currentTarget.querySelector('input');
                        if (input && 'showPicker' in input) {
                          try {
                            (input as HTMLInputElement).showPicker();
                          } catch {
                            // ignore fallback
                          }
                        }
                      }}
                    >
                      <input
                        type="date"
                        value={filterDate}
                        onChange={(e) => setFilterDate(e.target.value)}
                        className="w-full bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 pr-9 cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0"
                      />
                      <Calendar className="w-3.5 h-3.5 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                </div>

                {/* Search */}
                <div className="flex items-center gap-4">
                  <label className="w-28 sm:w-32 text-xs sm:text-[13px] text-slate-600 shrink-0 font-medium">Search</label>
                  <div className="relative flex-1 flex items-center">
                    <select
                      value={filterFolder}
                      onChange={(e) => setFilterFolder(e.target.value)}
                      className="w-full appearance-none bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 pl-1 pr-9 cursor-pointer"
                    >
                      <option value="all">All Mail</option>
                      <option value="inbox">Inbox</option>
                      <option value="starred">Starred</option>
                      <option value="snoozed">Snoozed</option>
                      <option value="sent">Sent Mail</option>
                      <option value="drafts">Drafts</option>
                      <option value="archive">Archive</option>
                      <option value="spam">Spam</option>
                      <option value="trash">Trash</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                {/* Checkbox: Has attachment */}
                <div className="pt-3 flex items-center">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={filterHasAttachment}
                      onChange={(e) => setFilterHasAttachment(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-zinc-950 focus:ring-0 focus:ring-offset-0 cursor-pointer accent-zinc-950"
                    />
                    <span className="text-xs sm:text-[13px] text-slate-800 font-medium">Has attachment</span>
                  </label>
                </div>

                {/* Bottom Action Row (Clear, Create filter & Search) */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleResetFilter}
                    className="text-xs sm:text-[13px] text-slate-500 hover:text-slate-900 font-medium px-3 py-1.5 rounded-lg hover:bg-slate-100 transition-colors"
                  >
                    Clear
                  </button>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleCreateFilterRule}
                      className="text-xs sm:text-[13px] text-slate-700 hover:text-slate-950 font-medium px-3.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
                    >
                      Create filter
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleApplyFilterSearch();
                        setIsSearchFocused(false);
                      }}
                      className="h-8 sm:h-9 px-5 sm:px-6 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs sm:text-[13px] font-medium transition-colors shadow-2xs cursor-pointer"
                    >
                      Search
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Sync Refresh Button */}
            <button
              type="button"
              onClick={handleManualRefresh}
              className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:text-slate-950 hover:bg-slate-50 transition-colors"
              title="Synchronize mail"
            >
              <RefreshCw className={cn('w-4 h-4', isRefreshing && 'animate-spin text-slate-950')} />
            </button>

            {/* User Name & Organization Name Chip: Profile Icon Name | Organization Name */}
            <button
              type="button"
              onClick={() => setIsProfileModalOpen(true)}
              className="h-8 sm:h-9 px-2 sm:px-3 rounded-md border border-slate-300 bg-white hover:bg-slate-50 flex items-center gap-2 text-xs text-left transition-colors shadow-2xs shrink-0"
              title="Account profile"
            >
              <div className="w-5 h-5 rounded-full bg-slate-950 text-white flex items-center justify-center text-[10px] font-bold uppercase shrink-0">
                <User className="w-3 h-3 text-white" />
              </div>
              <div className="hidden sm:flex items-center gap-1.5 whitespace-nowrap min-w-0">
                <span className="font-semibold text-slate-950">
                  {userDisplayName}
                </span>
                <span className="text-slate-400 font-normal">|</span>
                <span className="font-medium text-slate-700">
                  {orgDisplayName}
                </span>
              </div>
            </button>
          </div>
        </header>

        {/* Toolbar & Secondary Action Strip */}
        <div className="h-10 border-b border-slate-200 px-3 sm:px-4 flex items-center justify-between gap-2 text-xs text-slate-700 bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            <button
              type="button"
              onClick={() => {
                if (checkedIds.size === paginatedEmails.length && paginatedEmails.length > 0) {
                  setCheckedIds(new Set());
                } else {
                  setCheckedIds(new Set(paginatedEmails.map((e) => e.id)));
                }
              }}
              className="p-1 rounded text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 shrink-0"
              title="Select all"
            >
              {checkedIds.size > 0 && checkedIds.size === paginatedEmails.length ? (
                <CheckSquare className="w-3.5 h-3.5 text-zinc-900" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
            </button>

            {checkedIds.size > 0 ? (
              <div className="flex items-center gap-1.5 pl-2 border-l border-zinc-200 shrink-0 whitespace-nowrap">
                <span className="text-[11px] font-mono text-zinc-800 font-semibold mr-1 whitespace-nowrap shrink-0">
                  {checkedIds.size} selected
                </span>

                {/* If viewing Drafts: ONLY show Discard Draft */}
                {activeFolder === 'drafts' ? (
                  <button
                    type="button"
                    onClick={() => handleBatch('delete')}
                    className="px-2 py-0.5 rounded text-[11px] hover:bg-red-50 text-red-600 border border-red-200 font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3 h-3 text-red-500" />
                    <span>Discard Draft{checkedIds.size > 1 ? 's' : ''}</span>
                  </button>
                ) : activeFolder === 'trash' ? (
                  /* If viewing Trash: show Recover to inbox and Delete forever */
                  <>
                    <button
                      type="button"
                      onClick={() => handleBatch('inbox')}
                      className="px-2.5 py-0.5 rounded text-[11px] hover:bg-emerald-100 bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold whitespace-nowrap shrink-0"
                    >
                      Recover to inbox
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBatch('destroy')}
                      className="px-2.5 py-0.5 rounded text-[11px] hover:bg-red-100 bg-red-50 text-red-700 border border-red-200 font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3 h-3 text-red-600" />
                      <span>Delete forever</span>
                    </button>
                  </>
                ) : (
                  /* Normal folders (Inbox, Starred, Sent, Archive, Spam) */
                  <>
                    <button
                      type="button"
                      onClick={() => handleBatch('read')}
                      className="px-2 py-1 rounded text-[11px] hover:bg-zinc-200/70 text-zinc-700 font-medium whitespace-nowrap shrink-0"
                    >
                      Mark read
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBatch('unread')}
                      className="px-2 py-1 rounded text-[11px] hover:bg-zinc-200/70 text-zinc-700 font-medium whitespace-nowrap shrink-0"
                    >
                      Mark unread
                    </button>
                    {(() => {
                      const allCheckedStarred =
                        activeFolder === 'starred' ||
                        Array.from(checkedIds).every((id) => {
                          const item = activeMailboxEmails.find((e) => e.id === id);
                          return Boolean(item?.isFlagged || (item?.threadId && starredThreadIds.has(item.threadId)));
                        });
                      return (
                        <button
                          type="button"
                          onClick={() => handleBatch(allCheckedStarred ? 'unstar' : 'star')}
                          className="px-2 py-1 rounded text-[11px] hover:bg-amber-50 text-zinc-700 hover:text-amber-700 font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                          title={allCheckedStarred ? 'Remove star' : 'Add star'}
                        >
                          <Star
                            className={cn(
                              'w-3 h-3',
                              allCheckedStarred ? 'text-amber-500' : 'fill-amber-400 text-amber-500'
                            )}
                          />
                          <span>{allCheckedStarred ? 'Unstar' : 'Star'}</span>
                        </button>
                      );
                    })()}

                    {/* Batch Unsnooze (when in Snoozed) */}
                    {activeFolder === 'snoozed' && (
                      <button
                        type="button"
                        onClick={handleUnsnoozeSelected}
                        className="px-2 py-1 rounded text-[11px] hover:bg-amber-100 bg-amber-50 text-amber-800 border border-amber-200 font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <Inbox className="w-3 h-3 text-amber-700" />
                        <span>Unsnooze</span>
                      </button>
                    )}

                    {/* Batch Snooze */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="px-2 py-1 rounded text-[11px] hover:bg-zinc-200/70 text-zinc-700 font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Clock className="w-3 h-3 text-zinc-900" />
                          <span>{activeFolder === 'snoozed' ? 'Reschedule' : 'Snooze'}</span>
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-60 text-xs">
                        <div className="px-2 py-1 text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
                          Snooze until...
                        </div>
                        <DropdownMenuItem onClick={() => handleSnoozeSelected('today_evening')}>
                          Later today &middot; 6:00 PM
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleSnoozeSelected('tomorrow_morning')}>
                          Tomorrow &middot; 8:00 AM
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleSnoozeSelected('this_weekend')}>
                          This weekend &middot; Sat 9:00 AM
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleSnoozeSelected('next_week')}>
                          Next week &middot; Mon 8:00 AM
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <div
                          className="p-2 space-y-1.5"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <div className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
                            Pick date &amp; time
                          </div>
                          <input
                            type="datetime-local"
                            value={customSnoozeInput}
                            onChange={(e) => setCustomSnoozeInput(e.target.value)}
                            className="w-full rounded border border-zinc-200 px-2 py-1 text-[11px] text-zinc-800 bg-white focus:outline-none focus:ring-1 focus:ring-zinc-900"
                          />
                          <button
                            type="button"
                            onClick={() => handleSnoozeSelected(new Date(customSnoozeInput))}
                            className="w-full rounded bg-zinc-950 hover:bg-zinc-800 text-white py-1 text-[11px] font-semibold transition-colors"
                          >
                            Snooze
                          </button>
                        </div>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {activeFolder === 'spam' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleBatch('not_spam')}
                          className="px-2.5 py-1 rounded text-[11px] hover:bg-emerald-100 bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold whitespace-nowrap shrink-0"
                        >
                          Not spam
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBatch('destroy')}
                          className="px-2.5 py-1 rounded text-[11px] hover:bg-red-100 bg-red-50 text-red-700 border border-red-200 font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3 h-3 text-red-600" />
                          <span>Delete forever</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleBatch('spam')}
                          className="px-2 py-1 rounded text-[11px] hover:bg-amber-50 text-zinc-700 hover:text-amber-700 font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                          title="Report spam"
                        >
                          <AlertOctagon className="w-3 h-3" />
                          <span>Spam</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBatch(activeFolder === 'archive' ? 'inbox' : 'archive')}
                          className="px-2 py-1 rounded text-[11px] hover:bg-zinc-200/70 text-zinc-700 font-medium whitespace-nowrap shrink-0"
                        >
                          {activeFolder === 'archive' ? 'Unarchive' : 'Archive'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBatch('delete')}
                          className="px-2 py-1 rounded text-[11px] hover:bg-red-50 text-red-600 font-medium whitespace-nowrap shrink-0"
                        >
                          Trash
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            ) : (
              (activeFolder === 'trash' || activeFolder === 'spam') && filteredEmails.length > 0 && (
                <div className="flex items-center gap-2 pl-2 border-l border-zinc-200 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const allIds = filteredEmails.map((e) => e.id);
                      permanentlyDeleteEmails(allIds);
                      toast({
                        title: activeFolder === 'spam' ? 'Spam messages deleted forever' : 'Trash emptied',
                      });
                    }}
                    className="px-2.5 py-0.5 rounded text-[11px] text-red-600 hover:bg-red-50 border border-red-200 font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3 h-3 text-red-500" />
                    <span>{activeFolder === 'spam' ? 'Delete all spam messages now' : 'Empty trash now'}</span>
                  </button>
                </div>
              )
            )}
          </div>

          <nav aria-label="Email list pagination" className={cn("flex shrink-0 items-center gap-1.5 sm:gap-3", checkedIds.size > 0 && "hidden md:flex")}>
            <span className="text-xs font-medium tabular-nums text-zinc-700" aria-live="polite">
              {isLoadingPage || isEmailsLoading ? "Loading…" : startIdx === 0 ? "0" : `${startIdx}–${endIdx}`}
              {!isLoadingPage && !isEmailsLoading && exactTotal !== null && ` of ${exactTotal}`}
            </span>
            <button
              type="button"
              onClick={() => void goToPage(safePage - 1)}
              disabled={safePage <= 1 || isLoadingPage}
              className="flex size-10 items-center justify-center rounded-lg text-zinc-700 hover:bg-zinc-100 disabled:opacity-35 sm:size-9"
              title="Previous page"
              aria-label="Previous page"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void goToPage(safePage + 1)}
              disabled={!canGoNext || isLoadingPage}
              className="flex size-10 items-center justify-center rounded-lg text-zinc-700 hover:bg-zinc-100 disabled:opacity-35 sm:size-9"
              title="Next page"
              aria-label="Next page"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </nav>
        </div>

        {/* Master-Detail Split Pane */}
        <div className="flex-1 flex flex-row min-h-0 overflow-hidden">
          {/* Thread List Column */}
          <div
            ref={listScrollRef}
            onScroll={() => {
              if (newMessagesPillCount > 0 && (listScrollRef.current?.scrollTop ?? 0) <= 24) {
                setNewMessagesPillCount(0);
              }
            }}
            className={cn(
              'relative flex flex-col shrink-0 overflow-y-auto bg-zinc-50/30 w-full md:w-[340px] lg:w-[375px] border-r border-zinc-200/80',
              selectedEmailId && 'hidden md:flex'
            )}
          >
            {newMessagesPillCount > 0 && (
              <div className="sticky top-2 z-20 flex justify-center pointer-events-none px-3">
                <button
                  type="button"
                  onClick={() => {
                    listScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                    setNewMessagesPillCount(0);
                  }}
                  className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-slate-900 text-white text-xs font-medium px-3.5 py-1.5 shadow-md hover:bg-slate-800 transition-colors"
                >
                  <span>
                    {newMessagesPillCount === 1
                      ? 'New message'
                      : `${newMessagesPillCount} new messages`}
                  </span>
                </button>
              </div>
            )}
            {mailSyncError && (
              <p role="status" className="border-b border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-700">
                {mailSyncError}
              </p>
            )}
            {(activeFolder === 'spam' || activeFolder === 'trash') && !isEmailsLoading && !isRefreshing && (
              <div
                className={cn(
                  'px-3.5 py-2.5 border-b text-[11px] flex flex-col gap-1.5 shrink-0',
                  activeFolder === 'spam'
                    ? 'bg-amber-50/70 border-amber-200/70 text-amber-950'
                    : 'bg-slate-100/80 border-slate-200 text-slate-700'
                )}
              >
                <span>
                  {activeFolder === 'spam'
                    ? 'Messages that have been in Spam more than 30 days will be automatically deleted.'
                    : 'Messages that have been in Trash more than 30 days will be automatically deleted.'}
                </span>
                {filteredEmails.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allIds = filteredEmails.map((e) => e.id);
                      permanentlyDeleteEmails(allIds);
                      toast({
                        title:
                          activeFolder === 'spam'
                            ? 'Spam messages deleted forever'
                            : 'Trash emptied',
                      });
                    }}
                    className="self-start font-semibold text-red-700 hover:text-red-800 hover:underline"
                  >
                    {activeFolder === 'spam'
                      ? 'Delete all spam messages now'
                      : 'Empty Trash now'}
                  </button>
                )}
              </div>
            )}
            {isEmailsLoading || isRefreshing ? (
              <div className="divide-y divide-zinc-200/60">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="px-3.5 py-3 flex gap-2.5 items-start bg-white animate-pulse">
                    <div className="pt-1 shrink-0">
                      <div className="h-3.5 w-3.5 rounded bg-slate-200" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="h-3.5 w-28 bg-slate-200 rounded" />
                        <div className="flex items-center gap-1.5">
                          <div className="h-3.5 w-3.5 rounded bg-slate-200" />
                          <div className="h-3 w-12 rounded bg-slate-200" />
                        </div>
                      </div>
                      <div className="h-3 w-3/4 bg-slate-200 rounded" />
                      <div className="h-2.5 w-1/2 bg-slate-100 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : paginatedEmails.length === 0 ? (
              <div className="p-8 text-center space-y-2 m-auto">
                <Inbox className="w-8 h-8 text-zinc-300 mx-auto stroke-[1.25]" />
                <p className="text-xs font-semibold text-zinc-700">No messages in {folderTitle}</p>
                <p className="text-[11px] text-zinc-400 max-w-xs leading-relaxed">
                  {selectedAliasFilter
                    ? `No emails found for ${
                        groupEmailSet.has(selectedAliasFilter.toLowerCase())
                          ? 'group'
                          : sharedMailboxEmailSet.has(selectedAliasFilter.toLowerCase())
                            ? 'shared mailbox'
                            : 'alias'
                      } ${selectedAliasFilter}`
                    : 'Your mailbox is up to date.'}
                </p>
              </div>
            ) : (
              paginatedEmails.map((email) => {
                const isSelected = selectedEmail?.id === email.id;
                const isChecked = checkedIds.has(email.id);
                const isRowUnread =
                  email.isUnread ||
                  Boolean(email.threadId && unreadThreadIds.has(email.threadId));

                return (
                  <div
                    key={email.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', email.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onClick={() => {
                      if (email.folder === 'drafts' || activeFolder === 'drafts') {
                        composeOpenedInAppRef.current = true;
                        openedRouteDraftRef.current = email.id;
                        openComposeDraft(email);
                        router.push(`/mail/compose/${encodeURIComponent(email.id)}`);
                        return;
                      }
                      threadOpenedInAppRef.current = true;
                      setSelectedEmailId(email.id);
                      router.push(
                        `/mail/thread/${encodeURIComponent(email.threadId || email.id)}`
                      );
                      if (isRowUnread) {
                        const threadUnreadIds = email.threadId
                          ? activeMailboxEmails
                              .filter((m) => m.threadId === email.threadId && m.isUnread)
                              .map((m) => m.id)
                          : [email.id];
                        if (threadUnreadIds.length > 1) {
                          batchActionEmails(threadUnreadIds, 'read');
                        } else {
                          toggleEmailRead(threadUnreadIds[0] || email.id, true);
                        }
                      }
                    }}
                    className={cn(
                      'group relative px-3.5 py-3 border-b border-zinc-200/70 cursor-pointer transition-colors text-left flex gap-2.5',
                      isSelected
                        ? 'bg-zinc-100/90'
                        : isRowUnread
                        ? 'bg-white hover:bg-zinc-50/80'
                        : 'bg-zinc-50/40 hover:bg-zinc-100/60'
                    )}
                  >
                    {/* Left Active Marker */}
                    {isSelected && (
                      <span className="hidden md:block absolute left-0 top-0 bottom-0 w-1 bg-zinc-950" />
                    )}

                    {/* Selection Checkbox */}
                    <div
                      className="pt-1 shrink-0"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelectRow(email.id);
                      }}
                    >
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={() => toggleSelectRow(email.id)}
                        className="h-3.5 w-3.5 rounded border-zinc-300 data-[state=checked]:bg-zinc-900 data-[state=checked]:border-zinc-900"
                      />
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      {/* Top Row: Sender + Unread Dot + Star + Timestamp */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isRowUnread && (
                            <span className="w-2 h-2 rounded-full bg-zinc-950 shrink-0" title="Unread" />
                          )}
                          <span
                            className={cn(
                              'truncate',
                              isRowUnread ? 'font-bold text-slate-950 text-[13px]' : 'font-semibold text-slate-800 text-[13px]'
                            )}
                          >
                            {email.folder === 'drafts' || activeFolder === 'drafts' ? (
                              <span className="inline-flex items-center gap-1.5">
                                <span className="text-red-600 font-semibold">Draft</span>
                                {email.to?.[0] ? (
                                  <span className="text-slate-600 font-normal">
                                    to: {email.to[0].name && email.to[0].name !== email.to[0].email
                                      ? email.to[0].name
                                      : email.to[0].email.split('@')[0] || email.to[0].email}
                                    {(email.to?.length || 0) > 1 ? `, +${(email.to?.length || 0) - 1}` : ''}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 font-normal">(no recipient)</span>
                                )}
                              </span>
                            ) : activeFolder === 'sent' || email.folder === 'sent' ? (() => {
                              const firstTo = email.to?.[0];
                              if (!firstTo) return 'to: (No recipient)';
                              const targetName = firstTo.name && firstTo.name !== firstTo.email
                                ? firstTo.name
                                : (firstTo.email.split('@')[0] || firstTo.email);
                              const extra = (email.to?.length || 0) > 1 ? `, +${(email.to?.length || 0) - 1}` : '';
                              return `to: ${targetName}${extra}`;
                            })() : (email.from.name || email.from.email)}
                          </span>
                          {(() => {
                            const count = email.threadId ? (threadCounts.get(email.threadId) || 1) : 1;
                            if (count > 1) {
                              return (
                                <span className="font-mono text-[10px] font-bold text-slate-500 bg-slate-200/70 px-1.5 py-0.2 rounded-full shrink-0">
                                  {count}
                                </span>
                              );
                            }
                            return null;
                          })()}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {(() => {
                            const isRowStarred =
                              email.isFlagged ||
                              Boolean(email.threadId && starredThreadIds.has(email.threadId));
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isRowStarred) {
                                    const threadStarredIds = email.threadId
                                      ? activeMailboxEmails
                                          .filter((m) => m.threadId === email.threadId && m.isFlagged)
                                          .map((m) => m.id)
                                      : [email.id];
                                    if (threadStarredIds.length > 1) {
                                      batchActionEmails(threadStarredIds, 'unstar');
                                    } else {
                                      toggleEmailStar(threadStarredIds[0] || email.id, false);
                                    }
                                  } else {
                                    toggleEmailStar(email.id, true);
                                  }
                                }}
                                aria-label={isRowStarred ? 'Remove star' : 'Add star'}
                                aria-pressed={isRowStarred}
                                title={isRowStarred ? 'Starred' : 'Not starred'}
                                className={cn(
                                  'p-1 -m-1 rounded-full transition-all duration-150 active:scale-90',
                                  isRowStarred
                                    ? 'text-amber-500 hover:bg-amber-50'
                                    : 'text-slate-300 group-hover:text-slate-400 hover:!text-amber-500 hover:bg-amber-50/70'
                                )}
                              >
                                <Star
                                  className={cn(
                                    'w-3.5 h-3.5 transition-transform duration-150',
                                    isRowStarred && 'fill-amber-400 text-amber-500 scale-105'
                                  )}
                                />
                              </button>
                            );
                          })()}
                          <span className="font-mono text-[11px] text-slate-700 font-semibold tabular-nums">
                            {formatChatListDate(email.receivedAt)}
                          </span>
                        </div>
                      </div>

                      {/* Subject with Gmail-style Reply Indicator */}
                      {(() => {
                        const isReply = (email.subject || '').trim().toLowerCase().startsWith('re:');
                        return (
                          <div
                            className={cn(
                              'text-xs truncate flex items-center gap-1.5',
                              email.isUnread ? 'font-bold text-slate-950' : 'font-medium text-slate-800'
                            )}
                          >
                            {isReply && (
                              <span
                                className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-zinc-900 bg-zinc-100 border border-zinc-200 px-1 rounded shrink-0"
                                title="Reply to earlier message"
                              >
                                <Reply className="w-2.5 h-2.5 text-zinc-900" />
                                <span>Re:</span>
                              </span>
                            )}
                            <span className="truncate">{highlightSearchText(email.subject || '(No Subject)')}</span>
                          </div>
                        );
                      })()}

                      {/* Snippet: Darker slate grey, increased weight for superior contrast */}
                      <p className="text-xs text-slate-600 font-medium truncate leading-relaxed">
                        {highlightSearchText(email.snippet || '')}
                      </p>

                      {/* Snoozed Until Indicator */}
                      {(activeFolder === 'snoozed' || email.folder === 'snoozed') && email.snoozedUntil && (
                        <div className="pt-0.5 flex items-center gap-1 text-[11px] font-medium text-amber-700">
                          <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                          <span>
                            Snoozed until{' '}
                            {new Date(email.snoozedUntil).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      )}

                      {/* Quiet Target Alias / Group Indicator */}
                      {(() => {
                        const primaryLower = activeMailbox?.primary_email.toLowerCase();

                        if (activeFolder === 'sent' || email.folder === 'sent') {
                          // For sent emails: show sender alias if sent via an alias, or group recipient if sent to a group
                          const fromEmail = email.from?.email?.toLowerCase();
                          if (fromEmail && fromEmail !== primaryLower) {
                            return (
                              <div className="pt-0.5 flex items-center gap-1 font-mono text-[11px] font-medium text-slate-500">
                                <AtSign className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                                <span>{email.from.email}</span>
                              </div>
                            );
                          }
                          const sentGroup = [
                            ...(email.to || []).map((t) => (t.email || '').trim().toLowerCase()),
                            ...(email.cc || []).map((c) => (c.email || '').trim().toLowerCase()),
                          ].find((addr) => groupEmailSet.has(addr));
                          if (sentGroup) {
                            return (
                              <div className="pt-0.5 flex items-center gap-1 font-mono text-[11px] font-medium text-zinc-900">
                                <Users className="w-2.5 h-2.5 text-zinc-900 shrink-0" />
                                <span>{sentGroup}</span>
                              </div>
                            );
                          }
                          return null;
                        }

                        // For incoming emails: show group or alias badge when received via a group/alias
                        const match = resolveEmailAliasOrGroup(email);
                        if (match?.kind === 'group') {
                          return (
                            <div className="pt-0.5 flex items-center gap-1 font-mono text-[11px] font-medium text-zinc-900">
                              <Users className="w-2.5 h-2.5 text-zinc-900 shrink-0" />
                              <span>{match.address}</span>
                            </div>
                          );
                        }
                        if (match?.kind === 'alias') {
                          return (
                            <div className="pt-0.5 flex items-center gap-1 font-mono text-[11px] font-medium text-slate-500">
                              <AtSign className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                              <span>{match.address}</span>
                            </div>
                          );
                        }
                        return null;
                      })()}
                    </div>
                  </div>
                );
              })
            )}


          </div>

          {/* Reading Pane Column */}
          <div
            className={cn(
              'flex-1 flex flex-col min-w-0 h-full overflow-y-auto bg-white',
              !selectedEmailId && routeThreadStatus === 'idle' && !unknownFolderSlug && 'hidden md:flex'
            )}
          >
            {unknownFolderSlug ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-900">Folder unavailable</p>
                <p className="text-xs text-slate-500 max-w-sm">
                  The folder <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">{unknownFolderSlug}</span> does not exist in this mailbox.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => router.push('/mail/inbox')}
                  className="bg-slate-900 text-white hover:bg-slate-800"
                >
                  Open inbox
                </Button>
              </div>
            ) : routeThreadStatus === 'unavailable' && !selectedEmail ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-900">Conversation unavailable</p>
                <p className="text-xs text-slate-500 max-w-sm">
                  This conversation could not be loaded or is no longer available in your mailbox.
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setRouteThreadRetryNonce((n) => n + 1)}
                  >
                    Retry
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => router.push('/mail/inbox')}
                    className="bg-slate-900 text-white hover:bg-slate-800"
                  >
                    Open inbox
                  </Button>
                </div>
              </div>
            ) : (routeThreadStatus === 'loading' || (selectedEmailId && (isEmailsLoading || isRefreshing))) && !selectedEmail ? (
              <div className="flex-1 flex flex-col p-6 max-w-4xl space-y-6 animate-pulse">
                <div className="space-y-2 pb-4 border-b border-zinc-200">
                  <div className="h-6 w-2/3 bg-slate-200 rounded" />
                  <div className="h-4 w-1/3 bg-slate-100 rounded" />
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-slate-200" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-4 w-40 bg-slate-200 rounded" />
                    <div className="h-3 w-56 bg-slate-100 rounded" />
                  </div>
                </div>
                <div className="space-y-2.5 pt-4">
                  <div className="h-3.5 w-full bg-slate-100 rounded" />
                  <div className="h-3.5 w-5/6 bg-slate-100 rounded" />
                  <div className="h-3.5 w-4/6 bg-slate-100 rounded" />
                  <div className="h-3.5 w-3/4 bg-slate-100 rounded" />
                </div>
              </div>
            ) : !selectedEmail ? (
              <div className="flex-1 flex items-center justify-center p-8 text-center text-zinc-400">
                <p className="text-xs">Select an email from the list to view its contents.</p>
              </div>
            ) : (
              <div className="flex-1 flex flex-col p-4 sm:p-6 max-w-4xl space-y-4 sm:space-y-6">
                {/* Mobile Reading Pane App Bar */}
                <div className="md:hidden sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-zinc-200/90 -mx-4 -mt-4 px-3 py-2 flex items-center justify-between gap-1 shrink-0 mb-2 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => {
                      if (threadOpenedInAppRef.current) {
                        threadOpenedInAppRef.current = false;
                        router.back();
                      } else {
                        const targetFolder = selectedEmail.folder || activeFolder || 'inbox';
                        router.push(`/mail/${targetFolder}`);
                      }
                    }}
                    className="inline-flex items-center gap-1 py-1.5 px-2 -ml-1 rounded-lg text-xs font-semibold text-slate-800 hover:text-slate-950 hover:bg-slate-100 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                    <span className="capitalize">{selectedEmail.folder || activeFolder}</span>
                  </button>

                  <div className="flex items-center gap-0.5">
                    {/* Archive / Unarchive / Not Spam */}
                    {selectedEmail.folder === 'spam' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleThreadMove('inbox', 'Moved to Inbox (Marked as not spam)')}
                          className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 transition-colors"
                          title="Not spam"
                        >
                          <ShieldCheck className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={handleThreadDestroy}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 transition-colors"
                          title="Delete forever"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    ) : selectedEmail.folder === 'trash' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleThreadMove('inbox', 'Restored from trash to inbox')}
                          className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 transition-colors"
                          title="Move to inbox"
                        >
                          <Inbox className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={handleThreadDestroy}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 transition-colors"
                          title="Delete forever"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    ) : selectedEmail.folder === 'archive' ? (
                      <button
                        type="button"
                        onClick={() => handleThreadMove('inbox', 'Moved to inbox (Unarchived)')}
                        className="p-1.5 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-100 transition-colors"
                        title="Move to inbox"
                      >
                        <Inbox className="w-4 h-4" />
                      </button>
                    ) : (
                      selectedEmail.folder !== 'drafts' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleThreadMove('spam', 'Reported as spam')}
                            className="p-1.5 rounded-lg text-slate-600 hover:text-amber-700 hover:bg-amber-50 transition-colors"
                            title="Report spam"
                          >
                            <AlertOctagon className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleThreadMove('archive', 'Archived conversation')}
                            className="p-1.5 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-100 transition-colors"
                            title="Archive"
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                        </>
                      )
                    )}

                    {/* Delete / Trash */}
                    {selectedEmail.folder !== 'trash' &&
                      selectedEmail.folder !== 'spam' &&
                      selectedEmail.folder !== 'drafts' && (
                      <button
                        type="button"
                        onClick={() => handleThreadMove('trash', 'Moved to trash')}
                        className="p-1.5 rounded-lg text-slate-600 hover:text-red-600 hover:bg-red-50 transition-colors"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}

                    {/* Star / Unstar */}
                    <button
                      type="button"
                      onClick={handleThreadStarToggle}
                      className="p-1.5 rounded-lg text-slate-600 hover:text-amber-500 hover:bg-slate-100 transition-colors"
                      title={isThreadStarred ? 'Starred' : 'Not starred'}
                    >
                      <Star
                        className={cn(
                          'w-4 h-4',
                          isThreadStarred ? 'text-amber-500 fill-amber-500' : 'text-slate-500'
                        )}
                      />
                    </button>

                    {/* Mark Read / Unread */}
                    <button
                      type="button"
                      onClick={handleThreadReadToggle}
                      className="p-1.5 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-100 transition-colors"
                      title={isThreadUnread ? 'Mark as read' : 'Mark as unread'}
                    >
                      {isThreadUnread ? (
                        <MailOpen className="w-4 h-4" />
                      ) : (
                        <Mail className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Conversation Header & Action Row */}
                <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 md:gap-4 pb-4 border-b border-zinc-200/80">
                  <div className="w-full md:w-auto min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                      {isCurrentEmailReply && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-900 bg-zinc-100 border border-zinc-200 px-2.5 py-0.5 rounded-full shrink-0">
                          <Reply className="w-3 h-3 text-zinc-900" />
                          <span>Reply</span>
                        </span>
                      )}
                      {activeThreadEmails.length > 1 && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 bg-slate-100 border border-slate-200/80 px-2.5 py-0.5 rounded-full shrink-0">
                          <MessageSquare className="w-3 h-3 text-slate-500" />
                          <span>
                            Message {Math.max(1, activeThreadEmails.findIndex((e) => e.id === selectedEmail.id) + 1)} of {activeThreadEmails.length} in thread
                          </span>
                        </span>
                      )}
                    </div>
                    <h1 className="text-[17px] sm:text-lg font-semibold text-zinc-900 tracking-tight leading-snug break-words">
                      {selectedEmail.subject || '(No Subject)'}
                    </h1>
                  </div>

                  {/* Message Action Strip */}
                  <div className="flex flex-wrap items-center gap-1.5 md:gap-1 md:shrink-0">
                    {/* DRAFTS VIEW: Only Resume Draft & Discard Draft */}
                    {selectedEmail.folder === 'drafts' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openComposeDraft(selectedEmail)}
                          className="h-8 px-2.5 rounded border border-zinc-300 bg-zinc-100 text-xs font-semibold text-zinc-900 hover:bg-zinc-200 flex items-center gap-1.5 transition-colors shadow-2xs"
                          title="Resume draft"
                        >
                          <FileEdit className="w-3.5 h-3.5 text-zinc-900" />
                          <span>Resume Draft</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            discardDraft(selectedEmail.id);
                            setSelectedEmailId(null);
                            toast({ title: 'Draft discarded' });
                          }}
                          className="h-8 px-2.5 rounded border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 flex items-center gap-1.5 transition-colors shadow-2xs"
                          title="Discard draft"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-red-600" />
                          <span>Discard Draft</span>
                        </button>
                      </>
                    ) : selectedEmail.folder === 'trash' ? (
                      /* TRASH VIEW: Recover to inbox & Delete forever */
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleThreadMove('inbox', 'Restored from trash to inbox')
                          }
                          className="h-8 px-2.5 rounded border border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 flex items-center gap-1.5 transition-colors shadow-2xs"
                          title="Restore to inbox"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="hidden sm:inline">Recover</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleThreadDestroy}
                          className="h-8 px-2.5 rounded border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 flex items-center gap-1.5 transition-colors shadow-2xs"
                          title="Delete forever"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-red-600" />
                          <span>Delete forever</span>
                        </button>
                      </>
                    ) : (
                      /* NORMAL FOLDERS (Inbox, Sent, Starred, Archive, Spam) */
                      <>
                        {/* Reply / Reply All based on Default Reply Preference */}
                        <button
                          type="button"
                          onClick={() => openSmartReply(selectedEmail)}
                          className="h-8 px-2.5 rounded border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-100 hover:text-slate-950 flex items-center gap-1.5 transition-colors shadow-2xs"
                          title={defaultReplyPref === 'reply_all' ? 'Reply all' : 'Reply'}
                        >
                          {defaultReplyPref === 'reply_all' ? (
                            <ReplyAll className="w-3.5 h-3.5" />
                          ) : (
                            <Reply className="w-3.5 h-3.5" />
                          )}
                          <span className="hidden sm:inline">
                            {defaultReplyPref === 'reply_all' ? 'Reply all' : 'Reply'}
                          </span>
                        </button>

                        {/* Forward */}
                        <button
                          type="button"
                          onClick={() => openSmartForward(latestThreadMessage || selectedEmail)}
                          className="h-8 px-2.5 rounded border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-100 hover:text-slate-950 flex items-center gap-1.5 transition-colors shadow-2xs"
                          title="Forward"
                        >
                          <Forward className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Forward</span>
                        </button>

                        {/* Star / Unstar (Thread-level) */}
                        <button
                          type="button"
                          onClick={handleThreadStarToggle}
                          className="h-8 w-8 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-950 flex items-center justify-center transition-colors shadow-2xs"
                          title={isThreadStarred ? 'Unstar conversation' : 'Star conversation'}
                        >
                          <Star
                            className={cn(
                              'w-3.5 h-3.5',
                              isThreadStarred && 'fill-amber-400 text-amber-500'
                            )}
                          />
                        </button>

                        {/* Mark as Unread / Read (Thread-level) */}
                        <button
                          type="button"
                          onClick={handleThreadReadToggle}
                          className="h-8 w-8 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-950 flex items-center justify-center transition-colors shadow-2xs"
                          title={isThreadUnread ? 'Mark conversation as read' : 'Mark conversation as unread'}
                        >
                          {isThreadUnread ? (
                            <MailOpen className="w-3.5 h-3.5" />
                          ) : (
                            <Mail className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {/* Unsnooze (when viewing a snoozed thread) */}
                        {(selectedEmail.folder === 'snoozed' || activeFolder === 'snoozed') && (
                          <button
                            type="button"
                            onClick={handleThreadUnsnooze}
                            className="h-8 px-2.5 rounded border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 flex items-center gap-1.5 text-xs font-semibold transition-colors shadow-2xs"
                            title="Unsnooze and move back to Inbox"
                          >
                            <Inbox className="w-3.5 h-3.5 text-amber-700" />
                            <span>Unsnooze</span>
                          </button>
                        )}

                        {/* Snooze Thread */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className="h-8 w-8 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-950 flex items-center justify-center transition-colors shadow-2xs"
                              title={
                                selectedEmail.folder === 'snoozed' || activeFolder === 'snoozed'
                                  ? 'Reschedule snooze'
                                  : 'Snooze thread'
                              }
                            >
                              <Clock className="w-3.5 h-3.5 text-slate-600" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-60 text-xs">
                            <div className="px-2 py-1 text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
                              Snooze until...
                            </div>
                            <DropdownMenuItem onClick={() => handleThreadSnooze('today_evening')}>
                              Later today &middot; 6:00 PM
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleThreadSnooze('tomorrow_morning')}>
                              Tomorrow &middot; 8:00 AM
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleThreadSnooze('this_weekend')}>
                              This weekend &middot; Sat 9:00 AM
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleThreadSnooze('next_week')}>
                              Next week &middot; Mon 8:00 AM
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <div
                              className="p-2 space-y-1.5"
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => e.stopPropagation()}
                            >
                              <div className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
                                Pick date &amp; time
                              </div>
                              <input
                                type="datetime-local"
                                value={customSnoozeInput}
                                onChange={(e) => setCustomSnoozeInput(e.target.value)}
                                className="w-full rounded border border-zinc-200 px-2 py-1 text-[11px] text-zinc-800 bg-white focus:outline-none focus:ring-1 focus:ring-zinc-900"
                              />
                              <button
                                type="button"
                                onClick={() => handleThreadSnooze(new Date(customSnoozeInput))}
                                className="w-full rounded bg-zinc-950 hover:bg-zinc-800 text-white py-1 text-[11px] font-semibold transition-colors"
                              >
                                Snooze
                              </button>
                            </div>
                          </DropdownMenuContent>
                        </DropdownMenu>

                        {/* Not Spam / Report Spam Button */}
                        {selectedEmail.folder === 'spam' ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleThreadMove('inbox', 'Moved to Inbox (Marked as not spam)')
                            }
                            className="h-8 px-2.5 rounded border border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 flex items-center gap-1.5 transition-colors shadow-2xs"
                            title="Mark as not spam"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Not spam</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleThreadMove('spam', 'Reported as spam')}
                            className="h-8 w-8 rounded border border-slate-300 text-slate-700 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200 flex items-center justify-center transition-colors shadow-2xs"
                            title="Report spam"
                          >
                            <AlertOctagon className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {/* Archive / Unarchive (Thread-level, hidden in Spam) */}
                        {selectedEmail.folder !== 'spam' &&
                          (selectedEmail.folder === 'archive' ? (
                            <button
                              type="button"
                              onClick={() => handleThreadMove('inbox', 'Moved to inbox (Unarchived)')}
                              className="h-8 px-2.5 rounded border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-100 hover:text-slate-950 flex items-center gap-1.5 transition-colors shadow-2xs"
                              title="Move to inbox"
                            >
                              <Inbox className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Unarchive</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleThreadMove('archive', 'Archived conversation')}
                              className="h-8 w-8 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-950 flex items-center justify-center transition-colors shadow-2xs"
                              title="Archive"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          ))}

                        {/* Trash (Thread-level) */}
                        <button
                          type="button"
                          onClick={() => handleThreadMove('trash', 'Moved conversation to trash')}
                          className="h-8 w-8 rounded border border-slate-300 text-slate-700 hover:text-red-600 hover:bg-slate-100 flex items-center justify-center transition-colors shadow-2xs"
                          title="Delete conversation"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}

                    {/* More Options Dropdown */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="h-8 w-8 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-950 flex items-center justify-center transition-colors shadow-2xs"
                          title="More options"
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52 bg-white border border-slate-200 shadow-md p-1 rounded-lg">
                        {selectedEmail.folder === 'drafts' ? (
                          <>
                            <DropdownMenuItem
                              onClick={() => openComposeDraft(selectedEmail)}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <FileEdit className="w-3.5 h-3.5 text-zinc-900 transition-colors" />
                              <span>Resume draft</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => downloadMessageAsHtml(selectedEmail)}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <Download className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                              <span>Download draft (.html)</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator className="my-1 border-slate-100" />
                            <DropdownMenuItem
                              onClick={() => {
                                permanentlyDeleteEmails([selectedEmail.id]);
                                setSelectedEmailId(null);
                                toast({ title: 'Draft discarded' });
                              }}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-red-600 font-medium hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-red-600 transition-colors" />
                              <span>Discard draft</span>
                            </DropdownMenuItem>
                          </>
                        ) : selectedEmail.folder === 'trash' ? (
                          <>
                            <DropdownMenuItem
                              onClick={() => handleThreadMove('inbox', 'Restored from trash')}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <RotateCcw className="w-3.5 h-3.5 text-emerald-600 transition-colors" />
                              <span>Recover from trash</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => downloadMessageAsEml(selectedEmail)}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <Download className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                              <span>Download message (.eml)</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => downloadMessageAsHtml(selectedEmail)}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <Download className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                              <span>Download message (.html)</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => saveMessageAsPdf(selectedEmail)}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <Printer className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                              <span>Print / Save as PDF</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                setSecurityEmail(selectedEmail);
                                setIsSecurityModalOpen(true);
                              }}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 transition-colors" />
                              <span>Show security details</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator className="my-1 border-slate-100" />
                            <DropdownMenuItem
                              onClick={handleThreadDestroy}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-red-600 font-medium hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-red-600 transition-colors" />
                              <span>Delete forever</span>
                            </DropdownMenuItem>
                          </>
                        ) : (
                          <>
                            <DropdownMenuItem
                              onClick={handleThreadReadToggle}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <Mail className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                              <span>{isThreadUnread ? 'Mark as read' : 'Mark as unread'}</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => downloadMessageAsEml(selectedEmail)}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <Download className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                              <span>Download message (.eml)</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => downloadMessageAsHtml(selectedEmail)}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <Download className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                              <span>Download message (.html)</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => saveMessageAsPdf(selectedEmail)}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <Printer className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                              <span>Print / Save as PDF</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => {
                                setSecurityEmail(selectedEmail);
                                setIsSecurityModalOpen(true);
                              }}
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 transition-colors" />
                              <span>Show security details</span>
                            </DropdownMenuItem>

                            <DropdownMenuSeparator className="my-1 border-slate-100" />

                            {selectedEmail.folder === 'spam' ? (
                              <DropdownMenuItem
                                onClick={() =>
                                  handleThreadMove('inbox', 'Moved to Inbox (Marked as not spam)')
                                }
                                className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700 font-medium"
                              >
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 transition-colors" />
                                <span>Mark as not spam</span>
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                onClick={() => handleThreadMove('spam', 'Reported as spam')}
                                className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700 font-medium"
                              >
                                <AlertOctagon className="w-3.5 h-3.5 text-amber-600 transition-colors" />
                                <span>Report spam</span>
                              </DropdownMenuItem>
                            )}

                            {selectedEmail.from?.email && (
                              isSenderBlocked(selectedEmail.from.email) ? (
                                <DropdownMenuItem
                                  onClick={() => void handleUnblockSender(selectedEmail.from.email)}
                                  className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700 font-medium"
                                >
                                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 transition-colors" />
                                  <span className="truncate max-w-[180px]">
                                    Unblock &ldquo;{selectedEmail.from.name || selectedEmail.from.email}&rdquo;
                                  </span>
                                </DropdownMenuItem>
                              ) : (
                                <DropdownMenuItem
                                  onClick={() => void handleBlockSender(selectedEmail.from.email)}
                                  className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700 font-medium"
                                >
                                  <Ban className="w-3.5 h-3.5 text-rose-600 transition-colors" />
                                  <span className="truncate max-w-[180px]">
                                    Block &ldquo;{selectedEmail.from.name || selectedEmail.from.email}&rdquo;
                                  </span>
                                </DropdownMenuItem>
                              )
                            )}

                            {selectedEmail.folder === 'archive' ? (
                              <DropdownMenuItem
                                onClick={() => handleThreadMove('inbox', 'Moved to inbox')}
                                className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                              >
                                <Inbox className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                                <span>Move to inbox (Unarchive)</span>
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                onClick={() => handleThreadMove('archive', 'Archived conversation')}
                                className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                              >
                                <Archive className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                                <span>Archive</span>
                              </DropdownMenuItem>
                            )}

                            <DropdownMenuItem
                              onClick={() =>
                                handleThreadMove('trash', 'Moved conversation to trash')
                              }
                              className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-red-500 transition-colors" />
                              <span>Move to trash</span>
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {/* Gmail-Style Trash Notice Banner */}
                {selectedEmail.folder === 'trash' && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-100/90 border border-slate-200 text-xs text-slate-800">
                    <div className="flex items-center gap-2.5">
                      <Trash2 className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>
                        <strong>This conversation is in Trash.</strong> You can recover it to your Inbox or delete it forever.
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleThreadMove('inbox', 'Restored from trash to inbox')
                        }
                        className="px-2.5 py-1 rounded-md bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 font-semibold transition-colors"
                      >
                        Recover to inbox
                      </button>
                      <button
                        type="button"
                        onClick={handleThreadDestroy}
                        className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white font-semibold transition-colors"
                      >
                        Delete forever
                      </button>
                    </div>
                  </div>
                )}

                {/* Shared Mailbox Access Level Banner */}
                {selectedSharedMailbox && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                    <div className="flex items-center gap-2">
                      <Inbox className="w-4 h-4 text-slate-600 shrink-0" />
                      <span>
                        Viewing shared mailbox <strong className="font-mono">{normalizeAddress(selectedSharedMailbox.email)}</strong>
                      </span>
                    </div>
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded-full text-[10px] font-semibold',
                        selectedSharedMailbox.accessLevel === 'FULL_ACCESS'
                          ? 'bg-emerald-100 text-emerald-800'
                          : selectedSharedMailbox.accessLevel === 'SEND_AS'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-amber-100 text-amber-800'
                      )}
                    >
                      {selectedSharedMailbox.accessLevel === 'FULL_ACCESS'
                        ? 'Full Access (Read & Send As)'
                        : selectedSharedMailbox.accessLevel === 'SEND_AS'
                        ? 'Send As Only'
                        : 'Read Only'}
                    </span>
                  </div>
                )}

                {/* Gmail-Style Blocked Sender Banner */}
                {isSenderBlocked(selectedEmail.from?.email) && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-rose-50/90 border border-rose-200 text-xs text-rose-950">
                    <div className="flex items-center gap-2.5">
                      <Ban className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>
                        <strong>Be careful with this message.</strong> You blocked messages from{' '}
                        <span className="font-mono font-semibold">{selectedEmail.from?.email}</span>.
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleUnblockSender(selectedEmail.from?.email)}
                        className="px-2.5 py-1 rounded-md bg-white border border-rose-300 text-rose-900 hover:bg-rose-100 font-semibold transition-colors"
                      >
                        Unblock sender
                      </button>
                    </div>
                  </div>
                )}

                {/* Gmail-Style Spam Warning Banner */}
                {selectedEmail.folder === 'spam' && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-950">
                    <div className="flex items-center gap-2.5">
                      <AlertOctagon className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        <strong>Why is this message in spam?</strong> It was marked as spam or matched your spam filter.
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleThreadMove('inbox', 'Moved to Inbox (Marked as not spam)')
                        }
                        className="px-2.5 py-1 rounded-md bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 font-semibold transition-colors"
                      >
                        Report not spam
                      </button>
                      <button
                        type="button"
                        onClick={handleThreadDestroy}
                        className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white font-semibold transition-colors"
                      >
                        Delete forever
                      </button>
                    </div>
                  </div>
                )}

                {/* Gmail-style Snoozed Banner */}
                {(selectedEmail.folder === 'snoozed' || activeFolder === 'snoozed') && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-amber-200 bg-amber-50/90 text-xs text-amber-900">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                      <span>
                        {selectedEmail.snoozedUntil
                          ? `Snoozed until ${new Date(selectedEmail.snoozedUntil).toLocaleString([], {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}.`
                          : 'This conversation is snoozed.'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleThreadUnsnooze}
                      className="px-2.5 py-1 rounded-md bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 font-semibold transition-colors"
                    >
                      Unsnooze
                    </button>
                  </div>
                )}

                {/* Gmail-style Threaded Conversation Stack */}
                {activeThreadEmails.length > 1 && (
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-lg border border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold text-slate-700">
                    <span className="flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-zinc-900" />
                      <span>Conversation ({activeThreadEmails.length} messages)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const allExpanded = activeThreadEmails.every((m) =>
                          expandedThreadIds.has(m.id)
                        );
                        if (allExpanded) {
                          const latestId = activeThreadEmails[activeThreadEmails.length - 1].id;
                          setExpandedThreadIds(new Set([latestId]));
                        } else {
                          setExpandedThreadIds(new Set(activeThreadEmails.map((m) => m.id)));
                        }
                      }}
                      className="text-[11px] font-medium text-zinc-900 hover:underline"
                    >
                      {activeThreadEmails.every((m) => expandedThreadIds.has(m.id))
                        ? "Collapse all"
                        : "Expand all"}
                    </button>
                  </div>
                )}

                <div className="space-y-3">
                  {(activeThreadEmails.length > 0 ? activeThreadEmails : [selectedEmail]).map(
                    (threadMsg, idx, arr) => {
                      const isExpanded =
                        arr.length === 1 || expandedThreadIds.has(threadMsg.id);
                      const senderDisplay =
                        threadMsg.from.name || threadMsg.from.email || "Unknown";
                      const senderInitial = senderDisplay.charAt(0).toUpperCase();

                      if (!isExpanded) {
                        return (
                          <div
                            key={threadMsg.id}
                            onClick={() =>
                              setExpandedThreadIds((prev) => {
                                const next = new Set(prev);
                                next.add(threadMsg.id);
                                return next;
                              })
                            }
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200/90 bg-slate-50/70 hover:bg-white cursor-pointer transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-xs font-semibold shrink-0">
                                {senderInitial}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-semibold text-slate-900 truncate">
                                    {senderDisplay}
                                  </span>
                                  {idx > 0 && (
                                    <Reply className="w-3 h-3 text-zinc-700 shrink-0" />
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {threadMsg.snippet || threadMsg.bodyText || "(No preview)"}
                                </p>
                              </div>
                            </div>
                            <div
                              className="flex items-center gap-2 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  toggleEmailStar(threadMsg.id);
                                  toast({
                                    title: threadMsg.isFlagged
                                      ? "Removed star from message"
                                      : "Starred message",
                                  });
                                }}
                                title={threadMsg.isFlagged ? "Unstar message" : "Star message"}
                                className="p-1 rounded hover:bg-slate-200/70 text-slate-400 hover:text-amber-500 transition-colors"
                              >
                                <Star
                                  className={cn(
                                    "w-3.5 h-3.5",
                                    threadMsg.isFlagged && "fill-amber-400 text-amber-500"
                                  )}
                                />
                              </button>
                              <span className="font-mono text-[11px] text-slate-500">
                                {formatChatListDate(threadMsg.receivedAt)}
                              </span>
                            </div>
                          </div>
                        );
                      }

                      const toList = threadMsg.to || [];
                      return (
                        <div
                          key={threadMsg.id}
                          className={cn(
                            "rounded-xl border bg-white p-4 space-y-3 transition-shadow",
                            arr.length > 1
                              ? "border-slate-200/90 shadow-2xs"
                              : "border-transparent p-0"
                          )}
                        >
                          {/* Message Header */}
                          <div
                            onClick={() => {
                              if (arr.length <= 1) return;
                              setExpandedThreadIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(threadMsg.id)) next.delete(threadMsg.id);
                                else next.add(threadMsg.id);
                                return next;
                              });
                            }}
                            className={cn(
                              "flex items-start justify-between gap-3 text-xs",
                              arr.length > 1 && "cursor-pointer"
                            )}
                          >
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              <div className="w-8 h-8 rounded-full bg-zinc-100 text-zinc-900 border border-zinc-200 flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5">
                                {senderInitial}
                              </div>
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-semibold text-slate-950 text-sm">
                                    {senderDisplay}
                                  </span>
                                  <span className="font-mono text-slate-500 text-xs">
                                    &lt;{threadMsg.from.email}&gt;
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 text-xs text-slate-600 flex-wrap">
                                  <span className="font-medium text-slate-700">to:</span>
                                  <span>
                                    {toList.length === 0
                                      ? threadMsg.folder === "drafts"
                                        ? "(no recipient)"
                                        : threadMsg.deliveredTo || "me"
                                      : toList
                                          .slice(0, 3)
                                          .map((r) => r.name || r.email)
                                          .join(", ")}
                                    {toList.length > 3 && ` +${toList.length - 3} more`}
                                  </span>
                                  {(() => {
                                    const match = resolveEmailAliasOrGroup(threadMsg);
                                    if (!match) return null;
                                    return match.kind === 'group' ? (
                                      <span
                                        className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-zinc-900 bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded"
                                        title={`Delivered via group ${match.address}`}
                                      >
                                        <Users className="w-3 h-3 text-zinc-900 shrink-0" />
                                        <span>{match.address}</span>
                                      </span>
                                    ) : (
                                      <span
                                        className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded"
                                        title={`Delivered via alias ${match.address}`}
                                      >
                                        <AtSign className="w-3 h-3 text-slate-500 shrink-0" />
                                        <span>{match.address}</span>
                                      </span>
                                    );
                                  })()}
                                  {threadMsg.id === selectedEmail.id && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setShowRecipientsDetails((prev) => !prev);
                                      }}
                                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 px-1.5 py-0.5 rounded bg-slate-100/80 hover:bg-slate-200/70 transition-colors"
                                    >
                                      <span>Details</span>
                                      <ChevronDown
                                        className={cn(
                                          "w-3 h-3 transition-transform",
                                          showRecipientsDetails && "rotate-180"
                                        )}
                                      />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div
                              className="flex items-center gap-1.5 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {threadMsg.folder === "sent" && threadMsg.dispositionNotificationTo && (
                                <span
                                  title={`Read receipt requested for ${threadMsg.dispositionNotificationTo}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-medium"
                                >
                                  <CheckCheck className="w-3 h-3 text-zinc-900" />
                                  <span>Read receipt requested</span>
                                </span>
                              )}
                              <span className="font-mono text-slate-500 text-[11px] mr-1">
                                {formatFullDate(threadMsg.receivedAt)}
                              </span>
                              {arr.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      toggleEmailStar(threadMsg.id);
                                      toast({
                                        title: threadMsg.isFlagged
                                          ? "Removed star from message"
                                          : "Starred message",
                                      });
                                    }}
                                    title={threadMsg.isFlagged ? "Unstar message" : "Star message"}
                                    className="h-7 w-7 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-amber-500 flex items-center justify-center transition-colors"
                                  >
                                    <Star
                                      className={cn(
                                        "w-3.5 h-3.5",
                                        threadMsg.isFlagged && "fill-amber-400 text-amber-500"
                                      )}
                                    />
                                  </button>
                                  {threadMsg.folder === "drafts" ? (
                                    <button
                                      type="button"
                                      onClick={() => openComposeDraft(threadMsg)}
                                      title="Resume draft"
                                      className="h-7 px-2.5 rounded-md border border-zinc-200 bg-zinc-100 hover:bg-zinc-200 text-zinc-900 flex items-center gap-1 text-[11px] font-semibold transition-colors"
                                    >
                                      <FileEdit className="w-3 h-3" />
                                      <span>Resume Draft</span>
                                    </button>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openSmartReply(threadMsg, "reply")}
                                        title="Reply"
                                        className="h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center gap-1 text-[11px] font-medium transition-colors"
                                      >
                                        <Reply className="w-3 h-3" />
                                        <span className="hidden sm:inline">Reply</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openSmartReply(threadMsg, "reply_all")}
                                        title="Reply all"
                                        className="h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center gap-1 text-[11px] font-medium transition-colors"
                                      >
                                        <ReplyAll className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openSmartForward(threadMsg)}
                                        title="Forward"
                                        className="h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center gap-1 text-[11px] font-medium transition-colors"
                                      >
                                        <Forward className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                </>
                              )}
                              {arr.length > 1 && (
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      type="button"
                                      title="Message actions"
                                      className="h-7 w-7 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center transition-colors"
                                    >
                                      <MoreVertical className="w-3.5 h-3.5" />
                                    </button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-48 bg-white border border-slate-200 shadow-md p-1 rounded-lg">
                                    <DropdownMenuItem
                                      onClick={() => {
                                        setSecurityEmail(threadMsg);
                                        setIsSecurityModalOpen(true);
                                      }}
                                      className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                                    >
                                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                                      <span>Show security details</span>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => {
                                        toggleEmailRead(threadMsg.id, false);
                                        setSelectedEmailId(null);
                                        toast({ title: "Marked unread from here" });
                                      }}
                                      className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                                    >
                                      <Mail className="w-3.5 h-3.5 text-slate-500" />
                                      <span>Mark unread from here</span>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => downloadMessageAsEml(threadMsg)}
                                      className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                                    >
                                      <Download className="w-3.5 h-3.5 text-slate-500" />
                                      <span>Download message (.eml)</span>
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator className="my-1 border-slate-100" />
                                    <DropdownMenuItem
                                      onClick={() => {
                                        if (threadMsg.folder === "trash") {
                                          permanentlyDeleteEmails([threadMsg.id]);
                                          toast({ title: "Message deleted forever" });
                                          return;
                                        }
                                        const prevFolder = threadMsg.folder || "inbox";
                                        moveEmailToFolder(threadMsg.id, "trash");
                                        toast({
                                          title: "Message moved to trash",
                                          action: (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                moveEmailToFolder(threadMsg.id, prevFolder);
                                                toast({ title: "Action undone" });
                                              }}
                                              className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-100"
                                            >
                                              Undo
                                            </button>
                                          ),
                                        });
                                      }}
                                      className="text-xs cursor-pointer gap-2 py-1.5 text-red-600"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 text-red-500" />
                                      <span>Delete this message</span>
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              )}
                            </div>
                          </div>

                          {/* Expandable Recipient Details Panel */}
                          {threadMsg.id === selectedEmail.id && showRecipientsDetails && (
                            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/90 text-xs space-y-2">
                              <div className="flex items-start gap-3">
                                <span className="w-16 text-slate-500 font-medium shrink-0">from:</span>
                                <span className="font-mono text-slate-800">
                                  {senderDisplay} &lt;{threadMsg.from.email}&gt;
                                </span>
                              </div>
                              <div className="flex items-start gap-3">
                                <span className="w-16 text-slate-500 font-medium shrink-0">to:</span>
                                <div className="flex flex-wrap gap-1.5">
                                  {(threadMsg.to || []).map((rcpt, rIdx) => (
                                    <span
                                      key={`${rcpt.email}-${rIdx}`}
                                      className="font-mono text-slate-700"
                                    >
                                      {rcpt.name ? `${rcpt.name} ` : ""}&lt;{rcpt.email}&gt;
                                      {rIdx < (threadMsg.to?.length || 0) - 1 ? "," : ""}
                                    </span>
                                  ))}
                                </div>
                              </div>
                              {threadMsg.cc && threadMsg.cc.length > 0 && (
                                <div className="flex items-start gap-3">
                                  <span className="w-16 text-slate-500 font-medium shrink-0">cc:</span>
                                  <div className="flex flex-wrap gap-1.5">
                                    {threadMsg.cc.map((rcpt, rIdx) => (
                                      <span
                                        key={`${rcpt.email}-${rIdx}`}
                                        className="font-mono text-slate-700"
                                      >
                                        {rcpt.name ? `${rcpt.name} ` : ""}&lt;{rcpt.email}&gt;
                                        {rIdx < (threadMsg.cc?.length || 0) - 1 ? "," : ""}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                              <div className="flex items-start gap-3 pt-1 border-t border-slate-200/60">
                                <span className="w-16 text-slate-500 font-medium shrink-0">date:</span>
                                <span className="font-mono text-slate-700">
                                  {formatFullDate(threadMsg.receivedAt)}
                                </span>
                              </div>
                              <div className="flex items-start gap-3">
                                <span className="w-16 text-slate-500 font-medium shrink-0">subject:</span>
                                <span className="font-medium text-slate-900">
                                  {threadMsg.subject || "(No Subject)"}
                                </span>
                              </div>
                            </div>
                          )}

                          {/* Spoofing / Authentication Warning Banner */}
                          {threadMsg.securityDetails &&
                            (threadMsg.securityDetails.spf === 'FAIL' ||
                              threadMsg.securityDetails.dkim === 'FAIL' ||
                              threadMsg.securityDetails.dmarc === 'FAIL') && (
                              <div className="mb-2 px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-red-900 flex items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2">
                                  <AlertOctagon className="w-4 h-4 text-red-600 shrink-0" />
                                  <span>
                                    Warning: Sender authentication failed (
                                    {[
                                      threadMsg.securityDetails.spf === 'FAIL' ? 'SPF' : null,
                                      threadMsg.securityDetails.dkim === 'FAIL' ? 'DKIM' : null,
                                      threadMsg.securityDetails.dmarc === 'FAIL' ? 'DMARC' : null,
                                    ]
                                      .filter(Boolean)
                                      .join(', ')}
                                    ). Be careful with links or attachments.
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSecurityEmail(threadMsg);
                                    setIsSecurityModalOpen(true);
                                  }}
                                  className="text-[11px] font-semibold underline shrink-0 hover:text-red-700"
                                >
                                  Details
                                </button>
                              </div>
                            )}

                          {/* Sandboxed Email Body with Auto-Height & Trim Toggle */}
                          <div className="pt-1">
                            {threadMsg.isSummaryOnly ? (
                              <div className="flex flex-wrap items-center gap-2 py-2 text-sm text-zinc-600" role="status">
                                {loadingThreadId ? "Loading message…" : (
                                  <>
                                    <span>The message body is unavailable.</span>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => void loadFullThread(threadMsg.threadId, threadMsg.id)}
                                    >
                                      Retry
                                    </Button>
                                  </>
                                )}
                              </div>
                            ) : (
                              <SandboxedEmailBody
                                html={threadMsg.bodyHtml}
                                text={threadMsg.bodyText}
                                compact={arr.length > 1}
                                attachments={threadMsg.attachments}
                              />
                            )}
                          </div>

                          {/* Per-Message Attachments */}
                          {threadMsg.attachments && threadMsg.attachments.length > 0 && (
                            <div className="pt-3 border-t border-zinc-200/80 space-y-2">
                              <div className="text-[11px] font-medium text-zinc-500">
                                Attachments ({threadMsg.attachments.length})
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {threadMsg.attachments.map((att) => {
                                  const downloadHref = att.blobId
                                    ? `/api/mail/attachments?blobId=${encodeURIComponent(att.blobId)}&name=${encodeURIComponent(att.name)}&type=${encodeURIComponent(att.type || 'application/octet-stream')}`
                                    : undefined;
                                  return (
                                    <div
                                      key={att.blobId || att.name}
                                      className="p-2.5 rounded border border-zinc-200 bg-zinc-50/60 flex items-center justify-between gap-2"
                                    >
                                      <div className="min-w-0">
                                        <p className="text-xs font-medium text-zinc-900 truncate">
                                          {att.name}
                                        </p>
                                        <p className="text-[10px] font-mono text-zinc-400 tabular-nums">
                                          {Math.max(1, Math.round(att.size / 1024))} KB
                                        </p>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        {downloadHref &&
                                          (/^image\//i.test(att.type || '') ||
                                            att.type === 'application/pdf' ||
                                            /\.(png|jpe?g|gif|webp|svg|pdf)$/i.test(att.name || '')) && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setPreviewAttachment({
                                                  name: att.name,
                                                  type: att.type || 'application/octet-stream',
                                                  url: `${downloadHref}&inline=1`,
                                                })
                                              }
                                              className="h-6 px-2 text-[11px] font-medium bg-white border border-zinc-200 rounded text-zinc-700 hover:bg-zinc-50 flex items-center gap-1 shrink-0 transition-colors"
                                            >
                                              <Eye className="w-2.5 h-2.5" />
                                              <span>Preview</span>
                                            </button>
                                          )}
                                        {downloadHref ? (
                                          <a
                                            href={downloadHref}
                                            download={att.name}
                                            className="h-6 px-2 text-[11px] font-medium bg-white border border-zinc-200 rounded text-zinc-700 hover:bg-zinc-50 flex items-center gap-1 shrink-0 transition-colors"
                                          >
                                            <Download className="w-2.5 h-2.5" />
                                            <span>Download</span>
                                          </a>
                                        ) : (
                                          <span className="text-[10px] text-zinc-400">Unavailable</span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    }
                  )}
                </div>

                {/* Inline Quick Reply Box (targets latest message in thread, hidden for drafts) */}
                {matchedReplyIdentity &&
                  latestThreadMessage &&
                  selectedEmail.folder !== 'drafts' &&
                  latestThreadMessage.folder !== 'drafts' &&
                  activeFolder !== 'drafts' && (
                  <div className="pt-4 border-t border-zinc-200/80 space-y-2">
                    <div className="flex items-center justify-between text-xs text-zinc-500">
                      <span>
                        Reply as{" "}
                        <strong className="text-zinc-800 font-medium">
                          {matchedReplyIdentity.name}
                        </strong>{" "}
                        <code className="font-mono text-zinc-600">
                          &lt;{matchedReplyIdentity.email}&gt;
                        </code>
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        to {latestThreadMessage.from.email}
                      </span>
                    </div>

                    <div className="rounded-lg border border-zinc-200 bg-white p-2.5 space-y-2.5 shadow-xs">
                      <textarea
                        rows={3}
                        value={quickReplyText}
                        onChange={(e) => setQuickReplyText(e.target.value)}
                        placeholder={`Reply to ${latestThreadMessage.from.name || latestThreadMessage.from.email}...`}
                        className="w-full text-xs text-zinc-800 placeholder:text-zinc-400 resize-none border-0 focus:outline-none focus:ring-0 leading-relaxed"
                      />
                      <div className="flex items-center justify-between pt-1 border-t border-zinc-100">
                        <button
                          type="button"
                          onClick={() => openSmartReply(latestThreadMessage, "reply")}
                          className="text-[11px] text-zinc-400 hover:text-zinc-700"
                        >
                          Expand composer
                        </button>
                        <button
                          type="button"
                          disabled={isSendingQuickReply || !quickReplyText.trim()}
                          onClick={async () => {
                            if (isSendingQuickReply || !quickReplyText.trim() || !matchedReplyIdentity) return;
                            setIsSendingQuickReply(true);
                            try {
                              const parentMsgId = latestThreadMessage.headers?.messageId?.trim();
                              const prevRefs = Array.isArray(latestThreadMessage.headers?.references)
                                ? latestThreadMessage.headers!.references
                                : [];
                              const nextRefs = parentMsgId
                                ? Array.from(new Set([...prevRefs, parentMsgId]))
                                : prevRefs;
                              const cleanOrig = (latestThreadMessage.bodyText || latestThreadMessage.snippet || "").trimEnd();
                              const quotedLines = cleanOrig
                                ? cleanOrig.split("\n").map((l) => `> ${l}`).join("\n")
                                : ">";
                              const quotedBlock = `On ${new Date(latestThreadMessage.receivedAt).toLocaleString()}, ${latestThreadMessage.from.name || latestThreadMessage.from.email} <${latestThreadMessage.from.email}> wrote:\n${quotedLines}`;

                              const res = await sendOutboundEmail({
                                fromIdentityId: matchedReplyIdentity.id,
                                to: [latestThreadMessage.from.email],
                                subject: latestThreadMessage.subject.toLowerCase().startsWith("re:")
                                  ? latestThreadMessage.subject
                                  : `Re: ${latestThreadMessage.subject}`,
                                bodyText: quickReplyText.trim(),
                                quotedText: quotedBlock,
                                inReplyTo: parentMsgId ? [parentMsgId] : [],
                                references: nextRefs,
                                threadId: latestThreadMessage.threadId || null,
                              });
                              if (res.ok) {
                                toast({
                                  title: "Reply sent",
                                  description: `Sent to ${latestThreadMessage.from.email}`,
                                });
                                setQuickReplyText("");
                              } else {
                                toast({
                                  title: "Could not send reply",
                                  description: res.smtpMessage,
                                  variant: "destructive",
                                });
                              }
                            } finally {
                              setIsSendingQuickReply(false);
                            }
                          }}
                          className="h-7 px-3 bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 text-white font-semibold text-xs rounded flex items-center gap-1.5 transition-colors"
                        >
                          <Send className="w-3 h-3" />
                          <span>{isSendingQuickReply ? "Sending..." : "Send reply"}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Bottom Docked Quick Action Bar for Mobile View */}
                <div className="md:hidden sticky bottom-0 z-20 bg-white/95 backdrop-blur-xs border-t border-zinc-200/90 -mx-4 -mb-4 px-3 py-2.5 flex items-center justify-around gap-2 bg-slate-50/90">
                  <button
                    type="button"
                    onClick={() => openSmartReply(selectedEmail)}
                    className="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 shadow-2xs transition-colors"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    <span>Reply</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openSmartForward(latestThreadMessage || selectedEmail)}
                    className="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 shadow-2xs transition-colors"
                  >
                    <Forward className="w-3.5 h-3.5" />
                    <span>Forward</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Floating Compose Action Button (Mobile Only: visible when list is active) */}
      {!selectedEmailId && (
        <button
          type="button"
          onClick={() => openComposeNew()}
          className="md:hidden fixed bottom-6 right-5 z-30 h-14 w-14 rounded-full bg-zinc-950 hover:bg-zinc-800 active:bg-zinc-900 text-white shadow-xl flex items-center justify-center p-3.5 transition-all active:scale-95"
          title="Compose new message"
          aria-label="Compose new message"
        >
          <Plus className="w-6 h-6 stroke-[2.5]" />
        </button>
      )}

      {/* Floating Compose Modal */}
      <FloatingComposeModal />

      {/* Google Mail-Style Comprehensive Settings Modal */}
      <GmailSettingsModal
        isOpen={isSettingsModalOpen}
        initialTab={settingsInitialTab}
        onClose={() => {
          setIsSettingsModalOpen(false);
          setSettingsInitialTab('general');
        }}
        onOpenRules={() => setIsRulesModalOpen(true)}
      />

      {/* User Database Details Modal */}
      <Dialog open={isProfileModalOpen} onOpenChange={setIsProfileModalOpen}>
        <DialogContent className="w-[94vw] sm:w-[92vw] max-w-lg h-auto max-h-[85vh] flex flex-col p-0 overflow-hidden bg-white text-zinc-900 border border-slate-200 shadow-2xl rounded-2xl [&>button]:hidden">
          <DialogHeader className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200 bg-slate-50/80 shrink-0 flex flex-row items-center justify-between gap-2.5 space-y-0 text-left">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-950 text-white flex items-center justify-center text-sm sm:text-base font-bold uppercase shrink-0 shadow-xs">
                {userDisplayName.charAt(0) || 'U'}
              </div>
              <div className="min-w-0 flex-1 text-left">
                <DialogTitle className="text-sm sm:text-base font-bold text-slate-950 truncate">
                  {userDisplayName}
                </DialogTitle>
                <DialogDescription className="text-[11px] sm:text-xs text-slate-600 font-mono font-medium truncate mt-0.5">
                  {userPrimaryEmail}
                </DialogDescription>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsProfileModalOpen(false);
                  logout();
                }}
                className="h-8 px-2.5 sm:px-3 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 hover:border-red-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shadow-2xs whitespace-nowrap shrink-0"
                title="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5 stroke-[2] shrink-0" />
                <span>Sign Out</span>
              </button>
              <button
                type="button"
                onClick={() => setIsProfileModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
                title="Close (Esc)"
              >
                <X className="w-5 h-5" />
                <span className="sr-only">Close</span>
              </button>
            </div>
          </DialogHeader>

          <div className="p-4 sm:p-6 space-y-4 text-xs flex-1 overflow-y-auto">
            {/* User Database Details Fields */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-100">
                <span className="text-slate-500 font-medium shrink-0">Account Name</span>
                <span className="font-semibold text-slate-950 truncate text-right">{userDisplayName}</span>
              </div>

              <div className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-100">
                <span className="text-slate-500 font-medium shrink-0">Primary Email</span>
                <span className="font-mono font-medium text-slate-900 truncate text-right">{userPrimaryEmail}</span>
              </div>

              <div className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-100">
                <span className="text-slate-500 font-medium shrink-0">Organization</span>
                <span className="font-semibold text-slate-950 truncate text-right">{orgDisplayName}</span>
              </div>

              <div className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-100">
                <span className="text-slate-500 font-medium shrink-0">Domain</span>
                <span className="font-mono font-medium text-slate-900 truncate text-right">
                  {currentUser?.orgDomain || orgDomains?.[0]?.domain_name || 'revlet.me'}
                </span>
              </div>

              <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500 font-medium">Organizational Unit</span>
                <span className="font-mono font-medium text-slate-900">
                  {currentUser?.orgUnitPath || activeMailbox?.department_group || '/'}
                </span>
              </div>

              <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500 font-medium">Account Status</span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Active
                </span>
              </div>

              {activeMailboxAliases.length > 0 && (
                <div className="py-1.5 space-y-2">
                  <span className="text-slate-500 font-medium block">
                    Assigned Aliases ({activeMailboxAliases.length})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {activeMailboxAliases.map((a) => (
                      <span
                        key={a.id}
                        className="px-2.5 py-0.5 rounded-md text-[11px] font-mono font-medium bg-slate-100 text-slate-800 border border-slate-200"
                      >
                        {a.alias_email}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {/* Update Password Option */}
              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsChangingPassword(!isChangingPassword);
                    setProfilePassError(null);
                    setProfilePassSuccess(null);
                  }}
                  className="w-full flex items-center justify-between py-2 text-xs font-semibold text-slate-800 hover:text-slate-950 transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-slate-500 stroke-[2]" />
                    <span>Change Mailbox Password</span>
                  </span>
                  <ChevronDown
                    className={cn(
                      "w-4 h-4 text-slate-400 transition-transform duration-200",
                      isChangingPassword && "rotate-180"
                    )}
                  />
                </button>

                {isChangingPassword && (
                  <form
                    onSubmit={handleUpdatePasswordInProfile}
                    className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3 animate-in fade-in"
                  >
                    {profilePassError && (
                      <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex items-start gap-2">
                        <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                        <span className="leading-tight">{profilePassError}</span>
                      </div>
                    )}
                    {profilePassSuccess && (
                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span className="leading-tight">{profilePassSuccess}</span>
                      </div>
                    )}

                    <div className="space-y-1">
                      <Label className="text-[11px] font-medium text-slate-700">Current Password</Label>
                      <div className="relative">
                        <Input
                          type={showProfileCurrentPass ? 'text' : 'password'}
                          value={profileCurrentPass}
                          onChange={(e) => setProfileCurrentPass(e.target.value)}
                          placeholder="Current password"
                          className="h-8 text-xs bg-white pr-8"
                        />
                        <button
                          type="button"
                          onClick={() => setShowProfileCurrentPass(!showProfileCurrentPass)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          {showProfileCurrentPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-[11px] font-medium text-slate-700">New Password</Label>
                      <div className="relative">
                        <Input
                          type={showProfileNewPass ? 'text' : 'password'}
                          value={profileNewPass}
                          onChange={(e) => setProfileNewPass(e.target.value)}
                          placeholder="At least 8 characters"
                          className="h-8 text-xs bg-white pr-8"
                        />
                        <button
                          type="button"
                          onClick={() => setShowProfileNewPass(!showProfileNewPass)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          {showProfileNewPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      <div className="pt-1 space-y-0.5 text-[10px]">
                        <div className={cn('flex items-center gap-1', profileNewPass.length >= 8 && profileNewPass.length <= 128 ? 'text-emerald-600' : 'text-slate-400')}>
                          <Check className="w-2.5 h-2.5" />
                          <span>8–128 characters</span>
                        </div>
                        <div className={cn('flex items-center gap-1', /[A-Za-z]/.test(profileNewPass) && /[\d\W_]/.test(profileNewPass) ? 'text-emerald-600' : 'text-slate-400')}>
                          <Check className="w-2.5 h-2.5" />
                          <span>Letter &amp; number or symbol</span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-[11px] font-medium text-slate-700">Confirm New Password</Label>
                      <div className="relative">
                        <Input
                          type={showProfileConfirmPass ? 'text' : 'password'}
                          value={profileConfirmPass}
                          onChange={(e) => setProfileConfirmPass(e.target.value)}
                          placeholder="Repeat new password"
                          className="h-8 text-xs bg-white pr-8"
                        />
                        <button
                          type="button"
                          onClick={() => setShowProfileConfirmPass(!showProfileConfirmPass)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          {showProfileConfirmPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <Button
                      type="submit"
                      size="sm"
                      disabled={isUpdatingProfilePass}
                      className="w-full h-8 text-xs bg-slate-900 hover:bg-slate-950 text-white font-medium rounded-lg"
                    >
                      {isUpdatingProfilePass ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                          <span>Updating...</span>
                        </>
                      ) : (
                        'Save New Password'
                      )}
                    </Button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Command Palette (Cmd+K) */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onSelectFolder={(folder) => {
          setActiveFolder(folder);
          setSelectedAliasFilter(null);
        }}
        onOpenCompose={() => openComposeNew()}
        onOpenRules={() => setIsRulesModalOpen(true)}
        onOpenShortcuts={() => setIsShortcutsHelpOpen(true)}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        onRefresh={handleManualRefresh}
        onEmptyTrash={() => {
          const trashIds = activeMailboxEmails
            .filter((e) => e.folder === 'trash')
            .map((e) => e.id);
          permanentlyDeleteEmails(trashIds);
          toast({ title: 'Trash emptied' });
        }}
        aliases={activeMailboxAliases.map((a) => a.alias_email)}
        onSelectAlias={(alias) => setSelectedAliasFilter(alias)}
      />

      {/* Shortcuts Help Modal (?) */}
      <ShortcutsHelpModal
        isOpen={isShortcutsHelpOpen}
        onClose={() => setIsShortcutsHelpOpen(false)}
      />

      {/* Visual Sieve Rule Builder Modal */}
      <SieveRuleBuilderModal
        isOpen={isRulesModalOpen}
        onClose={() => {
          setIsRulesModalOpen(false);
          setRuleInitialCriteria(undefined);
        }}
        initialCriteria={ruleInitialCriteria}
      />

      {/* Email Security Details Modal */}
      <SecurityDetailsModal
        email={securityEmail}
        isOpen={isSecurityModalOpen}
        onClose={() => {
          setIsSecurityModalOpen(false);
          setSecurityEmail(null);
        }}
      />

      {/* Inline Attachment Preview Modal */}
      <Dialog
        open={Boolean(previewAttachment)}
        onOpenChange={(open) => {
          if (!open) setPreviewAttachment(null);
        }}
      >
        <DialogContent className="max-w-4xl w-[94vw] max-h-[88vh] flex flex-col p-0 overflow-hidden bg-white">
          <DialogHeader className="px-4 py-3 border-b border-slate-200 flex flex-row items-center justify-between gap-3">
            <DialogTitle className="text-sm font-semibold text-slate-900 truncate">
              {previewAttachment?.name}
            </DialogTitle>
            {previewAttachment && (
              <a
                href={previewAttachment.url.replace(/&inline=1$/, '')}
                download={previewAttachment.name}
                className="h-7 px-3 rounded-md bg-zinc-900 text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-zinc-800 shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            )}
          </DialogHeader>
          <div className="flex-1 overflow-auto bg-slate-100 flex items-center justify-center p-4 min-h-[320px]">
            {previewAttachment &&
              (/^image\//i.test(previewAttachment.type) ||
                /\.(png|jpe?g|gif|webp|svg)$/i.test(previewAttachment.name)) ? (
              <img
                src={previewAttachment.url}
                alt={previewAttachment.name}
                className="max-w-full max-h-[72vh] object-contain rounded shadow-sm bg-white"
              />
            ) : previewAttachment ? (
              <iframe
                src={previewAttachment.url}
                title={previewAttachment.name}
                className="w-full h-[72vh] border-0 rounded bg-white"
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
