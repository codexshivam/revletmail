"use client";

import { useSecurityRequest } from './use-security-request';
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
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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
import { localMailDay } from '@/lib/mail-day';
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
  SquarePen,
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
  CalendarClock,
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
  WifiOff,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { sanitizeUserError } from '@/lib/sanitize-error';
import { normalizeMailPageSize } from '@/lib/mail-pagination';
import { SandboxedEmailBody } from './sandboxed-email-body';
import { DeliveryStatus } from './delivery-status';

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
  isOffline = false,
}: {
  initialEmails?: JmapEmail[];
  isOffline?: boolean;
}) {
  const security = useSecurityRequest();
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
  const isScheduledFolder = false;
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
  useEffect(() => {
    if (composeState.isOpen) {
      setIsSearchFocused(false);
      setIsSearchFilterOpen(false);
    }
  }, [composeState.isOpen]);

  const [isSearchingServer, setIsSearchingServer] = useState(false);
  const searchContainerRef = React.useRef<HTMLDivElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const searchSuggestionsRef = React.useRef<HTMLDivElement>(null);
  const [resolvedSearchQuery, setResolvedSearchQuery] = useState('');
  const [searchRetry, setSearchRetry] = useState(0);
  const pageSize = normalizeMailPageSize(userSettings?.pageSize);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'general' | 'accounts' | 'snippets' | 'password' | 'filters' | 'app-passwords' | 'signin-security' | 'data-privacy' | undefined>(undefined);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Scheduled messages synced into Sent folder & reading pane
  interface ScheduledMailItem {
    id: string;
    subject: string;
    to?: string[];
    cc?: string[];
    bcc?: string[];
    sendAt: string;
    status: 'scheduled' | 'dispatching' | 'failed';
    canRetry: boolean;
    hasDraft: boolean;
  }
  const [scheduledItems, setScheduledItems] = useState<ScheduledMailItem[]>([]);
  const [selectedScheduledId, setSelectedScheduledId] = useState<string | null>(null);
  const [scheduledDialog, setScheduledDialog] = useState<{ item: ScheduledMailItem; mode: 'time' | 'cancel' } | null>(null);
  const [scheduledTimeInput, setScheduledTimeInput] = useState('');
  const [scheduledBusy, setScheduledBusy] = useState(false);
  const [scheduledError, setScheduledError] = useState('');

  const loadScheduledItems = useCallback(async (signal?: AbortSignal) => {
    if (!currentUser || currentUser.mfaPending) return;
    try {
      const res = await fetch('/api/mail/scheduled', { cache: 'no-store', signal });
      const data = await res.json();
      if (res.ok && data?.ok && Array.isArray(data.scheduled)) {
        setScheduledItems(data.scheduled);
      }
    } catch {
      // Non-fatal
    }
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser || currentUser.mfaPending) {
      setScheduledItems([]);
      return;
    }
    const controller = new AbortController();
    const sync = () => {
      if (!document.hidden) void loadScheduledItems(controller.signal);
    };
    sync();
    const timer = window.setInterval(sync, 30_000);
    window.addEventListener('revlet-scheduled-changed', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('revlet-scheduled-changed', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [currentUser, loadScheduledItems]);

  useEffect(() => {
    if (activeFolder !== 'sent') {
      setSelectedScheduledId(null);
    }
  }, [activeFolder]);

  useEffect(() => {
    const reconnect = () => void refreshMailbox();
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [refreshMailbox]);

  const searchTerm = searchQuery.trim();
  const sharedAddress = sharedMailboxes.find(mailbox => mailbox.accessLevel !== 'SEND_AS' &&
    mailbox.email.toLowerCase() === selectedAliasFilter?.toLowerCase())?.email.toLowerCase();
  const deliveryAddress = !sharedAddress && selectedAliasFilter && (
    activeMailboxAliases.some(alias => alias.alias_email.toLowerCase() === selectedAliasFilter.toLowerCase()) ||
    activeMailboxGroups.some(group => group.group_email.toLowerCase() === selectedAliasFilter.toLowerCase())
  ) ? selectedAliasFilter.toLowerCase() : undefined;
  const viewedAddress = sharedAddress || deliveryAddress;
  const searchKey = viewedAddress ? JSON.stringify([viewedAddress, searchTerm]) : searchTerm;
  const previousSharedAddress = React.useRef(sharedAddress);
  useEffect(() => {
    if (!sharedAddress && previousSharedAddress.current === selectedAliasFilter) {
      setSelectedAliasFilter(null);
      setSelectedEmailId(null);
    }
    previousSharedAddress.current = sharedAddress;
  }, [sharedAddress, selectedAliasFilter]);
  useEffect(() => {
    if (isScheduledFolder || !searchKey) {
      setIsSearchingServer(false);
      setResolvedSearchQuery('');
      void serverSearchEmails('');
      return;
    }
    let current = true;
    setIsSearchingServer(true);
    const timer = setTimeout(async () => {
      try {
        await serverSearchEmails(searchTerm, false, sharedAddress, deliveryAddress);
      } finally {
        if (current) {
          setResolvedSearchQuery(searchKey);
          setIsSearchingServer(false);
        }
      }
    }, 260);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [searchTerm, searchKey, sharedAddress, deliveryAddress, pageSize, userSettings?.conversationView, serverSearchEmails, isScheduledFolder, searchRetry]);

  useEffect(() => {
    const handleOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !searchContainerRef.current?.contains(event.target)) setIsSearchFocused(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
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
      const res = await security.request('/api/auth/password', {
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

  // Quick reply & thread expansion state (drafts scoped by thread key)
  const [quickReplyDrafts, setQuickReplyDrafts] = useState<Record<string, string>>({});
  const [isSendingQuickReply, setIsSendingQuickReply] = useState(false);
  const [expandedThreadIds, setExpandedThreadIds] = useState<Set<string>>(new Set());
  const [showRecipientsDetails, setShowRecipientsDetails] = useState(false);

  const mdnKey = currentUser ? `revlet_mdn_handled_ids:${currentUser.orgId}:${currentUser.userId}` : '';
  const [mdnHandledIds, setMdnHandledIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(mdnKey) || '[]');
      setMdnHandledIds(new Set(Array.isArray(stored) ? stored.filter(id => typeof id === 'string') : []));
    } catch { setMdnHandledIds(new Set()); }
  }, [mdnKey]);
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
          localStorage.setItem(mdnKey, JSON.stringify(Array.from(next)));
        } catch {
          // ignore
        }
        return next;
      });
      toast({
        title: send ? 'Read receipt sent' : 'Read receipt dismissed',
      });
    } catch (err: any) {
      toast({
        title: 'Could not update read receipt',
        variant: 'destructive',
      });
    } finally {
      setMdnSendingId(null);
    }
  };

  const handleManualRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await Promise.all([
        refreshMailbox(),
        activeFolder === 'sent' ? loadScheduledItems() : Promise.resolve(),
      ]);
      if (searchKey) setSearchRetry(value => value + 1);
    } catch {
      toast({ title: 'Could not refresh mail', variant: 'destructive' });
    } finally {
      setIsRefreshing(false);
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

  const [customSnoozeInput, setCustomSnoozeInput] = useState(getDefaultCustomSnoozeValue);
  const [snoozeDialog, setSnoozeDialog] = useState<'selection' | 'thread' | null>(null);
  const [snoozeSaving, setSnoozeSaving] = useState(false);

  const computeSnoozeDate = (preset: SnoozePreset): Date => {
    const d = new Date();
    if (preset === 'today_evening') {
      d.setHours(18, 0, 0, 0);

    } else if (preset === 'tomorrow_morning') {
      d.setDate(d.getDate() + 1);
      d.setHours(8, 0, 0, 0);
    } else if (preset === 'this_weekend') {
      d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7));
      d.setHours(9, 0, 0, 0);
      if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 7);
    } else if (preset === 'next_week') {
      d.setDate(d.getDate() + ((1 + 7 - d.getDay()) % 7 || 7));
      d.setHours(8, 0, 0, 0);
    }
    return d;
  };

  const resolveSnoozeTarget = (target: SnoozePreset | Date): Date | null => {
    const d = target instanceof Date ? target : computeSnoozeDate(target);
    if (!Number.isFinite(d.getTime()) || d.getTime() <= Date.now() || d.getTime() > Date.now() + 366 * 86_400_000) {
      toast({
        title: 'Choose a future time within one year',
        variant: 'destructive',
      });
      return null;
    }
    return d;
  };

  const handleSnoozeSelected = async (target: SnoozePreset | Date) => {
    if (isReadOnlySharedView) return false;
    const date = resolveSnoozeTarget(target);
    const ids = Array.from(checkedIds);
    if (!date || !ids.length || !await batchSnoozeEmails(ids, date)) return false;
    setCheckedIds(new Set());
    return true;
  };

  const handleUnsnoozeSelected = async () => {
    if (isReadOnlySharedView) return false;
    const ids = Array.from(checkedIds);
    if (!ids.length || !await unsnoozeEmails(ids)) return;
    setCheckedIds(new Set());
  };

  const openSnoozeTime = (mode: 'selection' | 'thread') => {
    if (isReadOnlySharedView) return false;
    setCustomSnoozeInput(getDefaultCustomSnoozeValue());
    setSnoozeDialog(mode);
  };

  const renderSnoozeChoices = (mode: 'selection' | 'thread') => {
    const choose = mode === 'thread' ? handleThreadSnooze : handleSnoozeSelected;
    return <>
      {(['today_evening', 'tomorrow_morning', 'this_weekend', 'next_week'] as const)
        .map(computeSnoozeDate)
        .filter((date) => date.getTime() > Date.now())
        .map((date) => (
          <DropdownMenuItem key={date.toISOString()} className="min-h-11 md:min-h-8" onSelect={() => void choose(date)}>
            {date.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          </DropdownMenuItem>
        ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem className="min-h-11 md:min-h-8" onSelect={() => openSnoozeTime(mode)}>Choose date and time</DropdownMenuItem>
    </>;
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
      idx % 2 === 1 ? (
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
      currentUser?.email?.split('@')[1] ||
      activeMailbox?.primary_email.split('@')[1] ||
      'revlet.me';
    return `${trimmed.replace(/@+$/, '')}@${fallbackDomain}`.toLowerCase();
  };

  const aliasEmailSet = useMemo(() => {
    return new Set(activeMailboxAliases.map((a) => normalizeAddress(a.alias_email)).filter(Boolean));
  }, [activeMailboxAliases, currentUser?.email, activeMailbox?.primary_email]);

  const groupEmailSet = useMemo(() => {
    return new Set(activeMailboxGroups.map((g) => normalizeAddress(g.group_email)).filter(Boolean));
  }, [activeMailboxGroups, currentUser?.email, activeMailbox?.primary_email]);

  const sharedMailboxEmailSet = useMemo(() => {
    return new Set((sharedMailboxes || []).map((sm) => normalizeAddress(sm.email)).filter(Boolean));
  }, [sharedMailboxes, currentUser?.email, activeMailbox?.primary_email]);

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

  // Filtered emails based on active folder, alias selection, and search query
  const filteredEmails = useMemo(() => {
    const cleanQuery = searchQuery.trim();
    if (searchKey && searchPage?.query === searchKey) {
      const byId = new Map(activeMailboxEmails.map(email => [email.id, email]));
      return searchPage.ids.flatMap(id => {
        const email = byId.get(id);
        return email ? [email] : [];
      });
    }
    if (viewedAddress || cleanQuery && mailSyncError) return [];
    const q = cleanQuery.toLowerCase();
    const tokens = q ? tokenizeSearchQuery(q) : [];
    const inToken = tokens.find((t) => t.startsWith('in:'));
    const rawScope = inToken ? stripQuotes(inToken.slice(3)) : null;
    const searchScope = rawScope === 'junk' ? 'spam' : rawScope;

    const matching = activeMailboxEmails.filter((email) => {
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
      } else if (email.folder !== activeFolder && !(activeFolder === 'sent' && email.isInSent
        && email.folder !== 'spam' && email.folder !== 'trash')) {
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

    if (['drafts', 'trash', 'spam'].includes(activeFolder) || userSettings?.conversationView === false) {
      return matching;
    }

    const seenThreads = new Set<string>();
    return matching.filter((email) => {
      const key = email.threadId || email.id;
      if (seenThreads.has(key)) return false;
      seenThreads.add(key);
      return true;
    });
  }, [activeMailboxEmails, searchableTextById, searchKey, viewedAddress, activeFolder, selectedAliasFilter, sharedMailboxEmailSet, searchQuery, searchPage, mailSyncError, settingsVersion, userSettings?.conversationView, currentUser?.email, activeMailbox?.primary_email]);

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

  const quickReplyThreadKey = selectedEmail?.threadId || selectedEmail?.id || '';
  const quickReplyText = quickReplyThreadKey ? (quickReplyDrafts[quickReplyThreadKey] || '') : '';
  const setQuickReplyText = (next: string) => {
    if (!quickReplyThreadKey) return;
    setQuickReplyDrafts((prev) => ({ ...prev, [quickReplyThreadKey]: next }));
  };

  const folderCounts = useMemo(() => {
    const localInboxUnread = activeMailboxEmails.filter(
      (e) => e.folder === 'inbox' && e.isUnread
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
        document.getElementById('webmail-search-input')?.focus();
        return;
      }

      // Check if user disabled keyboard shortcuts in settings
      const shortcutsEnabled = userSettings?.keyboardShortcuts !== false;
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

      if (e.key === 'j' || e.key === 'k') {
        e.preventDefault();
        const rows = Array.from(listScrollRef.current?.querySelectorAll<HTMLElement>('[data-message-row]') ?? []);
        const length = rows.length;
        if (!length) return;
        const index = rows.findIndex(row => row.dataset.messageRow === selectedEmailId);
        const nextIndex = e.key === 'j' ? (index + 1) % length : index <= 0 ? length - 1 : index - 1;
        const row = rows[nextIndex];
        if (row.dataset.messageRow) setSelectedEmailId(row.dataset.messageRow);
        row.focus();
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
          void handleThreadMove('archive');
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
            confirmPermanentDelete([selectedEmail.id]);
          } else if (selectedEmail.folder === 'trash') {
            handleThreadDestroy();
          } else {
            handleThreadMove('trash');
          }
        }
        return;
      }

      // '!' -> Report spam (or Not spam if already in Spam)
      if (e.key === '!') {
        e.preventDefault();
        if (selectedEmail && selectedEmail.folder !== 'drafts') {
          if (selectedEmail.folder === 'spam') {
            handleThreadMove('inbox');
          } else {
            handleThreadMove('spam');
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
      setSettingsVersion((v) => v + 1);
    };

    const handleOpenSettingsTab = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (!isSettingsModalOpen && detail && ['general', 'accounts', 'snippets', 'password', 'filters', 'app-passwords', 'signin-security', 'data-privacy'].includes(detail)) {
        setSettingsInitialTab(detail as 'general' | 'accounts' | 'snippets' | 'password' | 'filters' | 'app-passwords' | 'signin-security' | 'data-privacy');
      }
      setIsSettingsModalOpen(true);
    };

    window.addEventListener('revlet_settings_updated', syncFromSettings);
    window.addEventListener('revlet_open_settings_tab', handleOpenSettingsTab);
    return () => {
      window.removeEventListener('revlet_settings_updated', syncFromSettings);
      window.removeEventListener('revlet_open_settings_tab', handleOpenSettingsTab);
    };
  }, [isSettingsModalOpen]);

  const [currentPage, setCurrentPage] = useState(1);
  const [requestedPage, setRequestedPage] = useState<{ view: string; page: number } | null>(null);
  const [isPageRequestPending, setIsPageRequestPending] = useState(false);
  useEffect(() => {
    if (!searchKey || isScheduledFolder || currentPage !== 1 || requestedPage) return;
    let lastRefresh = 0;
    const refresh = () => {
      if (document.hidden || !navigator.onLine || Date.now() - lastRefresh < 5_000) return;
      lastRefresh = Date.now();
      void serverSearchEmails(searchTerm, false, sharedAddress, deliveryAddress, true);
    };
    window.addEventListener('revlet:mail-reconciled', refresh);
    // Indexing can finish without another JMAP message-state change.
    const timer = searchTerm ? setInterval(refresh, 20_000) : undefined;
    return () => {
      window.removeEventListener('revlet:mail-reconciled', refresh);
      clearInterval(timer);
    };
  }, [searchKey, searchTerm, sharedAddress, deliveryAddress, isScheduledFolder, currentPage, requestedPage, serverSearchEmails]);
  const pageRequestRef = React.useRef(0);
  const listScrollRef = React.useRef<HTMLDivElement>(null);
  const trimmedSearch = searchQuery.trim();
  const pageSettingsKey = `${pageSize}:${userSettings?.conversationView !== false}`;
  const currentViewKey = JSON.stringify([currentUser?.orgId, currentUser?.userId, activeMailbox?.id,
    isScheduledFolder ? 'scheduled' : activeFolder, selectedAliasFilter, trimmedSearch, pageSettingsKey]);
  const hasMorePages = searchKey
    ? searchPage?.query === searchKey && searchPage.hasMore
    : hasMoreEmails;
  const isLoadingPage = isLoadingMore || requestedPage !== null;
  const isFilteredList = Boolean(trimmedSearch || selectedAliasFilter);
  const exactTotal = !hasMorePages
    ? filteredEmails.length
    : !isFilteredList && emailTotal >= filteredEmails.length ? emailTotal : null;

  useEffect(() => {
    pageRequestRef.current += 1;
    setCurrentPage(1);
    setRequestedPage(null);
    setIsPageRequestPending(false);
    setCheckedIds(new Set());
  }, [currentViewKey]);

  const loadedPages = Math.max(1, Math.ceil(filteredEmails.length / pageSize));
  const safePage = Math.min(currentPage, loadedPages);
  const canGoNext = safePage < loadedPages || Boolean(hasMorePages);

  useEffect(() => {
    if (currentPage > loadedPages) setCurrentPage(loadedPages);
  }, [currentPage, loadedPages]);

  const selectPage = useCallback((page: number) => {
    setCurrentPage(page);
    setCheckedIds(new Set());
    listScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  useEffect(() => {
    if (requestedPage?.view !== currentViewKey || isPageRequestPending || isLoadingMore) return;
    if (requestedPage.page <= loadedPages) {
      selectPage(requestedPage.page);
      setRequestedPage(null);
      return;
    }
    if (!hasMorePages) {
      setRequestedPage(null);
      return;
    }

    // A server batch can contain only duplicates or messages filtered out of this view.
    const request = pageRequestRef.current;
    setIsPageRequestPending(true);
    const loadPage = async () => {
      let loaded = false;
      try {
        loaded = searchKey ? await serverSearchEmails(trimmedSearch, true, sharedAddress, deliveryAddress) : await loadMoreEmails();
      } finally {
        if (request === pageRequestRef.current) {
          if (!loaded) setRequestedPage(null);
          setIsPageRequestPending(false);
        }
      }
    };
    void loadPage();
  }, [requestedPage, currentViewKey, isPageRequestPending, isLoadingMore, loadedPages, hasMorePages, trimmedSearch, searchKey, sharedAddress, deliveryAddress, selectPage, serverSearchEmails, loadMoreEmails]);

  const paginatedEmails = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredEmails.slice(start, start + pageSize);
  }, [filteredEmails, safePage, pageSize]);

  const goToPage = (nextPage: number) => {
    if (isLoadingPage || nextPage === safePage || nextPage < 1) return;
    if (nextPage <= loadedPages) {
      selectPage(nextPage);
      return;
    }
    if (hasMorePages) setRequestedPage({ view: currentViewKey, page: nextPage });
  };

  const messageDays = useMemo(() => {
    const groups: { day: string | null; messages: JmapEmail[] }[] = [];
    for (const email of paginatedEmails) {
      const day = localMailDay(email.receivedAt);
      const previous = groups.at(-1);
      if (previous?.day === day) previous.messages.push(email);
      else groups.push({ day, messages: [email] });
    }
    return groups;
  }, [paginatedEmails]);

  const [mailClock, setMailClock] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const setNextMidnight = () => {
      clearTimeout(timer);
      const now = new Date();
      setMailClock(now);
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(setNextMidnight, midnight.getTime() - now.getTime() + 100);
    };
    setNextMidnight();
    window.addEventListener('focus', setNextMidnight);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', setNextMidnight);
    };
  }, []);

  // Precompute thread message counts across email store (separating local count vs server count so opening a thread never double-counts)
  const threadCounts = useMemo(() => {
    const localCounts = new Map<string, number>();
    const serverCounts = new Map<string, number>();
    for (const e of activeMailboxEmails) {
      if (!e.threadId) continue;
      if (activeFolder !== 'trash' && activeFolder !== 'spam' && (e.folder === 'trash' || e.folder === 'spam')) {
        continue;
      }
      localCounts.set(e.threadId, (localCounts.get(e.threadId) || 0) + 1);
      if (typeof e.threadMessageCount === 'number' && e.threadMessageCount > 0) {
        serverCounts.set(e.threadId, Math.max(serverCounts.get(e.threadId) || 0, e.threadMessageCount));
      }
    }
    const map = new Map<string, number>();
    const threadIds = new Set([...localCounts.keys(), ...serverCounts.keys()]);
    for (const tid of threadIds) {
      map.set(tid, Math.max(localCounts.get(tid) || 0, serverCounts.get(tid) || 0));
    }
    return map;
  }, [activeMailboxEmails, activeFolder]);

  // Preserve list scroll position & page per (account, folder, search) across folder switches & thread opens
  const folderViewStateRef = React.useRef<
    Map<string, { scrollTop: number; page: number }>
  >(new Map());
  const prevViewKeyRef = React.useRef<string>('');
  const prevPageSettingsRef = React.useRef(pageSettingsKey);

  // Fetch summaries for this folder and the current page size.
  useEffect(() => {
    if (!currentUser || currentUser.mfaPending || isScheduledFolder) return;
    void loadFolderEmails(activeFolder).then(messages => {
      for (const message of messages?.slice(0, 2) || []) {
        if (message.isSummaryOnly) void loadFullThread(message.threadId, message.id, { prefetch: true });
      }
    });
  }, [activeFolder, isScheduledFolder, currentUser, loadFolderEmails, loadFullThread, pageSize, userSettings?.conversationView]);

  // Save & restore scroll position + page when switching folders or returning from a thread
  useEffect(() => {
    const prevKey = prevViewKeyRef.current;
    if (prevPageSettingsRef.current !== pageSettingsKey) {
      folderViewStateRef.current.clear();
      prevPageSettingsRef.current = pageSettingsKey;
    } else if (prevKey && prevKey !== currentViewKey) {
      const previous = folderViewStateRef.current.get(prevKey);
      folderViewStateRef.current.set(prevKey, { scrollTop: previous?.scrollTop ?? 0, page: currentPage });
    }
    prevViewKeyRef.current = currentViewKey;
    const saved = folderViewStateRef.current.get(currentViewKey);
    if (saved) setCurrentPage(saved.page);
    const frame = requestAnimationFrame(() => {
      if (listScrollRef.current) listScrollRef.current.scrollTop = saved?.scrollTop ?? 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [currentViewKey, pageSettingsKey]);

  // Restore exact scroll position when closing a thread back to the list
  const lastListScrollBeforeOpenRef = React.useRef<{ view: string; page: number; top: number } | null>(null);
  useEffect(() => {
    if (selectedEmailId) {
      if (listScrollRef.current) {
        lastListScrollBeforeOpenRef.current = { view: currentViewKey, page: currentPage, top: listScrollRef.current.scrollTop };
        folderViewStateRef.current.set(currentViewKey, {
          scrollTop: listScrollRef.current.scrollTop,
          page: currentPage,
        });
      }
    } else {
      const lastScroll = lastListScrollBeforeOpenRef.current;
      lastListScrollBeforeOpenRef.current = null;
      if (lastScroll?.view === currentViewKey && lastScroll.page === currentPage) {
        const frame = requestAnimationFrame(() => {
          if (listScrollRef.current) listScrollRef.current.scrollTop = lastScroll.top;
        });
        return () => cancelAnimationFrame(frame);
      }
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
      void loadFullThread(selectedEmail.threadId, selectedEmail.id).then(messages => {
        if (!messages.length) fetchedThreadsRef.current.delete(key);
      }).catch(() => fetchedThreadsRef.current.delete(key));
    }
  }, [selectedEmail, activeMailboxEmails, loadFullThread]);

  useEffect(() => {
    if (!selectedEmailId) return;
    const index = filteredEmails.findIndex(email => email.id === selectedEmailId);
    if (index < 0) return;
    for (const adjacent of [filteredEmails[index - 1], filteredEmails[index + 1]]) {
      if (adjacent?.isSummaryOnly) void loadFullThread(adjacent.threadId, adjacent.id, { prefetch: true });
    }
  }, [selectedEmailId, filteredEmails, loadFullThread]);

  // Route is the single source of truth for folder, thread, and compose-draft destinations.
  // Deliberate user actions push history entries; state changes NEVER auto-push URLs.
  const [routeThreadStatus, setRouteThreadStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [routeThreadRetryNonce, setRouteThreadRetryNonce] = useState(0);
  const [unknownFolderSlug, setUnknownFolderSlug] = useState<string | null>(null);
  const threadOpenedInAppRef = React.useRef(false);
  const composeOpenedInAppRef = React.useRef(false);
  const openedRouteDraftRef = React.useRef<string | null>(null);
  const prevComposeOpenRef = React.useRef(composeState.isOpen);

  const resumeDraft = (email: JmapEmail) => {
    if (email.folder !== 'drafts') return;
    composeOpenedInAppRef.current = true;
    if (!email.isSummaryOnly) {
      openedRouteDraftRef.current = email.id;
      openComposeDraft(email);
    }
    router.push(`/mail/compose/${encodeURIComponent(email.id)}`);
  };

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
        if (existingDraft?.folder === 'drafts' && !existingDraft.isSummaryOnly) {
          openedRouteDraftRef.current = targetDraftId;
          setActiveFolder('drafts');
          openComposeDraft(existingDraft);
        } else if (currentUser && !currentUser.mfaPending) {
          void loadFullThread('', targetDraftId, {
            byMessageId: true,
            signal: controller.signal,
          }).then((msgs) => {
            if (controller.signal.aborted) return;
            const found = msgs.find((m) => m.id === targetDraftId && m.folder === 'drafts');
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
        if (!matching.some((message) => message.id === selectedEmailId)) {
          setSelectedEmailId((matching.find((message) => message.folder === activeFolder)
            || matching.find((message) => message.folder !== 'trash' && message.folder !== 'spam')
            || matching[0]).id);
        }
      } else if (currentUser && !currentUser.mfaPending) {
        setRouteThreadStatus('loading');
        void loadFullThread(targetThreadId, undefined, { signal: controller.signal }).then((msgs) => {
          if (controller.signal.aborted) return;
          if (msgs.length > 0) {
            setRouteThreadStatus('ready');
            setSelectedEmailId((msgs.find((message) => message.folder === activeFolder) || msgs[msgs.length - 1]).id);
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
      const slug = decodeURIComponent(folderMatch[1]).toLowerCase();
      if (slug === 'scheduled') {
        setUnknownFolderSlug(null);
        setSelectedEmailId(null);
        setActiveFolder('sent');
        router.replace('/mail/sent');
      } else if (VALID_URL_FOLDERS.has(slug as JmapFolderRole)) {
        setUnknownFolderSlug(null);
        if (activeFolder !== slug) {
          setActiveFolder(slug as JmapFolderRole);
        }
        setSelectedEmailId(null);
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

  // Only actual arrivals trigger this banner. Moves and read changes update the folders quietly.
  const [newMessagesPillCount, setNewMessagesPillCount] = useState(0);
  useEffect(() => {
    setNewMessagesPillCount(0);
    if (activeFolder !== 'inbox' || isScheduledFolder || selectedAliasFilter || searchQuery.trim()) return;
    const onArrival = (event: Event) => {
      const count = (event as CustomEvent<number>).detail;
      const list = listScrollRef.current;
      if (list?.offsetWidth && (list.scrollTop > 80 || safePage > 1)) {
        setNewMessagesPillCount((total) => total + count);
      }
    };
    window.addEventListener('revlet:mail-arrived', onArrival);
    return () => window.removeEventListener('revlet:mail-arrived', onArrival);
  }, [activeFolder, isScheduledFolder, selectedAliasFilter, searchQuery, safePage, currentUser?.userId, currentUser?.orgId]);

  // Messages belonging to the same thread as the currently selected email
  const activeThreadEmails = useMemo(() => {
    if (!selectedEmail) return [];
    if (userSettings?.conversationView === false || !selectedEmail.threadId) {
      return [selectedEmail];
    }
    const msgs = activeMailboxEmails
      .filter((e) => {
        if (e.threadId !== selectedEmail.threadId) return false;
        if (selectedEmail.folder === 'trash' || selectedEmail.folder === 'spam') return e.folder === selectedEmail.folder;
        return e.folder !== 'trash' && e.folder !== 'spam';
      })
      .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());
    return userSettings?.newestOnTop ? [...msgs].reverse() : msgs;
  }, [activeMailboxEmails, selectedEmail, userSettings?.conversationView, userSettings?.newestOnTop]);

  const latestThreadMessage = useMemo(() => {
    if (activeThreadEmails.length > 0) {
      return userSettings?.newestOnTop
        ? activeThreadEmails[0]
        : activeThreadEmails[activeThreadEmails.length - 1];
    }
    return selectedEmail;
  }, [activeThreadEmails, selectedEmail, userSettings?.newestOnTop]);

  // Delivery-time Sieve stays on the server. A manual run only processes loaded Inbox messages.
  const filterRunRef = React.useRef(false);
  const filterSessionKey = `${currentUser?.orgId}:${currentUser?.userId}:${currentUser?.email}`;
  const filterSessionRef = React.useRef(filterSessionKey);
  filterSessionRef.current = filterSessionKey;
  const runSieveRulesOnInbox = React.useCallback(async (ruleId?: string) => {
    if (filterRunRef.current || !currentUser?.userId || isReadOnlySharedView) return;
    filterRunRef.current = true;
    try {
      const response = await fetch('/api/mail/settings', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !data.ok || !data.persisted || !Array.isArray(data.rules)) throw new Error();
      const rules = (data.rules as import('@/lib/user-settings-store').PersistedUserState['rules'])
        .filter(rule => rule.enabled && (!ruleId || rule.id === ruleId) && rule.conditions.length > 0);
      const messages = activeMailboxEmails.filter(email => email.folder === 'inbox');
      let matched = 0;
      let updated = 0;
      let failed = 0;
      for (const email of messages) {
        if (filterSessionRef.current !== filterSessionKey) return;
        let current = email;
        let didMatch = false;
        let changed = false;
        let hadFailure = false;
        for (const rule of rules) {
          if (rule.conditions.some(condition => condition.field === 'body') && current.isSummaryOnly) {
            const [loaded] = await loadFullThread('', email.id, { byMessageId: true });
            if (!loaded || loaded.id !== email.id || loaded.bodyTruncated) {
              hadFailure = true;
              continue;
            }
            current = { ...current, bodyText: loaded.bodyText, bodyHtml: loaded.bodyHtml, isSummaryOnly: false };
          }
          const conditions = rule.conditions.map(condition => {
            const value = condition.value.trim().toLowerCase();
            if (!value) return false;
            const candidates = {
              from: [`${current.from.name || ''} <${current.from.email}>`, current.from.email],
              to: [current.deliveredTo, ...[...current.to, ...(current.cc ?? [])].map(address => address.email)],
              body: [current.bodyText || current.bodyHtml.replace(/<[^>]*>/g, ' ')],
              subject: [current.subject],
            }[condition.field];
            return Boolean(candidates?.some(candidate => {
              const text = (candidate || '').toLowerCase();
              if (condition.operator === 'equals') return text === value;
              if (condition.operator === 'starts_with') return text.startsWith(value);
              return text.includes(value);
            }));
          });
          if (!(rule.matchType === 'any' ? conditions.some(Boolean) : conditions.every(Boolean))) continue;
          didMatch = true;
          for (const action of rule.actions) {
            if (filterSessionRef.current !== filterSessionKey) return;
            let ok: boolean;
            if (action.type === 'star') {
              if (current.isFlagged) continue;
              ok = await toggleEmailStar(email.id, true);
              if (ok) current = { ...current, isFlagged: true };
            } else if (action.type === 'mark_read') {
              if (!current.isUnread) continue;
              ok = await batchActionEmails([email.id], 'read');
              if (ok) current = { ...current, isUnread: false };
            } else {
              const target = action.type === 'trash' ? 'trash' : action.targetMailboxRole === 'junk' ? 'spam' : action.targetMailboxRole;
              if (target === current.folder) continue;
              ok = Boolean(target && ['archive', 'inbox', 'sent', 'drafts', 'spam', 'trash'].includes(target)
                && await moveEmailToFolder(email.id, target as JmapFolderRole));
              if (ok) current = { ...current, folder: target as JmapFolderRole };
            }
            changed ||= ok;
            hadFailure ||= !ok;
            if (ok && (current.folder === 'spam' || current.folder === 'trash')) break;
          }
          if (current.folder === 'spam' || current.folder === 'trash') break;
        }
        if (didMatch) matched++;
        if (changed) updated++;
        if (hadFailure) failed++;
      }
      if (filterSessionRef.current !== filterSessionKey) return;
      toast({
        title: failed ? 'Some messages could not be filtered' : 'Inbox filter run complete',
        description: `${messages.length} loaded · ${matched} matched · ${updated} updated · ${failed} failed`,
        variant: failed ? 'destructive' : 'default',
      });
    } catch {
      if (filterSessionRef.current === filterSessionKey) toast({ title: 'Could not run saved filters', variant: 'destructive' });
    } finally {
      filterRunRef.current = false;
    }
  }, [activeMailboxEmails, currentUser?.userId, filterSessionKey, isReadOnlySharedView, loadFullThread, moveEmailToFolder, batchActionEmails, toggleEmailStar]);

  useEffect(() => {
    const handleRunNow = (event: Event) => { void runSieveRulesOnInbox((event as CustomEvent<string>).detail); };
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
      if (m.threadId && m.isUnread && m.folder !== 'trash' && m.folder !== 'spam') {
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

  const playStar = (button?: HTMLButtonElement) => {
    if (!button || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    button.querySelector('svg')?.animate([
      { transform: 'scale(.95) rotate(-5deg)' },
      { transform: 'scale(1.14) rotate(5deg)', offset: 0.55 },
      { transform: 'scale(1) rotate(0)' },
    ], { duration: 230, easing: 'ease-out' });
  };

  const handleThreadStarToggle = async (event?: React.MouseEvent<HTMLButtonElement>) => {
    if (!selectedEmail || isReadOnlySharedView) return;
    const button = event?.currentTarget;
    const eligible = activeThreadEmails.filter((message) => !['spam', 'trash', 'drafts'].includes(message.folder));
    const inScope = ['spam', 'trash'].includes(selectedEmail.folder) ? [selectedEmail] : eligible;
    const starred = inScope.filter((message) => message.isFlagged).map((message) => message.id);
    if (starred.length) {
      if (await batchActionEmails(starred, 'unstar')) {
        playStar(button);
      }
    } else if (await toggleEmailStar(selectedEmail.id, true)) {
      playStar(button);
    }
  };

  const handleThreadReadToggle = async () => {
    if (isReadOnlySharedView || !activeThreadIds.length) return;
    const action = isThreadUnread ? 'read' : 'unread';
    if (await batchActionEmails(activeThreadIds, action) && action === 'unread') {
      setSelectedEmailId(null);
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
    if (!await updateUserSettings({ blockedSenders: nextBlocked })) return;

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
              if (!await updateUserSettings({
                blockedSenders: (userSettings?.blockedSenders || []).filter((s) => s !== clean),
              })) return;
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
    if (!await updateUserSettings({ blockedSenders: nextBlocked })) return;
    toast({
      title: `Unblocked ${clean}`,
      description: 'Future messages from this sender will arrive in your Inbox.',
    });
  };

  const closeReading = () => {
    setSelectedEmailId(null);
    if (pathname?.startsWith('/mail/thread/')) router.replace(`/mail/${activeFolder}`);
  };

  const confirmPermanentDelete = (ids: string[]) => {
    if (ids.length) setPendingDeleteIds(ids);
  };

  const handleConfirmedDelete = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    const deleted = await permanentlyDeleteEmails(pendingDeleteIds);
    setIsDeleting(false);
    setPendingDeleteIds([]);
    if (!deleted) return;
    setCheckedIds(new Set());
    if (selectedEmailId && pendingDeleteIds.includes(selectedEmailId)) closeReading();
    toast({ title: pendingDeleteIds.length === 1 ? 'Message deleted' : 'Messages deleted', mailMotion: 'trash' });
  };

  const moveMessageWithFeedback = async (message: JmapEmail, folder: JmapFolderRole) => {
    if (isReadOnlySharedView) return;
    if (folder === 'trash' && message.folder === 'drafts') {
      confirmPermanentDelete([message.id]);
      return;
    }
    if (!await moveEmailToFolder(message.id, folder)) return;
    if (selectedEmailId === message.id && activeFolder !== folder) closeReading();
  };

  const toggleMessageStarWithFeedback = async (message: JmapEmail, button?: HTMLButtonElement) => {
    if (isReadOnlySharedView || !await toggleEmailStar(message.id)) return;
    playStar(button);
  };

  const handleThreadMove = async (targetFolder: 'archive' | 'spam' | 'inbox' | 'trash') => {
    if (isReadOnlySharedView) {
      toast({ title: 'You can only read this mailbox', variant: 'destructive' });
      return;
    }
    if (!selectedEmail) return;
    const sourceFolder = selectedEmail.folder;
    const messages = (activeThreadEmails.length ? activeThreadEmails : [selectedEmail])
      .filter((message) => message.folder === sourceFolder);
    const ids = messages.map((message) => message.id);
    if (!await batchActionEmails(ids, targetFolder === 'trash' ? 'delete' : targetFolder)) return;
    if (activeFolder !== targetFolder) closeReading();
  };

  const handleThreadSnooze = async (target: SnoozePreset | Date) => {
    if (!selectedEmail || isReadOnlySharedView) return false;
    const date = resolveSnoozeTarget(target);
    if (!date) return false;
    const ids = (activeThreadEmails.length ? activeThreadEmails : [selectedEmail])
      .filter((message) => message.folder === selectedEmail.folder).map((message) => message.id);
    if (!await batchSnoozeEmails(ids, date)) return false;
    if (activeFolder !== 'snoozed') closeReading();
    return true;
  };

  const handleThreadUnsnooze = async () => {
    if (!selectedEmail || isReadOnlySharedView) return;
    const ids = (activeThreadEmails.length ? activeThreadEmails : [selectedEmail])
      .filter((message) => message.folder === 'snoozed').map((message) => message.id);
    if (!await unsnoozeEmails(ids)) return;
    if (activeFolder === 'snoozed') closeReading();
  };

  const handleThreadDestroy = () => {
    if (!selectedEmail || isReadOnlySharedView) return;
    const ids = (activeThreadEmails.length ? activeThreadEmails : [selectedEmail])
      .filter((message) => message.folder === selectedEmail.folder).map((message) => message.id);
    confirmPermanentDelete(ids);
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
      : activeFolder === 'snoozed'
      ? 'Snoozed'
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

  const handleBatch = async (
    action: 'archive' | 'delete' | 'read' | 'unread' | 'star' | 'unstar' | 'spam' | 'inbox' | 'not_spam' | 'destroy',
  ) => {
    if (!checkedIds.size || isReadOnlySharedView) return;
    const selected = activeMailboxEmails.filter((message) => checkedIds.has(message.id));
    const sourceFolders = new Map<string, Set<JmapFolderRole>>();
    if (userSettings?.conversationView !== false) {
      for (const message of selected) {
        if (message.threadId) {
          const folders = sourceFolders.get(message.threadId) || new Set<JmapFolderRole>();
          folders.add(message.folder);
          sourceFolders.set(message.threadId, folders);
        }
      }
    }
    const messages = activeMailboxEmails.filter((message) => checkedIds.has(message.id)
      || (message.threadId && sourceFolders.get(message.threadId)?.has(message.folder)));
    const ids = messages.map((message) => message.id);
    if (!ids.length) return;
    if (action === 'destroy' || (action === 'delete' && (activeFolder === 'trash' || activeFolder === 'drafts'))) {
      confirmPermanentDelete(ids);
      return;
    }
    if (!await batchActionEmails(ids, action === 'not_spam' ? 'inbox' : action)) return;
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
    const sanitizedBody = sanitizeEmailHtml(rawHtml, { sandboxedDocument: true, blockRemoteImages: true });
    return {
      styles: '',
      bodyHtml: `<div id="${scopeId}"><div class="email-root">${sanitizedBody}</div></div>`,
    };
  };

  const embedExportImages = async (messages: JmapEmail[]) => {
    let budget = 5 * 1024 * 1024;
    const prepared: JmapEmail[] = [];
    const normalizeCid = (cid: string) => {
      try { cid = decodeURIComponent(cid); } catch {}
      return cid.replace(/^<|>$/g, '').trim().toLowerCase();
    };
    for (const message of messages) {
      const template = document.createElement('template');
      template.innerHTML = message.bodyHtml || '';
      const images = Array.from(template.content.querySelectorAll('img[src^="cid:" i]')).slice(0, 24);
      for (const image of images) {
        const cid = normalizeCid((image.getAttribute('src') || '').slice(4));
        const attachment = message.attachments?.find(item => item.cid && normalizeCid(item.cid) === cid);
        if (!attachment || budget <= 0) continue;
        const query = new URLSearchParams({ messageId: message.id, blobId: attachment.blobId, name: attachment.name, type: attachment.type, inline: '1' });
        try {
          const response = await fetch(`/api/mail/attachments?${query}`, { signal: AbortSignal.timeout(5000) });
          const type = response.headers.get('content-type') || '';
          if (!response.ok || !/^image\/(png|jpeg|gif|webp)$/.test(type) || !response.body) continue;
          const reader = response.body.getReader();
          const chunks: Uint8Array<ArrayBuffer>[] = [];
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              budget -= value.byteLength;
              if (budget < 0) break;
              chunks.push(Uint8Array.from(value));
            }
          } finally { await reader.cancel().catch(() => {}); }
          if (budget < 0) continue;
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const file = new FileReader();
            file.onload = () => resolve(String(file.result));
            file.onerror = reject;
            file.readAsDataURL(new Blob(chunks, { type }));
          });
          image.setAttribute('src', dataUrl);
        } catch {
          // Export the remaining message when an inline attachment is unavailable.
        }
      }
      prepared.push({ ...message, bodyHtml: template.innerHTML });
    }
    return prepared;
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
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; form-action 'none'">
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

  const downloadMessageAsHtml = async (email: JmapEmail) => {
    try {
      const safeSubject = sanitizeFilename(email.subject);
      const threadMessages =
        activeThreadEmails.length > 1 && activeThreadEmails.some((m) => m.id === email.id)
          ? activeThreadEmails
          : [email];
      const htmlContent = buildExportHtmlDocument(
        await embedExportImages(threadMessages),
        email.subject || '(No Subject)'
      );
      const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
      triggerBlobDownload(blob, `${safeSubject}.html`);
      toast({ title: 'Message downloaded', description: `${safeSubject}.html` });
    } catch {
      toast({ title: 'Could not export the message', variant: 'destructive' });
    }
  };

  const downloadMessageAsEml = async (email: JmapEmail) => {
    const safeSubject = sanitizeFilename(email.subject);
    try {
      const original = email.blobId ? email : (await loadFullThread('', email.id, { byMessageId: true })).find((item) => item.id === email.id);
      if (!original?.blobId) throw new Error('Email body could not be loaded');
      const query = new URLSearchParams({ messageId: original.id, blobId: original.blobId, download: '1', filename: `${safeSubject}.eml` });
      const response = await fetch(`/api/mail/raw?${query}`, { signal: AbortSignal.timeout(90_000) });
      if (!response.ok || !response.headers.get('content-type')?.startsWith('message/rfc822')) {
        throw new Error('Original message unavailable');
      }
      triggerBlobDownload(await response.blob(), `${safeSubject}.eml`);
    } catch {
      toast({ title: 'Could not download the original message', variant: 'destructive' });
    }
  };

  const saveMessageAsPdf = async (email: JmapEmail) => {
    try {
      const threadMessages =
        activeThreadEmails.length > 1 && activeThreadEmails.some((m) => m.id === email.id)
          ? activeThreadEmails
          : [email];
      const htmlContent = buildExportHtmlDocument(
        await embedExportImages(threadMessages),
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
          toast({ title: 'Unable to print', variant: 'destructive' });
        }
      };

      iframe.addEventListener('load', () => void waitForAssetsAndPrint(), { once: true });
      iframe.srcdoc = htmlContent;
      document.body.appendChild(iframe);
      setTimeout(() => void waitForAssetsAndPrint(), 500);
    } catch {
      toast({ title: 'Unable to print', variant: 'destructive' });
    }
  };

  // User display name & org display name from primary JMAP identity / database
  const primaryIdentityName = sortedJmapIdentities.find((i) => i.isPrimary)?.name?.trim();
  const userDisplayName =
    primaryIdentityName ||
    activeMailbox?.display_name?.trim() ||
    currentUser?.email?.split('@')[0] ||
    'User';
  const orgDisplayName = activeOrg?.name || 'Revlet';
  const userPrimaryEmail =
    currentUser?.email || activeMailbox?.primary_email || '';

  const renderSidebarNav = (isMobileDrawer: boolean = false) => {
    const itemHeight = isMobileDrawer ? 'min-h-11' : 'h-[34px]';
    const folderItem = 'relative flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 text-xs transition-all duration-150 active:scale-[0.98] group';
    const folderActive = 'bg-white text-zinc-950 font-semibold border border-zinc-200 shadow-xs';
    const folderIdle = 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 font-medium border border-transparent';
    return (
      <div className="flex h-full flex-col bg-zinc-50 text-zinc-950 select-none">
        {/* Brand Lockup — Sovereign Obsidian & Architectural Slate */}
        <div className="flex shrink-0 items-center justify-between px-5 pt-5 pb-4">
          <div className="inline-flex items-center gap-2.5">
            <img src="/brand/revletmail-mark.svg" alt="" className="w-6 h-6 shrink-0" />
            <span className="font-bold text-[18px] tracking-tight text-zinc-950 font-headline">
              Revlet<span className="font-medium text-zinc-600">Mail</span>
            </span>
          </div>
          {isMobileDrawer && (
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(false)}
              className="grid size-10 place-items-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-700"
              aria-label="Close folders"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Compose + Archive Action */}
        <div className="shrink-0 px-3 pb-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              openComposeNew(selectedAliasFilter || undefined);
              if (isMobileDrawer) setIsMobileDrawerOpen(false);
            }}
            className={cn("flex flex-1 items-center justify-center gap-2 rounded-lg bg-zinc-950 px-3 text-xs font-semibold text-white shadow-xs transition-all duration-150 hover:bg-zinc-800 active:scale-[0.98]", isMobileDrawer ? "min-h-11" : "h-9")}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Compose</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedAliasFilter(null);
              setSelectedEmailId(null);
              setSelectedScheduledId(null);
              setSearchQuery('');
              setActiveFolder('archive');
              router.push('/mail/archive');
              if (isMobileDrawer) setIsMobileDrawerOpen(false);
            }}
            data-mail-icon-motion
            aria-label="Archive"
            title="Archive"
            aria-current={activeFolder === 'archive' && !selectedAliasFilter ? 'page' : undefined}
            className={cn(
              "grid shrink-0 place-items-center rounded-lg border transition-colors",
              isMobileDrawer ? "size-11" : "size-9",
              activeFolder === 'archive' && !selectedAliasFilter
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
            )}
          >
            <Archive className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Folders & Navigation */}
        <nav aria-label="Mail folders" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain px-3 pb-3 custom-scrollbar">
          {(
            [
              { id: 'inbox', label: 'Inbox', icon: Inbox, count: folderCounts.inboxUnread },
              { id: 'starred', label: 'Starred', icon: Star, count: 0 },
              { id: 'snoozed', label: 'Snoozed', icon: Clock, count: folderCounts.snoozedCount },
              { id: 'sent', label: 'Sent', icon: Send, count: 0 },
              { id: 'drafts', label: 'Drafts', icon: SquarePen, count: folderCounts.draftsCount },
              { id: 'spam', label: 'Spam', icon: AlertOctagon, count: folderCounts.spamCount },
              { id: 'trash', label: 'Trash', icon: Trash2, count: folderCounts.trashCount },
            ] as const
          ).map((folder) => {
            const isActive = activeFolder === folder.id && !selectedAliasFilter;
            const canDrop = folder.id !== 'drafts' && folder.id !== 'snoozed';
            const showBadge = folder.id !== 'sent' && folder.count > 0;

            return (
              <button
                key={folder.id}
                type="button"
                onDragOver={(e) => {
                  if (!canDrop) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverFolder !== folder.id) setDragOverFolder(folder.id);
                }}
                onDragLeave={() => {
                  if (dragOverFolder === folder.id) setDragOverFolder(null);
                }}
                onDrop={async (e) => {
                  if (!canDrop) return;
                  e.preventDefault();
                  setDragOverFolder(null);
                  const droppedId = e.dataTransfer.getData('text/plain');
                  const message = activeMailboxEmails.find((item) => item.id === droppedId);
                  if (!message || isReadOnlySharedView) return;
                  if (folder.id === 'starred') {
                    if (!message.isFlagged) await toggleEmailStar(message.id, true);
                  } else if (message.folder !== folder.id) {
                    await moveMessageWithFeedback(message, folder.id);
                  }
                }}
                onClick={() => {
                  setSelectedAliasFilter(null);
                  setSelectedEmailId(null);
                  setSelectedScheduledId(null);
                  setSearchQuery('');
                  setActiveFolder(folder.id);
                  router.push(`/mail/${folder.id}`);
                  if (isMobileDrawer) setIsMobileDrawerOpen(false);
                }}
                data-mail-icon-motion
                aria-label={folder.label}
                aria-describedby={folder.id === 'inbox' && showBadge ? `inbox-count-${isMobileDrawer ? 'drawer' : 'sidebar'}` : undefined}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  folderItem, itemHeight,
                  dragOverFolder === folder.id ? 'bg-zinc-200 text-zinc-950' : isActive ? folderActive : folderIdle,
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <folder.icon className={cn("w-4 h-4 shrink-0 transition-all duration-150 group-hover:scale-110", isActive ? "text-zinc-950 stroke-[2]" : "text-zinc-500 group-hover:text-zinc-800")} aria-hidden="true" />
                  <span className="truncate">{folder.label}</span>
                </div>

                {showBadge && (
                  <span className={cn( "min-w-5 rounded-md px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums",
                    isActive ? "bg-zinc-100 text-zinc-950 border border-zinc-200" : "bg-white text-zinc-700 border border-zinc-200"
                  )}
                    key={folder.count}>
                    {folder.count}{folder.id === 'inbox' && <span className="sr-only"> unread</span>}
                  </span>
                )}
              </button>
            );
          })}

          {/* Aliases Section with Expand / Collapse */}
          {activeMailboxAliases.length > 0 && (
            <div className="mt-4 space-y-0.5 border-t border-zinc-200 pt-3">
              <div className="flex items-center justify-between px-1 text-[11px] font-semibold  text-zinc-500">
                <button
                  type="button"
                  onClick={() => setIsAliasesExpanded(!isAliasesExpanded)}
                  className="flex min-h-8 w-full items-center gap-1.5 rounded-md px-1.5 text-left hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
                  aria-expanded={isAliasesExpanded}
                >
                  <ChevronRight
                    className={cn( "w-3.5 h-3.5 transition-transform duration-150",
                      isAliasesExpanded && "rotate-90"
                    )}
                  />
                  <span>Other addresses</span>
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
                        router.push('/mail/inbox');
                        setSearchQuery('');
                        setSelectedAliasFilter(isSelected ? null : cleanAliasEmail);
                        setSelectedEmailId(null);
                        if (isMobileDrawer) setIsMobileDrawerOpen(false);
                      }}
                      className={cn(folderItem, itemHeight, "text-xs", isSelected ? folderActive : folderIdle)}
                      aria-pressed={isSelected}
                    >
                      <div className="flex items-center gap-2.5 truncate">
                        <AtSign
                          className={cn( "w-4 h-4 shrink-0 transition-colors",
                            isSelected ? "text-zinc-950" : "text-zinc-500"
                          )}
                        />
                        <span className="min-w-0 truncate text-xs" title={cleanAliasEmail}>
                          {cleanAliasEmail}
                        </span>
                      </div>
                      {unreadCount > 0 && (
                        <span className="text-xs tabular-nums text-zinc-600">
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
            <div className="mt-4 space-y-0.5 border-t border-zinc-200 pt-3">
              <div className="flex items-center justify-between px-1 text-[11px] font-semibold  text-zinc-500">
                <button
                  type="button"
                  onClick={() => setIsGroupsExpanded(!isGroupsExpanded)}
                  className="flex min-h-8 w-full items-center gap-1.5 rounded-md px-1.5 text-left hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
                  aria-expanded={isGroupsExpanded}
                >
                  <ChevronRight
                    className={cn( "w-3.5 h-3.5 transition-transform duration-150",
                      isGroupsExpanded && "rotate-90"
                    )}
                  />
                  <span>Groups</span>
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
                        router.push('/mail/inbox');
                        setSearchQuery('');
                        setSelectedAliasFilter(isSelected ? null : cleanGroupEmail);
                        setSelectedEmailId(null);
                        if (isMobileDrawer) setIsMobileDrawerOpen(false);
                      }}
                      className={cn(folderItem, itemHeight, "text-xs", isSelected ? folderActive : folderIdle)}
                      aria-pressed={isSelected}
                      title={`${grp.name || cleanGroupEmail} (${cleanGroupEmail}) · ${grp.memberCount ?? grp.member_emails.length} member(s)`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Users
                          className={cn( "w-4 h-4 shrink-0 transition-colors",
                            isSelected ? "text-zinc-950" : "text-zinc-500"
                          )}
                        />
                        <div className="min-w-0 text-left">
                          <div className="text-[11px] font-medium truncate leading-tight">
                            {grp.name || cleanGroupEmail}
                          </div>
                          {grp.name && (
                            <div className="truncate text-xs leading-tight text-zinc-500">
                              {cleanGroupEmail}
                            </div>
                          )}
                        </div>
                      </div>
                      {unreadCount > 0 && (
                        <span className="text-xs tabular-nums text-zinc-600 shrink-0">
                          {unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          )}

          {/* Shared Mailboxes Section */}
          {sharedMailboxes.some(mailbox => mailbox.accessLevel !== 'SEND_AS') && (
            <div className="mt-4 space-y-0.5 border-t border-zinc-200 pt-3">
              <div className="px-2.5 pb-1 text-[11px] font-semibold  text-zinc-500">
                Shared mailboxes
              </div>
              {sharedMailboxes.filter(mailbox => mailbox.accessLevel !== 'SEND_AS').map((sm) => {
                const cleanSharedEmail = normalizeAddress(sm.email);
                const isSelected = selectedAliasFilter?.toLowerCase() === cleanSharedEmail;
                return (
                  <button
                    key={sm.id}
                    type="button"
                    onClick={() => {
                      setActiveFolder('inbox');
                      router.push('/mail/inbox');
                      setSearchQuery('');
                      setSelectedAliasFilter(isSelected ? null : cleanSharedEmail);
                      setSelectedEmailId(null);
                      if (isMobileDrawer) setIsMobileDrawerOpen(false);
                    }}
                    className={cn(folderItem, itemHeight, "text-xs", isSelected ? folderActive : folderIdle)}
                      aria-pressed={isSelected}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <Inbox
                        className={cn( "w-4 h-4 shrink-0 transition-colors",
                          isSelected ? "text-zinc-950" : "text-zinc-500"
                        )}
                      />
                      <span className="min-w-0 truncate text-xs" title={sm.displayName}>
                        {cleanSharedEmail}
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px] text-zinc-500">
                      {sm.accessLevel === 'READ_ONLY' ? 'Read only' : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        {/* Bottom Pinned Items */}
        <div className="mt-auto shrink-0 space-y-1 border-t border-zinc-200 bg-zinc-50 p-3">
          {isMobileDrawer && (
            <button type="button" className={cn(folderItem, itemHeight, folderIdle, "justify-start gap-2.5")}
              disabled={isRefreshing} onClick={() => {
                setIsMobileDrawerOpen(false);
                void handleManualRefresh();
              }}>
              <RefreshCw className="w-4 h-4 shrink-0 text-zinc-500 group-hover:text-zinc-800" aria-hidden="true" />
              <span>Refresh mail</span>
            </button>
          )}
          {!isMobileDrawer && (
            <button
              type="button"
              onClick={() => setIsShortcutsHelpOpen(true)}
              className={cn(folderItem, itemHeight, folderIdle, "justify-start gap-2.5")}
              title="Keyboard shortcuts cheat sheet"
            >
              <Keyboard className="w-4 h-4 shrink-0 text-zinc-500 group-hover:text-zinc-800" aria-hidden="true" />
              <span>Shortcuts</span>
              <kbd className="ml-auto rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-zinc-600">?</kbd>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSettingsInitialTab(undefined);
              setIsSettingsModalOpen(true);
              if (isMobileDrawer) setIsMobileDrawerOpen(false);
            }}
            className={cn(folderItem, itemHeight, folderIdle, "justify-start gap-2.5")}
            title="RevletMail Settings"
          >
            <Settings className="w-4 h-4 shrink-0 text-zinc-500 group-hover:text-zinc-800" aria-hidden="true" />
            <span>Settings</span>
          </button>
        </div>
      </div>
    );
  };

  const mailTime = useMemo(() => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }), []);
  function mailInitials(label: string) {
    const parts = label.split('@')[0].trim().split(/[\s._-]+/u).filter(Boolean);
    return parts.slice(0, 2).map((part) => Array.from(part)[0]).join('').toLocaleUpperCase() || '–';
  }

  const isReading = Boolean(selectedEmailId || selectedScheduledId || pathname?.startsWith('/mail/thread/') || unknownFolderSlug);
  const showSearchSuggestions = isSearchFocused && !isSearchFilterOpen && !isScheduledFolder;
  const searchWaiting = Boolean(searchKey && (isSearchingServer || resolvedSearchQuery !== searchKey));
  const searchFailed = Boolean(searchKey && !searchWaiting && mailSyncError?.startsWith('Could not load search results'));


  const animateButtonIcon = (event: React.MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('button[data-mail-icon-motion]');
    if (!button || button.disabled || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const icon = button.querySelector('svg');
    if (!icon?.animate) return;
    icon.getAnimations().find((animation) => animation.id === 'mail-icon-tap')?.cancel();
    const animation = icon.animate(
      [{ translate: '0 0' }, { translate: '0 -2px', offset: 0.55 }, { translate: '0 0' }],
      { duration: 170, easing: 'ease-out' },
    );
    animation.id = 'mail-icon-tap';
  };

  return (
    <div onClickCapture={animateButtonIcon} className="relative flex h-screen h-[100dvh] w-full overflow-hidden bg-zinc-50 pt-[env(safe-area-inset-top)] text-zinc-950 antialiased">
      {security.dialog}
      {/* Desktop folders */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-zinc-200 bg-zinc-50">
        {renderSidebarNav(false)}
      </aside>

      {/* Mobile & Tablet Navigation Drawer */}
      <Sheet open={isMobileDrawerOpen} onOpenChange={setIsMobileDrawerOpen}>
        <SheetContent side="left" className="w-64 p-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] border-r border-zinc-200 bg-zinc-50 text-zinc-950 flex flex-col h-full data-[state=open]:duration-200 data-[state=closed]:duration-150 [&>button]:hidden">
          <SheetHeader className="sr-only">
            <SheetTitle>Mail folders</SheetTitle>
          </SheetHeader>
          {renderSidebarNav(true)}
        </SheetContent>
      </Sheet>

      {/* 2. MAIN WORKSPACE: HEADER + SPLIT THREAD LIST & READING PANE */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-white">
        {/* Top Header Bar */}
        <header className={cn("relative flex h-14 shrink-0 items-center gap-2 border-b border-zinc-200 bg-white px-3 sm:px-5 md:gap-3", isReading && "hidden md:flex")}>
          <div className="flex shrink-0 items-center gap-2 lg:hidden">
            <button type="button" onClick={() => setIsMobileDrawerOpen(true)}
              data-mail-icon-motion
              className="relative grid size-9 place-items-center rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 transition-colors" aria-label="Folders" aria-expanded={isMobileDrawerOpen}>
              <Menu className="w-4 h-4" aria-hidden="true" />
              {folderCounts.inboxUnread > 0 && (
                <span key={folderCounts.inboxUnread} className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-zinc-950" aria-hidden="true" />
              )}
            </button>
            <div className="hidden items-center gap-2 md:flex">
              <img src="/brand/revletmail-mark.svg" alt="" className="w-6 h-6 shrink-0" />
              <span className="font-headline text-[18px] font-bold tracking-tight text-zinc-950">Revlet<span className="font-medium text-zinc-600">Mail</span></span>
            </div>
          </div>
          {isScheduledFolder && (
            <div className="flex flex-1 items-center gap-2 text-sm font-semibold md:hidden">
              <img src="/brand/revletmail-mark.svg" alt="" className="size-5" /> RevletMail
            </div>
          )}
          {/* Search Bar */}
          <div ref={searchContainerRef} className={cn("mr-auto min-w-0 max-w-2xl flex-1 md:relative", isScheduledFolder && "hidden")}>
            <div className="relative flex w-full items-center">
              {searchWaiting ? (
                <Loader2 className="animate-spin absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-700 pointer-events-none" aria-hidden="true" />
              ) : (
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              )}
              <input
                ref={searchInputRef}
                id="webmail-search-input"
                value={searchQuery}
                aria-controls="mail-search-suggestions"
                enterKeyHint="search"
                onFocus={() => setIsSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setIsSearchFocused(true);
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'ArrowDown' && showSearchSuggestions) {
                    e.preventDefault();
                    const panel = searchSuggestionsRef.current;
                    (panel?.querySelector<HTMLElement>('[data-search-hit]') || panel?.querySelector('button'))?.focus();
                  } else if (e.key === 'Enter' || e.key === 'Escape') {
                    e.preventDefault();
                    setIsSearchFilterOpen(false);
                    setIsSearchFocused(false);
                    e.currentTarget.blur();
                  }
                }}
                type="search"
                aria-label="Search mail"
                placeholder="Search mail"
                className="w-full h-9 pl-9 pr-[4.5rem] md:pr-24 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100/70 focus:bg-white text-sm text-zinc-950 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 transition-all duration-150 [&::-webkit-search-cancel-button]:hidden"
              />
              <div className="absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center md:right-1.5 md:gap-1">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      handleResetFilter();
                      setIsSearchFocused(false);
                      setIsSearchFilterOpen(false);
                    }}
                    className="grid h-8 w-7 place-items-center rounded-md text-zinc-600 hover:bg-zinc-200 hover:text-zinc-950"
                    aria-label="Clear search"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCommandPaletteOpen(true)}
                  className="hidden md:inline-flex items-center rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-zinc-600 hover:border-zinc-300 hover:text-zinc-950 transition-colors"
                  title="Command Palette (Cmd+K)"
                >
                  ⌘K
                </button>
                {/* Gmail-Style Filter Trailing Button */}
                <button
                  ref={filterButtonRef}
                  type="button"
                  onClick={() => setIsSearchFilterOpen((prev) => !prev)}
                  className={cn( "grid h-8 w-8 place-items-center rounded-md text-zinc-600 hover:bg-zinc-200/80 hover:text-zinc-950 transition-colors",
                    isSearchFilterOpen && "bg-zinc-200 text-zinc-950 font-semibold"
                  )}
                  aria-label="Search options"
                  aria-expanded={isSearchFilterOpen}
                  title="Search options"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div id="mail-search-suggestions" ref={searchSuggestionsRef}
              className="mail-search-panel absolute inset-x-2 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg md:inset-x-0"
              data-open={showSearchSuggestions}
              inert={!showSearchSuggestions}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  searchInputRef.current?.focus();
                  setIsSearchFocused(false);
                  return;
                }
                const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                const next = index + (event.key === 'ArrowDown' ? 1 : -1);
                event.preventDefault();
                if (next < 0) searchInputRef.current?.focus();
                else buttons[Math.min(next, buttons.length - 1)]?.focus();
              }}>
                <div className="flex flex-wrap gap-1.5 border-b border-zinc-100 px-3 py-2">
                  {([
                    ['Unread', 'is:unread'], ['Starred', 'is:starred'], ['With files', 'has:attachment'],
                    ['Sent', 'in:sent'], ['Include Spam and Trash', 'in:anywhere'],
                  ] as const).map(([label, token]) => {
                    const active = searchQuery.toLowerCase().split(/\s+/).includes(token);
                    return (
                      <button key={token} type="button" aria-pressed={active}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => setSearchQuery((previous) => active
                          ? previous.split(/\s+/).filter((term) => term.toLowerCase() !== token).join(' ')
                          : `${previous.trim()} ${token}`.trim())}
                        className={cn("min-h-9 rounded-lg border px-2.5 text-xs font-medium transition-colors",
                          active ? "border-zinc-950 bg-zinc-950 text-white" : "border-zinc-200 text-zinc-700 hover:bg-zinc-100")}>
                        {label}
                      </button>
                    );
                  })}
                </div>
                {searchTerm && (
                  <div aria-busy={searchWaiting} className="max-h-56 divide-y divide-zinc-100 overflow-y-auto overscroll-contain">
                    {searchWaiting ? (
                      <div role="status" className="flex items-center gap-2 px-4 py-3 text-sm text-zinc-600">
                        <Loader2 className="size-3.5 animate-spin text-zinc-700" aria-hidden="true" />
                        <span>Searching mail…</span>
                      </div>
                    ) : searchFailed ? (
                      <div className="flex items-center justify-between gap-2 px-4 py-2 text-sm text-zinc-700">
                        Could not search mail
                        <button type="button" className="min-h-11 shrink-0 px-2 font-medium underline" onClick={() => setSearchRetry((value) => value + 1)}>Try again</button>
                      </div>
                    ) : filteredEmails.length === 0 ? (
                      <p role="status" className="px-4 py-3 text-sm text-zinc-600">No matching messages</p>
                    ) : (
                      <div className="divide-y divide-zinc-100" key={resolvedSearchQuery}>
                        {filteredEmails.slice(0, 5).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          data-search-hit
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            setIsSearchFocused(false);
                            if (item.folder === 'drafts') {
                              resumeDraft(item);
                              return;
                            }
                            threadOpenedInAppRef.current = true;
                            setSelectedEmailId(item.id);
                            router.push(`/mail/thread/${encodeURIComponent(item.threadId || item.id)}`);
                            if (item.isUnread) toggleEmailRead(item.id, true);
                          }}
                          className="flex min-h-11 w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-100"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {highlightSearchText(item.subject || '(No Subject)')}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {item.from?.name || item.from?.email} · {item.snippet}
                            </div>
                          </div>
                          <span className="shrink-0 text-xs capitalize text-zinc-600">
                            {item.folder}
                          </span>
                        </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
            </div>

            {/* Advanced search */}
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
                    filterButtonRef.current?.focus();
                  }
                }}
                className="absolute inset-x-2 top-full z-50 mt-1 flex md:inset-x-0 max-h-[min(66dvh,32rem)] flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl border border-zinc-200 bg-white p-4 text-zinc-900 shadow-lg"
                aria-label="Search options"
              >
                {/* From */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <label className="w-24 text-xs sm:text-sm text-slate-600 shrink-0 font-medium">From</label>
                  <input
                    type="text"
                    value={filterFrom}
                    onChange={(e) => setFilterFrom(e.target.value)}
                    placeholder="sender@domain.com"
                    className="min-w-0 flex-1 bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-base md:text-sm text-zinc-900 placeholder:text-zinc-500 py-2 transition-colors"
                  />
                </div>

                {/* To */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <label className="w-24 text-xs sm:text-sm text-slate-600 shrink-0 font-medium">To</label>
                  <input
                    type="text"
                    value={filterTo}
                    onChange={(e) => setFilterTo(e.target.value)}
                    placeholder="recipient@domain.com"
                    className="min-w-0 flex-1 bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-base md:text-sm text-zinc-900 placeholder:text-zinc-500 py-2 transition-colors"
                  />
                </div>

                {/* Subject */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <label className="w-24 text-xs sm:text-sm text-slate-600 shrink-0 font-medium">Subject</label>
                  <input
                    type="text"
                    value={filterSubject}
                    onChange={(e) => setFilterSubject(e.target.value)}
                    className="min-w-0 flex-1 bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 transition-colors"
                  />
                </div>

                {/* Has the words */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <label className="w-24 text-xs sm:text-sm text-slate-600 shrink-0 font-medium">Has the words</label>
                  <input
                    type="text"
                    value={filterHasWords}
                    onChange={(e) => setFilterHasWords(e.target.value)}
                    className="min-w-0 flex-1 bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 transition-colors"
                  />
                </div>

                {/* Doesn't have */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <label className="w-24 text-xs sm:text-sm text-slate-600 shrink-0 font-medium">Doesn&apos;t have</label>
                  <input
                    type="text"
                    value={filterDoesntHave}
                    onChange={(e) => setFilterDoesntHave(e.target.value)}
                    className="min-w-0 flex-1 bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 transition-colors"
                  />
                </div>

                {/* Size */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <label className="w-24 text-xs sm:text-sm text-slate-600 shrink-0 font-medium">Size</label>
                  <div className="flex-1 flex items-center gap-4">
                    <div className="relative min-w-0 flex-1 flex items-center">
                      <select
                        value={filterSizeOp}
                        onChange={(e) => setFilterSizeOp(e.target.value as 'greater' | 'less')}
                        className="w-full appearance-none bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 pl-1 pr-7 cursor-pointer"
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
                        className="w-full appearance-none bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 pl-1 pr-7 cursor-pointer"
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
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <label className="w-24 text-xs sm:text-sm text-slate-600 shrink-0 font-medium">Date within</label>
                  <div className="flex-1 flex items-center gap-4">
                    <div className="relative min-w-0 flex-1 flex items-center">
                      <select
                        value={filterDateWithin}
                        onChange={(e) => setFilterDateWithin(e.target.value)}
                        className="w-full appearance-none bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 pl-1 pr-7 cursor-pointer"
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
                        className="w-full bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 pr-7 cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0"
                      />
                      <Calendar className="w-3.5 h-3.5 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                </div>

                {/* Search */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <label className="w-24 text-xs sm:text-sm text-slate-600 shrink-0 font-medium">Search</label>
                  <div className="relative flex-1 flex items-center">
                    <select
                      value={filterFolder}
                      onChange={(e) => setFilterFolder(e.target.value)}
                      className="w-full appearance-none bg-transparent border-0 border-b border-slate-200 focus:border-b-2 focus:border-zinc-950 focus:outline-none text-xs sm:text-[13px] text-slate-900 py-1.5 pl-1 pr-7 cursor-pointer"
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
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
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
          <div className="ml-auto flex min-h-12 shrink-0 items-center gap-1 md:gap-2">
            <button type="button" onClick={() => openComposeNew(selectedAliasFilter || undefined)}
              className="hidden min-h-10 items-center gap-2 rounded-lg bg-zinc-950 px-3 text-sm font-medium text-white hover:bg-zinc-800 md:inline-flex lg:hidden">
              <Plus size={16} aria-hidden="true" />
              Compose
            </button>

            {/* Profile Widget: (Avatar) Name | Organization Name */}
            <button
              type="button"
              onClick={() => setIsProfileModalOpen(true)}
              className="h-8 px-2 sm:px-2.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 flex items-center gap-2 text-xs transition-colors shrink-0 shadow-2xs"
              title={`${userDisplayName} | ${orgDisplayName}`}
              aria-label="Account"
            >
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-zinc-950 text-[11px] font-bold text-white">
                {mailInitials(userDisplayName)}
              </span>
              <span className="hidden md:inline-flex items-center gap-1.5 min-w-0">
                <span className="max-w-32 truncate font-bold text-zinc-950">
                  {userDisplayName}
                </span>
                <span className="text-zinc-300 font-normal" aria-hidden="true">|</span>
                <span className="max-w-36 truncate font-medium text-zinc-600">
                  {orgDisplayName}
                </span>
              </span>
            </button>
          </div>
        </header>

        {isOffline && (
          <div role="status" className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-50 px-4 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <WifiOff className="size-4 shrink-0" aria-hidden="true" />
              You’re offline. Reconnect to refresh your mailbox.
            </span>
            <button type="button" className="min-h-11 shrink-0 px-2 font-medium underline underline-offset-4" onClick={() => void handleManualRefresh()}>
              Try again
            </button>
          </div>
        )}

        {/* Folder actions — flush to left & right edges */}
        <div className={cn("flex min-h-11 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-2.5 text-zinc-800 md:px-3", isReading && "hidden md:flex")}>
          <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            <button
              type="button"
              onClick={() => {
                if (checkedIds.size === paginatedEmails.length && paginatedEmails.length > 0) {
                  setCheckedIds(new Set());
                } else {
                  setCheckedIds(new Set(paginatedEmails.map((e) => e.id)));
                }
              }}
              className="grid size-8 shrink-0 place-items-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-40 transition-colors"
              disabled={paginatedEmails.length === 0}
              aria-label="Select this page"
              title="Select this page"
            >
              {checkedIds.size > 0 && checkedIds.size === paginatedEmails.length ? (
                <CheckSquare className="w-3.5 h-3.5 text-zinc-950" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
            </button>

            {!checkedIds.size && (
              <h1 className="min-w-0 truncate font-headline text-[15px] font-bold tracking-tight text-zinc-950">
                {trimmedSearch ? 'Search results' : selectedAliasFilter || folderTitle}
              </h1>
            )}
            {checkedIds.size > 0 ? (
              <div className="flex items-center gap-2 pl-2 border-l border-slate-200 shrink-0 whitespace-nowrap">
                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0">
                  <span>{checkedIds.size} selected</span>
                  <button
                    type="button"
                    onClick={() => setCheckedIds(new Set())}
                    className="ml-0.5 rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                    aria-label="Clear selection"
                    title="Clear selection"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>

                {/* If viewing Drafts: ONLY show Discard draft */}
                {activeFolder === 'drafts' ? (
                  <button
                    type="button"
                    onClick={() => handleBatch('delete')}
                    className="h-8 px-2.5 rounded-lg text-xs hover:bg-red-50 text-red-600 border border-red-200 bg-white font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-2xs"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-red-500" />
                    <span>Discard draft{checkedIds.size > 1 ? 's' : ''}</span>
                  </button>
                ) : activeFolder === 'trash' || activeFolder === 'spam' ? (
                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white divide-x divide-slate-200 shadow-2xs overflow-hidden">
                    <button type="button" onClick={() => handleBatch(activeFolder === 'spam' ? 'not_spam' : 'inbox')}
                      className="h-8 px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5">
                      {activeFolder === 'spam' ? <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> : <RotateCcw className="w-3.5 h-3.5 text-slate-600" />}
                      <span>{activeFolder === 'spam' ? 'Not spam' : 'Move to Inbox'}</span>
                    </button>
                    <button type="button" onClick={() => handleBatch('destroy')}
                      className="h-8 px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 inline-flex items-center gap-1.5">
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete forever</span>
                    </button>
                  </div>
                ) : activeFolder === 'snoozed' ? (
                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white divide-x divide-slate-200 shadow-2xs overflow-hidden">
                    <button type="button" disabled={isReadOnlySharedView} onClick={handleUnsnoozeSelected}
                      className="h-8 px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5">
                      <Inbox className="w-3.5 h-3.5 text-slate-600" />
                      <span>Move to Inbox</span>
                    </button>
                    <button type="button" disabled={isReadOnlySharedView} onClick={() => openSnoozeTime('selection')}
                      className="h-8 px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-600" />
                      <span>Change time</span>
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Desktop Segmented Batch Action Widget */}
                    <div className="hidden md:inline-flex items-center rounded-lg border border-slate-200 bg-white divide-x divide-slate-200 shadow-2xs overflow-hidden">
                      <button
                        type="button"
                        onClick={() => void handleBatch(activeFolder === 'archive' ? 'inbox' : 'archive')}
                        className="h-8 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 inline-flex items-center gap-1.5 transition-colors"
                        title={activeFolder === 'archive' ? 'Move to Inbox' : 'Archive'}
                      >
                        {activeFolder === 'archive' ? <Inbox className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                        <span>{activeFolder === 'archive' ? 'Move to Inbox' : 'Archive'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBatch('read')}
                        className="h-8 w-8 grid place-items-center text-slate-600 hover:bg-slate-50 hover:text-slate-950 transition-colors"
                        aria-label="Mark as read"
                        title="Mark as read"
                      >
                        <MailOpen className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBatch('unread')}
                        className="h-8 w-8 grid place-items-center text-slate-600 hover:bg-slate-50 hover:text-slate-950 transition-colors"
                        aria-label="Mark as unread"
                        title="Mark as unread"
                      >
                        <Mail className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBatch('star')}
                        className="h-8 w-8 grid place-items-center text-slate-600 hover:bg-slate-50 hover:text-amber-600 transition-colors"
                        aria-label="Add stars"
                        title="Add stars"
                      >
                        <Star className="w-3.5 h-3.5" />
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="h-8 w-8 grid place-items-center text-slate-600 hover:bg-slate-50 hover:text-slate-950 transition-colors"
                            disabled={isReadOnlySharedView}
                            aria-label="Snooze selected"
                            title="Snooze selected"
                          >
                            <Clock className="w-3.5 h-3.5" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-56">
                          {renderSnoozeChoices('selection')}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <button
                        type="button"
                        onClick={() => void handleBatch('spam')}
                        className="h-8 w-8 grid place-items-center text-slate-600 hover:bg-amber-50 hover:text-amber-700 transition-colors"
                        aria-label="Report spam"
                        title="Report spam"
                      >
                        <AlertOctagon className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBatch('delete')}
                        className="h-8 w-8 grid place-items-center text-slate-600 hover:bg-red-50 hover:text-red-600 transition-colors"
                        aria-label="Move to Trash"
                        title="Move to Trash"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Mobile Compact Batch Actions */}
                    <div className="flex items-center gap-1 md:hidden">
                      <button type="button" onClick={() => void handleBatch(activeFolder === 'archive' ? 'inbox' : 'archive')}
                        className="min-h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 hover:bg-slate-50">
                        {activeFolder === 'archive' ? 'Move to Inbox' : 'Archive'}
                      </button>
                      <button type="button" onClick={() => void handleBatch('delete')} aria-label="Move to Trash" title="Move to Trash"
                        className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-700 hover:bg-slate-100">
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button type="button" aria-label="More selection actions"
                            className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-700 hover:bg-slate-100">
                            <MoreVertical size={17} aria-hidden="true" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem className="min-h-10" onSelect={() => void handleBatch('read')}>Mark as read</DropdownMenuItem>
                          <DropdownMenuItem className="min-h-10" onSelect={() => void handleBatch('unread')}>Mark as unread</DropdownMenuItem>
                          <DropdownMenuItem className="min-h-10" onSelect={() => void handleBatch('star')}>Add stars</DropdownMenuItem>
                          <DropdownMenuItem className="min-h-10" onSelect={() => void handleBatch('unstar')}>Remove stars</DropdownMenuItem>
                          <DropdownMenuSub>
                            <DropdownMenuSubTrigger disabled={isReadOnlySharedView} className="min-h-10">Snooze</DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="w-56">{renderSnoozeChoices('selection')}</DropdownMenuSubContent>
                          </DropdownMenuSub>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="min-h-10 text-red-700" onSelect={() => void handleBatch('spam')}>Report spam</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </>
                )}
              </div>
            ) : null}
          </div>

          <nav aria-label="Email list pagination" aria-busy={isLoadingPage} className={cn("flex shrink-0 items-center gap-2 sm:gap-2.5", checkedIds.size > 0 && "hidden md:flex")}>
            <button
              type="button"
              onClick={handleManualRefresh}
              data-mail-icon-motion
              className="inline-flex size-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 transition-colors disabled:opacity-50 shadow-2xs"
              disabled={isRefreshing}
              title="Refresh mail"
              aria-label="Refresh mail"
            >
              <RefreshCw className={cn('w-3.5 h-3.5', isRefreshing && 'animate-spin text-zinc-950')} />
            </button>
            <span className="text-xs font-medium tabular-nums text-zinc-700" aria-live="polite">
              {isLoadingPage
                ? "Loading…"
                : isEmailsLoading && !paginatedEmails.length
                ? "Loading…"
                : startIdx === 0
                ? "Showing 0 of 0"
                : `Showing ${startIdx}–${endIdx} of ${exactTotal !== null ? exactTotal : filteredEmails.length}`}
            </span>
            <div className="inline-flex items-center rounded-lg border border-zinc-200 bg-white divide-x divide-zinc-200 shadow-2xs overflow-hidden">
              <button
                type="button"
                data-mail-icon-motion
                onClick={() => goToPage(safePage - 1)}
                disabled={safePage <= 1 || isLoadingPage}
                className="flex size-8 items-center justify-center text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-35 disabled:hover:bg-white transition-colors"
                title="Previous page"
                aria-label="Previous page"
              >
                <ChevronLeft className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-mail-icon-motion
                onClick={() => goToPage(safePage + 1)}
                disabled={!canGoNext || isLoadingPage}
                className="flex size-8 items-center justify-center text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-35 disabled:hover:bg-white transition-colors"
                title="Next page"
                aria-label="Next page"
              >
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </nav>
        </div>

        {/* Master-Detail Split Pane */}
        <div className="flex-1 flex flex-row min-h-0 overflow-hidden">
          {/* Thread List Column */}
          <div
            ref={listScrollRef}
            tabIndex={0}
            role="group"
            aria-label="Message list"
            aria-busy={isLoadingPage || (isEmailsLoading && !paginatedEmails.length)}
            onScroll={(event) => {
              const positions = folderViewStateRef.current;
              positions.delete(currentViewKey);
              positions.set(currentViewKey, { scrollTop: event.currentTarget.scrollTop, page: safePage });
              if (positions.size > 40) positions.delete(positions.keys().next().value!);
              if (newMessagesPillCount > 0 && (listScrollRef.current?.scrollTop ?? 0) <= 24) {
                setNewMessagesPillCount(0);
              }
            }}
            className={cn(
              'mail-list-scroll relative flex min-h-0 min-w-0 w-full shrink-0 flex-col overflow-y-auto overscroll-contain bg-white pb-[calc(4.5rem+env(safe-area-inset-bottom))] focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-zinc-500 md:w-[340px] md:border-r md:border-zinc-200 md:pb-0 lg:w-[375px]',
              isReading && 'hidden md:flex',
              unknownFolderSlug && '!hidden'
            )}
          >
            <span role="status" className="sr-only">
              {newMessagesPillCount > 0 ? `${newMessagesPillCount} new ${newMessagesPillCount === 1 ? 'message' : 'messages'}` : ''}
            </span>
            {newMessagesPillCount > 0 && (
              <div className="sticky top-2 z-30 flex h-0 shrink-0 items-start justify-center pointer-events-none px-3">
                <button
                  type="button"
                  onClick={() => {
                    if (safePage > 1) selectPage(1);
                    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                    listScrollRef.current?.scrollTo({ top: 0, behavior: reduce ? 'instant' : 'smooth' });
                    setNewMessagesPillCount(0);
                  }}
                  data-mail-icon-motion
                  className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full bg-zinc-950 px-3.5 text-xs font-medium text-white shadow-md hover:bg-zinc-800 transition-colors"
                >
                  <MailOpen className="mail-envelope size-4" aria-hidden="true" />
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
                <span>{mailSyncError.replace(/\s*Try again\.?$/, '')}</span>
                <button type="button" className="ml-3 min-h-11 px-2 font-semibold underline underline-offset-4" onClick={() => {
                  if (mailSyncError.startsWith('Could not load the next page')) void goToPage(safePage + 1);
                  else if (searchKey && searchFailed) setSearchRetry((index) => index + 1);
                  else void handleManualRefresh();
                }}>
                  Try again
                </button>
              </p>
            )}
            {(isEmailsLoading || isRefreshing || searchWaiting) && !paginatedEmails.length && !(activeFolder === 'sent' && !trimmedSearch && !selectedAliasFilter && safePage === 1 && scheduledItems.length > 0) ? (
              <div aria-label={searchWaiting ? 'Searching messages' : 'Loading messages'} role="status" className="divide-y divide-zinc-200/60">
                {searchWaiting && (
                  <div className="flex items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs font-medium text-zinc-700">
                    <Loader2 className="size-3.5 animate-spin text-zinc-900" aria-hidden="true" />
                    <span>Searching messages…</span>
                  </div>
                )}
                <span className="sr-only">{searchWaiting ? 'Searching messages…' : 'Loading messages…'}</span>
                {Array.from({ length: 10 }, (_, i) => (
                  <div key={i} aria-hidden="true" className="flex h-[68px] gap-2.5 bg-white px-4 py-3 motion-safe:animate-pulse">
                    <div className="mt-0.5 size-3.5 shrink-0 rounded bg-zinc-200/70" />
                    <div className="grid min-w-0 flex-1 content-between">
                      <div className="flex justify-between gap-3">
                        <div className="h-3 w-28 max-w-[60%] rounded bg-zinc-200/70" />
                        <div className="h-2.5 w-12 shrink-0 rounded bg-zinc-200/70" />
                      </div>
                      <div className="h-3 w-48 max-w-[85%] rounded bg-zinc-200/70" />
                      <div className="h-2.5 w-64 max-w-full rounded bg-zinc-100" />
                    </div>
                  </div>
                ))}
              </div>
            ) : paginatedEmails.length === 0 && mailSyncError ? null : paginatedEmails.length === 0 && !(activeFolder === 'sent' && !trimmedSearch && !selectedAliasFilter && safePage === 1 && scheduledItems.length > 0) ? (
              <div className="p-8 text-center space-y-2 m-auto">
                <Inbox className="w-8 h-8 text-zinc-300 mx-auto stroke-[1.25]" />
                <p className="text-base font-semibold text-zinc-900">{searchQuery.trim() ? "No matching messages" : folderTitle === "Inbox" ? "Inbox is clear" : `No messages in ${folderTitle}`}</p>
                <p className="text-sm text-zinc-600 max-w-xs">
                  {selectedAliasFilter
                    ? `No messages for ${selectedAliasFilter}.`
                    : searchQuery.trim() ? 'Try a different search.'
                    : activeFolder === 'starred' ? 'Star messages to find them here.'
                    : activeFolder === 'snoozed' ? 'Snoozed messages return to Inbox at the time you choose.'
                    : activeFolder === 'archive' ? 'Archived messages appear here.'
                    : ''}
                </p>
              </div>
            ) : (
              <div
                key={`${activeFolder}:${selectedAliasFilter ?? ''}:${safePage}:${resolvedSearchQuery}`}
                role="region"
                aria-label={trimmedSearch ? 'Search results' : `${folderTitle} messages`}
              >
                <ul className="list-none divide-y divide-zinc-200 p-0">
                  {activeFolder === 'sent' && !trimmedSearch && !selectedAliasFilter && safePage === 1 && scheduledItems.map((sched) => {
                    const isSchedSelected = selectedScheduledId === sched.id;
                    const schedTo = sched.to?.length ? sched.to.join(', ') : '(No recipient)';
                    const schedDate = new Date(sched.sendAt);
                    const schedLabel = Number.isFinite(schedDate.getTime())
                      ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(schedDate)
                      : '';
                    return (
                      <li
                        key={`scheduled:${sched.id}`}
                        onClick={() => {
                          setSelectedEmailId(null);
                          setSelectedScheduledId(sched.id);
                          setIsSearchFocused(false);
                        }}
                        className={cn(
                          'group relative px-3.5 py-3.5 cursor-pointer transition-colors text-left flex gap-2.5',
                          isSchedSelected ? 'bg-zinc-100/90' : 'bg-white hover:bg-zinc-50/90'
                        )}
                      >
                        {isSchedSelected && (
                          <span className="hidden md:block absolute left-0 top-0 bottom-0 w-1 bg-zinc-950" />
                        )}
                        <div className="pt-0.5 shrink-0">
                          <CalendarClock className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
                        </div>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[13px] font-semibold text-zinc-900">
                              to: {schedTo}
                            </span>
                            <span
                              className={cn(
                                'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                                sched.status === 'failed'
                                  ? 'bg-red-50 text-red-700 border border-red-200'
                                  : 'bg-zinc-900 text-white'
                              )}
                              title={schedLabel ? `Scheduled for ${schedLabel}` : 'Scheduled'}
                            >
                              {sched.status === 'failed' ? 'Failed' : sched.status === 'dispatching' ? 'Sending' : 'Scheduled'}
                            </span>
                          </div>
                          <div className="truncate text-[13px] font-semibold text-zinc-800">
                            {sched.subject || '(No Subject)'}
                          </div>
                          {schedLabel && (
                            <div className="truncate text-xs text-zinc-500">
                              Scheduled for {schedLabel}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                  {paginatedEmails.map((email) => {
                    const isSelected = selectedEmail?.id === email.id;
                    const isChecked = checkedIds.has(email.id);
                    const isDraft = email.folder === 'drafts';
                    const isSent = activeFolder === 'sent' || email.folder === 'sent';
                    const isolatedFolder = email.folder === 'spam' || email.folder === 'trash';
                    const isRowUnread = email.isUnread || (!isolatedFolder && Boolean(email.threadId && unreadThreadIds.has(email.threadId)));
                    const isRowStarred = email.isFlagged || (!isolatedFolder && Boolean(email.threadId && starredThreadIds.has(email.threadId)));
                    const subject = email.subject || '(No Subject)';
                    const isReply = subject.trim().toLowerCase().startsWith('re:');
                    const count = !isolatedFolder && email.threadId ? threadCounts.get(email.threadId) || 1 : 1;
                    const cleanSnippet = (() => {
                      const raw = (email.snippet || '').trim();
                      if (!raw || raw.toLowerCase() === 'none' || raw.toLowerCase() === 'null') return '';
                      return raw;
                    })();

                    const openMessage = () => {
                      if (checkedIds.size > 0) {
                        toggleSelectRow(email.id);
                        return;
                      }
                      if (isDraft) {
                        resumeDraft(email);
                        return;
                      }
                      threadOpenedInAppRef.current = true;
                      setIsSearchFocused(false);
                      setSelectedScheduledId(null);
                      setSelectedEmailId(email.id);
                      router.push(`/mail/thread/${encodeURIComponent(email.threadId || email.id)}`);
                      if (!isRowUnread) return;
                      const unreadIds = email.threadId
                        ? activeMailboxEmails.filter((item) => item.threadId === email.threadId && item.isUnread
                          && (isolatedFolder ? item.folder === email.folder : item.folder !== 'spam' && item.folder !== 'trash')).map((item) => item.id)
                        : [email.id];
                      if (unreadIds.length > 1) void batchActionEmails(unreadIds, 'read');
                      else toggleEmailRead(unreadIds[0] || email.id, true);
                    };

                    return (
                      <li
                        key={email.id}
                        data-message-row={email.id}
                        tabIndex={-1}
                        draggable={!isReadOnlySharedView && !isDraft && !checkedIds.size}
                        onDragStart={(event) => {
                          event.dataTransfer.setData('text/plain', email.id);
                          event.dataTransfer.effectAllowed = 'move';
                        }}
                        onClick={openMessage}
                        onMouseEnter={() => {
                          if (email.isSummaryOnly && !isDraft) {
                            void loadFullThread(email.threadId, email.id, { prefetch: true });
                          }
                        }}
                        style={{ contentVisibility: 'auto', containIntrinsicSize: '84px' }}
                        className={cn(
                          'group relative px-3.5 py-3.5 cursor-pointer transition-colors text-left flex gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400/70 focus-visible:ring-inset',
                          isSelected
                            ? 'bg-zinc-100/90'
                            : isChecked
                            ? 'bg-zinc-100/75'
                            : isRowUnread
                            ? 'bg-white hover:bg-zinc-50/90'
                            : 'bg-zinc-50/40 hover:bg-zinc-100/60',
                        )}
                      >
                        {/* Left Active Marker */}
                        {isSelected && (
                          <span className="hidden md:block absolute left-0 top-0 bottom-0 w-1 bg-zinc-950" />
                        )}

                        {/* Selection Checkbox */}
                        <div
                          className="pt-0.5 shrink-0"
                          onClick={(e) => {
                            e.stopPropagation();
                          }}
                        >
                          <Checkbox
                            checked={isChecked}
                            onCheckedChange={() => toggleSelectRow(email.id)}
                            aria-label="Select message"
                            className="h-3.5 w-3.5 rounded border-zinc-300 data-[state=checked]:bg-zinc-950 data-[state=checked]:border-zinc-950"
                          />
                        </div>

                        <div className="flex-1 min-w-0 space-y-1.5">
                          {/* Top Row: Sender + Unread Dot + Count + Star + Timestamp */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isRowUnread && (
                                <span className="w-2 h-2 rounded-full bg-zinc-950 shrink-0" title="Unread" />
                              )}
                              <span
                                className={cn(
                                  'truncate text-[13px] leading-snug',
                                  isRowUnread || isSelected ? 'font-bold text-zinc-950' : 'font-semibold text-zinc-800'
                                )}
                              >
                                {isDraft || activeFolder === 'drafts' ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <span className="text-red-600 font-semibold">Draft</span>
                                    {email.to?.[0] ? (
                                      <span className="text-zinc-600 font-normal">
                                        to: {email.to[0].name && email.to[0].name !== email.to[0].email
                                          ? email.to[0].name
                                          : email.to[0].email.split('@')[0] || email.to[0].email}
                                        {(email.to?.length || 0) > 1 ? `, +${(email.to?.length || 0) - 1}` : ''}
                                      </span>
                                    ) : (
                                      <span className="text-zinc-400 font-normal">(no recipient)</span>
                                    )}
                                  </span>
                                ) : isSent ? (() => {
                                  const firstTo = email.to?.[0];
                                  if (!firstTo) return 'to: (No recipient)';
                                  const targetName = firstTo.name && firstTo.name !== firstTo.email
                                    ? firstTo.name
                                    : (firstTo.email.split('@')[0] || firstTo.email);
                                  const extra = (email.to?.length || 0) > 1 ? `, +${(email.to?.length || 0) - 1}` : '';
                                  return `to: ${targetName}${extra}`;
                                })() : (email.from.name || email.from.email)}
                              </span>
                              {count > 1 && (
                                <span className="font-mono text-[11px] font-bold text-zinc-600 bg-zinc-200/80 px-1.5 py-0.5 rounded-full shrink-0">
                                  {count}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {!isDraft && !isReadOnlySharedView && (
                                <button
                                  type="button"
                                  onClick={async (event) => {
                                    event.stopPropagation();
                                    const button = event.currentTarget;
                                    if (!isRowStarred) {
                                      if (await toggleEmailStar(email.id, true)) playStar(button);
                                      return;
                                    }
                                    const starred = email.threadId ? activeMailboxEmails.filter((item) => item.threadId === email.threadId && item.isFlagged
                                      && (isolatedFolder ? item.folder === email.folder : item.folder !== 'spam' && item.folder !== 'trash')) : [email];
                                    const changed = starred.length > 1
                                      ? await batchActionEmails(starred.map((item) => item.id), 'unstar')
                                      : await toggleEmailStar(starred[0]?.id || email.id, false);
                                    if (!changed) return;
                                    if (activeFolder !== 'starred') playStar(button);
                                  }}
                                  aria-label={isRowStarred ? 'Remove star' : 'Add star'}
                                  aria-pressed={isRowStarred}
                                  title={isRowStarred ? 'Starred' : 'Not starred'}
                                  className={cn(
                                    'p-1 -m-1 rounded-full transition-all duration-150 active:scale-90',
                                    isRowStarred
                                      ? 'text-amber-500 hover:bg-amber-50'
                                      : 'text-zinc-400 group-hover:text-zinc-500 hover:!text-amber-500 hover:bg-amber-50/70'
                                  )}
                                >
                                  <Star
                                    className={cn(
                                      'w-3.5 h-3.5 transition-transform duration-150',
                                      isRowStarred && 'fill-amber-400 text-amber-500 scale-105'
                                    )}
                                  />
                                </button>
                              )}
                              <span
                                className="font-mono text-[11px] text-zinc-700 font-semibold tabular-nums"
                                title={formatFullDate(email.receivedAt)}
                              >
                                {formatChatListDate(email.receivedAt)}
                              </span>
                            </div>
                          </div>

                          {/* Subject with Gmail-style Reply Indicator & extra line height */}
                          <div
                            className={cn(
                              'text-[13px] leading-5 truncate flex items-center gap-1.5',
                              isRowUnread ? 'font-bold text-zinc-950' : 'font-semibold text-zinc-800'
                            )}
                          >
                            {isReply && (
                              <span
                                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-zinc-900 bg-zinc-100 border border-zinc-200 px-1 rounded shrink-0"
                                title="Reply to earlier message"
                              >
                                <Reply className="w-2.5 h-2.5 text-zinc-900" />
                                <span>Re:</span>
                              </span>
                            )}
                            <span className="truncate">{highlightSearchText(subject)}</span>
                            {email.hasAttachment && <Paperclip className="w-3 h-3 shrink-0 text-zinc-500" aria-label="Has attachments" />}
                          </div>

                          {/* Snippet */}
                          {cleanSnippet && (
                            <p className="text-xs text-zinc-600 font-medium truncate leading-relaxed">
                              {highlightSearchText(cleanSnippet)}
                            </p>
                          )}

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
                            if (isSent) {
                              const fromEmail = email.from?.email?.toLowerCase();
                              if (fromEmail && fromEmail !== primaryLower) {
                                return (
                                  <div className="pt-0.5 flex items-center gap-1 font-mono text-[11px] font-medium text-zinc-500">
                                    <AtSign className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
                                    <span className="truncate">{email.from.email}</span>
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
                                    <span className="truncate">{sentGroup}</span>
                                  </div>
                                );
                              }
                              return null;
                            }
                            const match = resolveEmailAliasOrGroup(email);
                            if (match?.kind === 'group') {
                              return (
                                <div className="pt-0.5 flex items-center gap-1 font-mono text-[11px] font-medium text-zinc-900">
                                  <Users className="w-2.5 h-2.5 text-zinc-900 shrink-0" />
                                  <span className="truncate">{match.address}</span>
                                </div>
                              );
                            }
                            if (match?.kind === 'alias') {
                              return (
                                <div className="pt-0.5 flex items-center gap-1 font-mono text-[11px] font-medium text-zinc-500">
                                  <AtSign className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
                                  <span className="truncate">{match.address}</span>
                                </div>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}


          </div>

          {/* Reading Pane Column */}
          <div
            className={cn(
              'flex-1 flex flex-col min-w-0 h-full overflow-y-auto overscroll-contain bg-white',
              !isReading && 'hidden md:flex'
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
            ) : (
              (!selectedEmail && (routeThreadStatus === 'loading' || (selectedEmailId && (isEmailsLoading || isRefreshing)))) ||
              (selectedEmail?.isSummaryOnly && loadingThreadId === (selectedEmail.threadId || selectedEmail.id))
            ) ? (
              <div role="status" aria-label="Loading message" className="flex flex-1 flex-col space-y-4 p-5 motion-safe:animate-pulse">
                <div className="space-y-2 pb-4 border-b border-zinc-200">
                  <div className="h-6 w-2/3 bg-slate-200 rounded" />
                  <div className="h-4 w-1/3 bg-slate-100 rounded" />
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-slate-200" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-4 w-40 max-w-full rounded bg-zinc-200" />
                    <div className="h-3 w-56 max-w-full rounded bg-zinc-100" />
                  </div>
                </div>
                <div className="space-y-2.5 pt-4">
                  <div className="h-3.5 w-full bg-slate-100 rounded" />
                  <div className="h-3.5 w-11/12 bg-slate-100 rounded" />
                  <div className="h-3.5 w-full bg-slate-100 rounded" />
                  <div className="h-3.5 w-4/5 bg-slate-100 rounded" />
                  <div className="h-3.5 w-full bg-slate-100 rounded" />
                  <div className="h-3.5 w-2/3 bg-slate-100 rounded" />
                </div>
              </div>
            ) : selectedScheduledId && scheduledItems.some((s) => s.id === selectedScheduledId) ? (() => {
              const selectedScheduledItem = scheduledItems.find((s) => s.id === selectedScheduledId)!;
              const schedDate = new Date(selectedScheduledItem.sendAt);
              const schedFormatted = Number.isFinite(schedDate.getTime())
                ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(schedDate)
                : selectedScheduledItem.sendAt;
              return (
                <div className="mx-auto flex w-full max-w-[54rem] flex-1 flex-col space-y-4 p-4 md:p-6 lg:px-8">
                  {/* Mobile Back Bar */}
                  <div className="sticky top-0 z-20 -mx-4 -mt-4 flex min-h-12 shrink-0 items-center justify-between gap-1 border-b border-slate-200 bg-white px-3 md:hidden">
                    <button
                      type="button"
                      onClick={() => setSelectedScheduledId(null)}
                      className="inline-flex min-h-11 items-center gap-1 px-2 -ml-1 rounded-lg text-sm font-medium text-zinc-800 active:bg-zinc-100"
                    >
                      <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                      <span>Sent</span>
                    </button>
                  </div>

                  {/* Scheduled Status Notice Banner */}
                  <div className={cn(
                    'flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3',
                    selectedScheduledItem.status === 'failed'
                      ? 'border-red-200 bg-red-50/70 text-red-900'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-900'
                  )}>
                    <div className="flex items-start gap-2.5 min-w-0">
                      <CalendarClock className={cn('w-4 h-4 mt-0.5 shrink-0', selectedScheduledItem.status === 'failed' ? 'text-red-600' : 'text-zinc-700')} />
                      <div className="min-w-0 text-xs">
                        <p className="font-semibold">
                          {selectedScheduledItem.status === 'failed'
                            ? 'Scheduled send failed'
                            : selectedScheduledItem.status === 'dispatching'
                            ? 'Sending scheduled message…'
                            : `Scheduled to send on ${schedFormatted}`}
                        </p>
                        <p className="mt-0.5 text-zinc-600">
                          {selectedScheduledItem.status === 'failed'
                            ? 'Reschedule or cancel to move back to Drafts.'
                            : 'This message will be delivered automatically at the scheduled time and synced with your Sent folder.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(selectedScheduledItem.status === 'scheduled' || selectedScheduledItem.canRetry) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={scheduledBusy}
                          onClick={async () => {
                            setScheduledBusy(true);
                            try {
                              const sendNowAt = new Date(Date.now() + 2000).toISOString();
                              const res = await fetch('/api/mail/scheduled', {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ id: selectedScheduledItem.id, sendAt: sendNowAt }),
                              });
                              const data = await res.json();
                              if (!res.ok || !data?.ok) {
                                toast({ title: data?.error || 'Could not send now', variant: 'destructive' });
                                return;
                              }
                              toast({ title: 'Sending now', description: 'Message queued for immediate delivery.' });
                              window.dispatchEvent(new Event('revlet-scheduled-changed'));
                              setTimeout(() => void handleManualRefresh(), 2500);
                            } finally {
                              setScheduledBusy(false);
                            }
                          }}
                          className="h-8 text-xs border-zinc-300 bg-white hover:bg-zinc-100"
                        >
                          <Send className="w-3.5 h-3.5 mr-1.5" />
                          Send now
                        </Button>
                      )}
                      {(selectedScheduledItem.status === 'scheduled' || selectedScheduledItem.canRetry) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={scheduledBusy}
                          onClick={() => {
                            const base = Math.max(Date.now() + 60_000, Date.parse(selectedScheduledItem.sendAt) || 0);
                            const dt = new Date(base);
                            setScheduledError('');
                            setScheduledTimeInput(new Date(dt.getTime() - dt.getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
                            setScheduledDialog({ item: selectedScheduledItem, mode: 'time' });
                          }}
                          className="h-8 text-xs border-zinc-300 bg-white hover:bg-zinc-100"
                        >
                          <Clock className="w-3.5 h-3.5 mr-1.5" />
                          Reschedule
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={scheduledBusy || selectedScheduledItem.status === 'dispatching'}
                        onClick={() => {
                          setScheduledError('');
                          setScheduledDialog({ item: selectedScheduledItem, mode: 'cancel' });
                        }}
                        className="h-8 text-xs border-red-200 text-red-700 bg-white hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                        {selectedScheduledItem.hasDraft ? 'Cancel & move to Drafts' : 'Cancel send'}
                      </Button>
                    </div>
                  </div>

                  {/* Scheduled Message Header Details */}
                  <div className="space-y-3 border-b border-zinc-200 pb-4">
                    <h2 className="text-lg font-semibold text-zinc-950">
                      {selectedScheduledItem.subject || '(No Subject)'}
                    </h2>
                    <div className="space-y-1 text-xs text-zinc-600">
                      <div>
                        <span className="font-medium text-zinc-500">From: </span>
                        <span className="font-medium text-zinc-900">{userPrimaryEmail}</span>
                      </div>
                      {selectedScheduledItem.to && selectedScheduledItem.to.length > 0 && (
                        <div>
                          <span className="font-medium text-zinc-500">To: </span>
                          <span className="text-zinc-900">{selectedScheduledItem.to.join(', ')}</span>
                        </div>
                      )}
                      {selectedScheduledItem.cc && selectedScheduledItem.cc.length > 0 && (
                        <div>
                          <span className="font-medium text-zinc-500">Cc: </span>
                          <span className="text-zinc-900">{selectedScheduledItem.cc.join(', ')}</span>
                        </div>
                      )}
                      {selectedScheduledItem.bcc && selectedScheduledItem.bcc.length > 0 && (
                        <div>
                          <span className="font-medium text-zinc-500">Bcc: </span>
                          <span className="text-zinc-900">{selectedScheduledItem.bcc.join(', ')}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })() : !selectedEmail ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-slate-50/50 px-6 text-center">
                <span aria-hidden="true" className="grid size-12 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs">
                  <MailOpen className="mail-envelope" size={20} strokeWidth={1.6} />
                </span>
                <div className="space-y-1">
                  <p className="font-headline text-sm font-semibold text-slate-900">Select a message</p>
                  <p className="text-xs text-slate-500">Choose a conversation from the list to read or reply.</p>
                </div>
              </div>
            ) : (
              <div key={selectedEmail.threadId || selectedEmail.id} className="mx-auto flex w-full max-w-[54rem] flex-1 flex-col space-y-3 p-4 md:space-y-4 md:p-6 lg:px-8">
                {/* Mobile Reading Pane App Bar (only on < md) */}
                <div className="sticky top-0 z-20 -mx-4 -mt-4 flex min-h-12 shrink-0 items-center justify-between gap-1 border-b border-slate-200 bg-white px-3 md:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      if (threadOpenedInAppRef.current) {
                        threadOpenedInAppRef.current = false;
                        router.back();
                      } else {
                        const targetFolder = activeFolder || selectedEmail.folder || 'inbox';
                        router.push(`/mail/${targetFolder}`);
                      }
                    }}
                    className="inline-flex min-h-11 items-center gap-1 px-2 -ml-1 rounded-lg text-sm font-medium text-zinc-800 active:bg-zinc-100"
                  >
                    <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                    <span>{folderTitle}</span>
                  </button>

                  {!isReadOnlySharedView && (
                    <div className="flex items-center gap-0.5 md:hidden">
                      {['spam', 'trash', 'archive', 'snoozed'].includes(selectedEmail.folder) ? (
                        <button type="button" className="grid size-11 place-items-center rounded-lg active:bg-zinc-100"
                          aria-label={selectedEmail.folder === 'spam' ? 'Not spam' : 'Move to Inbox'}
                          onClick={() => selectedEmail.folder === 'snoozed' ? handleThreadUnsnooze() : handleThreadMove('inbox')}>
                          {selectedEmail.folder === 'spam' ? <ShieldCheck size={19} /> : <Inbox size={19} />}
                        </button>
                      ) : selectedEmail.folder !== 'drafts' && (
                        <button type="button" className="grid size-11 place-items-center rounded-lg active:bg-zinc-100"
                          aria-label="Archive" onClick={() => handleThreadMove('archive')}><Archive size={19} /></button>
                      )}
                      <button type="button" className="grid size-11 place-items-center rounded-lg active:bg-zinc-100"
                        aria-label={isThreadStarred ? 'Remove star' : 'Add star'} aria-pressed={isThreadStarred} onClick={handleThreadStarToggle}>
                        <Star size={19} className={isThreadStarred ? 'fill-amber-400 text-amber-700' : undefined} />
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button type="button" aria-label="More message actions" className="grid size-11 place-items-center rounded-lg active:bg-zinc-100">
                            <MoreVertical size={19} />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem className="min-h-11" onSelect={handleThreadReadToggle}>{isThreadUnread ? 'Mark as read' : 'Mark as unread'}</DropdownMenuItem>
                          {!['drafts', 'spam', 'trash'].includes(selectedEmail.folder) && <>
                            <DropdownMenuItem className="min-h-11" disabled={isReadOnlySharedView} onSelect={() => openSnoozeTime('thread')}>
                              {selectedEmail.folder === 'snoozed' ? 'Change snooze time' : 'Snooze'}
                            </DropdownMenuItem>
                            <DropdownMenuItem className="min-h-11" onSelect={() => handleThreadMove('spam')}>Report spam</DropdownMenuItem>
                          </>}
                          {selectedEmail.folder === 'trash' || selectedEmail.folder === 'spam' ? (
                            <DropdownMenuItem className="min-h-11 text-red-700" onSelect={handleThreadDestroy}>Delete forever</DropdownMenuItem>
                          ) : selectedEmail.folder !== 'drafts' ? (
                            <DropdownMenuItem className="min-h-11" onSelect={() => handleThreadMove('trash')}>Move to Trash</DropdownMenuItem>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>

                {/* Conversation Header & Desktop Action Widget */}
                <div className="flex flex-col gap-3 border-b border-zinc-200 pb-4">
                  <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-1">
                      <h1 className="break-words font-headline text-xl font-bold leading-snug tracking-tight text-zinc-950 md:text-[22px]">
                        {selectedEmail.subject || '(No Subject)'}
                      </h1>
                      {activeThreadEmails.length > 1 && (
                        <div className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-semibold text-zinc-700">
                          <MessageSquare className="w-3 h-3 text-zinc-500" />
                          <span>{activeThreadEmails.length} messages</span>
                        </div>
                      )}
                    </div>

                    {/* Desktop Segmented Email Action Widget */}
                    <div className={cn("flex-wrap items-center gap-2 shrink-0", selectedEmail.folder === "drafts" ? "flex" : "hidden md:flex")}>
                      {/* DRAFTS VIEW: Only Resume Draft & Discard Draft */}
                      {selectedEmail.folder === 'drafts' ? (
                        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white divide-x divide-slate-200 shadow-2xs overflow-hidden">
                          <button
                            type="button"
                            onClick={() => resumeDraft(selectedEmail)}
                            className="h-8 px-3 text-xs font-semibold text-slate-900 hover:bg-slate-50 flex items-center gap-1.5 transition-colors"
                            title="Resume draft"
                          >
                            <FileEdit className="w-3.5 h-3.5 text-slate-700" />
                            <span>Resume Draft</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              discardDraft(selectedEmail.id);
                              setSelectedEmailId(null);
                              toast({ title: 'Draft discarded' });
                            }}
                            className="h-8 px-3 text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center gap-1.5 transition-colors"
                            title="Discard draft"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-red-500" />
                            <span>Discard</span>
                          </button>
                        </div>
                      ) : selectedEmail.folder === 'trash' ? (
                        /* TRASH VIEW: Recover to inbox & Delete forever */
                        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white divide-x divide-slate-200 shadow-2xs overflow-hidden">
                          <button
                            type="button"
                            onClick={() => handleThreadMove('inbox')}
                            className="h-8 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 flex items-center gap-1.5 transition-colors"
                            title="Restore to inbox"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Recover</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleThreadDestroy}
                            className="h-8 px-3 text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center gap-1.5 transition-colors"
                            title="Delete forever"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-red-500" />
                            <span>Delete forever</span>
                          </button>
                        </div>
                      ) : (
                        /* NORMAL FOLDERS (Inbox, Sent, Starred, Archive, Spam) */
                        <>
                          {/* Primary Reply / Forward Group */}
                          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white divide-x divide-slate-200 shadow-2xs overflow-hidden">
                            <button
                              type="button"
                              onClick={() => openSmartReply(selectedEmail)}
                              className="h-8 px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-1.5 transition-colors"
                              title={defaultReplyPref === 'reply_all' ? 'Reply all' : 'Reply'}
                            >
                              {defaultReplyPref === 'reply_all' ? (
                                <ReplyAll className="w-3.5 h-3.5 text-slate-600" />
                              ) : (
                                <Reply className="w-3.5 h-3.5 text-slate-600" />
                              )}
                              <span>{defaultReplyPref === 'reply_all' ? 'Reply all' : 'Reply'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openSmartForward(latestThreadMessage || selectedEmail)}
                              className="h-8 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-1.5 transition-colors"
                              title="Forward"
                            >
                              <Forward className="w-3.5 h-3.5 text-slate-500" />
                              <span>Forward</span>
                            </button>
                          </div>

                          {/* Unsnooze pill (when viewing a snoozed thread) */}
                          {(selectedEmail.folder === 'snoozed' || activeFolder === 'snoozed') && (
                            <button
                              type="button"
                              disabled={isReadOnlySharedView} onClick={handleThreadUnsnooze}
                              className="h-8 px-2.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 flex items-center gap-1.5 text-xs font-semibold transition-colors shadow-2xs"
                              title="Unsnooze and move back to Inbox"
                            >
                              <Inbox className="w-3.5 h-3.5 text-amber-700" />
                              <span>Move to Inbox</span>
                            </button>
                          )}

                          {/* Secondary Thread Actions Segmented Group */}
                          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white divide-x divide-slate-200 shadow-2xs overflow-hidden">
                            {/* Archive / Unarchive (hidden in Spam) */}
                            {selectedEmail.folder !== 'spam' &&
                              (selectedEmail.folder === 'archive' ? (
                                <button
                                  type="button"
                                  onClick={() => handleThreadMove('inbox')}
                                  className="h-8 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-1.5 transition-colors"
                                  title="Move to inbox"
                                >
                                  <Inbox className="w-3.5 h-3.5" />
                                  <span>Unarchive</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleThreadMove('archive')}
                                  className="h-8 w-8 text-slate-600 hover:bg-slate-50 hover:text-slate-950 flex items-center justify-center transition-colors"
                                  title="Archive"
                                  aria-label="Archive"
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                </button>
                              ))}

                            {/* Star / Unstar */}
                            <button
                              type="button"
                              onClick={handleThreadStarToggle}
                              className="h-8 w-8 text-slate-600 hover:bg-slate-50 hover:text-slate-950 flex items-center justify-center transition-colors"
                              title={isThreadStarred ? 'Unstar conversation' : 'Star conversation'}
                              aria-label={isThreadStarred ? 'Unstar conversation' : 'Star conversation'}
                            >
                              <Star
                                className={cn(
                                  'w-3.5 h-3.5',
                                  isThreadStarred && 'fill-amber-400 text-amber-500'
                                )}
                              />
                            </button>

                            {/* Mark as Unread / Read */}
                            <button
                              type="button"
                              onClick={handleThreadReadToggle}
                              className="h-8 w-8 text-slate-600 hover:bg-slate-50 hover:text-slate-950 flex items-center justify-center transition-colors"
                              title={isThreadUnread ? 'Mark conversation as read' : 'Mark conversation as unread'}
                              aria-label={isThreadUnread ? 'Mark conversation as read' : 'Mark conversation as unread'}
                            >
                              {isThreadUnread ? (
                                <MailOpen className="w-3.5 h-3.5" />
                              ) : (
                                <Mail className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {/* Snooze Thread */}
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  className="h-8 w-8 text-slate-600 hover:bg-slate-50 hover:text-slate-950 flex items-center justify-center transition-colors"
                                  title={
                                    selectedEmail.folder === 'snoozed' || activeFolder === 'snoozed'
                                      ? 'Reschedule snooze'
                                      : 'Snooze thread'
                                  }
                                  disabled={isReadOnlySharedView}
                                  aria-label="Snooze thread"
                                >
                                  <Clock className="w-3.5 h-3.5" />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-56">
                                {renderSnoozeChoices('thread')}
                              </DropdownMenuContent>
                            </DropdownMenu>

                            {/* Not Spam / Report Spam */}
                            {selectedEmail.folder === 'spam' ? (
                              <button
                                type="button"
                                onClick={() => handleThreadMove('inbox')}
                                className="h-8 px-2.5 bg-emerald-50 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 flex items-center gap-1.5 transition-colors"
                                title="Mark as not spam"
                              >
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Not spam</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleThreadMove('spam')}
                                className="h-8 w-8 text-slate-600 hover:bg-amber-50 hover:text-amber-700 flex items-center justify-center transition-colors"
                                title="Report spam"
                                aria-label="Report spam"
                              >
                                <AlertOctagon className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Trash */}
                            <button
                              type="button"
                              onClick={() => handleThreadMove('trash')}
                              className="h-8 w-8 text-slate-600 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors"
                              title="Delete conversation"
                              aria-label="Delete conversation"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}

                      {/* More Options Dropdown */}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-950 flex items-center justify-center transition-colors shadow-2xs"
                            title="More options"
                            aria-label="More options"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>
                        </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52 bg-white border border-slate-200 shadow-md p-1 rounded-lg">
                        {selectedEmail.folder === 'drafts' ? (
                          <>
                            <DropdownMenuItem
                              onClick={() => resumeDraft(selectedEmail)}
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
                                confirmPermanentDelete([selectedEmail.id]);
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
                              onClick={() => handleThreadMove('inbox')}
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

                            <DropdownMenuItem onSelect={() => void openSmartForward(selectedEmail, true)}>
                              <Paperclip className="mr-2 size-3.5" />
                              Forward as attachment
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
                                  handleThreadMove('inbox')
                                }
                                className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700 font-medium"
                              >
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 transition-colors" />
                                <span>Mark as not spam</span>
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                onClick={() => handleThreadMove('spam')}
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
                                onClick={() => handleThreadMove('inbox')}
                                className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                              >
                                <Inbox className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                                <span>Move to inbox (Unarchive)</span>
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                onClick={() => handleThreadMove('archive')}
                                className="text-xs cursor-pointer gap-2 py-1.5 text-slate-700"
                              >
                                <Archive className="w-3.5 h-3.5 text-slate-500 transition-colors" />
                                <span>Archive</span>
                              </DropdownMenuItem>
                            )}

                            <DropdownMenuItem
                              onClick={() =>
                                handleThreadMove('trash')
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
                          handleThreadMove('inbox')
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
                        'px-2 py-0.5 rounded-full text-[11px] font-semibold',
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
                          handleThreadMove('inbox')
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
                      disabled={isReadOnlySharedView} onClick={handleThreadUnsnooze}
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
                          setExpandedThreadIds(new Set());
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
                                onClick={(event) => void toggleMessageStarWithFeedback(threadMsg, event.currentTarget)}
                                title={threadMsg.isFlagged ? "Unstar message" : "Star message"}
                                className="p-1 rounded hover:bg-slate-200/70 text-slate-400 hover:text-amber-500 transition-colors"
                              >
                                <Star
                                  className={cn( "w-3.5 h-3.5",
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
                          className={cn( "rounded-xl border bg-white p-4 space-y-3 transition-shadow",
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
                            className={cn( "flex items-start justify-between gap-3 text-xs",
                              arr.length > 1 && "cursor-pointer"
                            )}
                          >
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              <div className="w-8 h-8 rounded-full bg-zinc-100 text-zinc-900 border border-zinc-200 flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5">
                                {senderInitial}
                              </div>
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-zinc-950 text-sm">
                                    {senderDisplay}
                                  </span>
                                  {threadMsg.from.email !== senderDisplay && (
                                    <span className="min-w-0 break-all text-xs font-medium text-zinc-600">{threadMsg.from.email}</span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 text-xs text-zinc-600 flex-wrap">
                                  <span className="min-w-0 break-words">
                                    <span className="mr-1 font-semibold text-zinc-800">To</span>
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
                                        className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-zinc-700 bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded"
                                        title={`Delivered via alias ${match.address}`}
                                      >
                                        <AtSign className="w-3 h-3 text-zinc-500 shrink-0" />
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
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-700 hover:text-zinc-950 px-1.5 py-0.5 rounded bg-zinc-100 hover:bg-zinc-200 transition-colors"
                                    >
                                      <span>Details</span>
                                      <ChevronDown
                                        className={cn( "w-3 h-3 transition-transform",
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
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-medium"
                                >
                                  <CheckCheck className="w-3 h-3 text-zinc-900" />
                                  <span>Read receipt requested</span>
                                </span>
                              )}
                              <span title={formatFullDate(threadMsg.receivedAt)} className="shrink-0 text-xs tabular-nums text-zinc-600">
                                <span className="md:hidden">{formatChatListDate(threadMsg.receivedAt)}</span>
                                <span className="hidden md:inline">{formatFullDate(threadMsg.receivedAt)}</span>
                              </span>
                              {arr.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    onClick={(event) => void toggleMessageStarWithFeedback(threadMsg, event.currentTarget)}
                                    title={threadMsg.isFlagged ? "Unstar message" : "Star message"}
                                    className="h-7 w-7 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-amber-500 flex items-center justify-center transition-colors"
                                  >
                                    <Star
                                      className={cn( "w-3.5 h-3.5",
                                        threadMsg.isFlagged && "fill-amber-400 text-amber-500"
                                      )}
                                    />
                                  </button>
                                  {threadMsg.folder === "drafts" ? (
                                    <button
                                      type="button"
                                      onClick={() => resumeDraft(threadMsg)}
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
                                        if (threadMsg.folder === 'trash' || threadMsg.folder === 'spam') {
                                          confirmPermanentDelete([threadMsg.id]);
                                          return;
                                        }
                                        void moveMessageWithFeedback(threadMsg, 'trash');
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
                                  <span>Sender check failed. Be careful with links and attachments.</span>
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

                          {threadMsg.headers?.revletSubmissionId && threadMsg.folder === 'sent' && (
                            <DeliveryStatus submissionId={threadMsg.headers.revletSubmissionId} />
                          )}

                          {threadMsg.bodyTruncated && (
                            <div className="text-xs text-zinc-700">
                              This message is incomplete.
                              <button type="button" onClick={() => void downloadMessageAsEml(threadMsg)} className="ml-2 underline">
                                Download original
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
                                key={threadMsg.id}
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
                                    ? `/api/mail/attachments?messageId=${encodeURIComponent(threadMsg.id)}&blobId=${encodeURIComponent(att.blobId)}&name=${encodeURIComponent(att.name)}`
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
                                        <p className="text-[11px] font-mono text-zinc-400 tabular-nums">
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
                                          <span className="text-[11px] text-zinc-400">Unavailable</span>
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
                          onClick={() => {
                            const draft = quickReplyText;
                            setQuickReplyText("");
                            openSmartReply(latestThreadMessage, undefined, draft);
                          }}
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

                              const replyToTargets =
                                Array.isArray(latestThreadMessage.replyTo) && latestThreadMessage.replyTo.length > 0
                                  ? latestThreadMessage.replyTo.map((r) => r.email.trim()).filter(Boolean)
                                  : [latestThreadMessage.from.email];
                              const targetToSet = new Set(replyToTargets.map((e) => e.toLowerCase()));
                              const ownedSet = new Set(sortedJmapIdentities.map((id) => id.email.trim().toLowerCase()));
                              ownedSet.add(matchedReplyIdentity.email.toLowerCase());
                              const quickCc: string[] = [];
                              if (userSettings.defaultReplyMode === "reply_all") {
                                const seenCc = new Set<string>();
                                const pushCc = (addr: string) => {
                                  const low = addr.trim().toLowerCase();
                                  if (low && !ownedSet.has(low) && !targetToSet.has(low) && !seenCc.has(low)) {
                                    seenCc.add(low);
                                    quickCc.push(addr.trim());
                                  }
                                };
                                if (latestThreadMessage.replyTo?.length) pushCc(latestThreadMessage.from.email);
                                (latestThreadMessage.to || []).forEach((a) => pushCc(a.email));
                                (latestThreadMessage.cc || []).forEach((a) => pushCc(a.email));
                              }

                              const stashedBody = quickReplyText.trim();
                              const stashedThreadKey = quickReplyThreadKey;
                              const replyPayload = {
                                fromIdentityId: matchedReplyIdentity.id,
                                to: replyToTargets,
                                cc: quickCc,
                                subject: latestThreadMessage.subject.toLowerCase().startsWith("re:")
                                  ? latestThreadMessage.subject
                                  : `Re: ${latestThreadMessage.subject}`,
                                bodyText: stashedBody,
                                quotedText: quotedBlock,
                                inReplyTo: parentMsgId ? [parentMsgId] : [],
                                references: nextRefs,
                                threadId: latestThreadMessage.threadId || null,
                              };

                              const dispatchQuickReply = async () => {
                                setIsSendingQuickReply(true);
                                try {
                                  const res = await sendOutboundEmail(replyPayload);
                                  if (res.ok) {
                                    toast({ title: res.deliveryState === 'queued' ? 'Reply sent for delivery' : 'Reply sent', mailMotion: 'send' });
                                  } else {
                                    if (stashedThreadKey) {
                                      setQuickReplyDrafts((prev) => ({ ...prev, [stashedThreadKey]: prev[stashedThreadKey] || stashedBody }));
                                    }
                                    toast({
                                      title: "Could not send reply",
                                      description: res.smtpMessage?.includes('awaiting confirmation') ? 'Check Sent before trying again.' : undefined,
                                      variant: "destructive",
                                    });
                                  }
                                } finally {
                                  setIsSendingQuickReply(false);
                                }
                              };

                              setQuickReplyText("");
                              const undoSeconds = userSettings?.undoSendSeconds ?? 5;
                              if (undoSeconds === 0) {
                                await dispatchQuickReply();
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
                                pendingQuickSend.dismiss();
                                void dispatchQuickReply();
                              }, undoSeconds * 1000);

                              const pendingQuickSend = toast({
                                title: 'Send pending',
                                description: `Sending reply in ${undoSeconds} s`,
                                duration: undoSeconds * 1000 + 1000,
                                action: (
                                  <button
                                    type="button"
                                    className="px-2.5 py-1 text-xs font-semibold text-zinc-200 hover:text-white"
                                    onClick={() => {
                                      if (!undoAvailable) return;
                                      undoAvailable = false;
                                      clearTimeout(timer);
                                      if (typeof window !== 'undefined') {
                                        window.removeEventListener('beforeunload', handleBeforeUnload);
                                      }
                                      pendingQuickSend.dismiss();
                                      if (stashedThreadKey) {
                                        setQuickReplyDrafts((prev) => ({ ...prev, [stashedThreadKey]: stashedBody }));
                                      }
                                      toast({ title: 'Reply cancelled — text restored' });
                                    }}
                                  >
                                    Undo
                                  </button>
                                ),
                              });
                            } catch {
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
                <div className="sticky bottom-0 z-20 -mx-4 -mb-4 !mt-auto flex items-center gap-2 border-t border-zinc-200 bg-white px-4 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:hidden">
                  <button
                    type="button"
                    onClick={() => openSmartReply(selectedEmail)}
                    data-mail-icon-motion
                    className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-zinc-950 text-sm font-semibold text-white transition-colors hover:bg-zinc-800"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    <span>Reply</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openSmartForward(latestThreadMessage || selectedEmail)}
                    className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white text-sm font-medium text-zinc-800 transition-colors hover:bg-zinc-100"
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

      {!isReading && !isScheduledFolder && !isSearchFocused && (
        <button type="button" data-mail-icon-motion aria-label="Compose" onClick={() => openComposeNew(selectedAliasFilter || undefined)}
          className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-30 flex min-h-[52px] items-center gap-2 rounded-full bg-zinc-950 px-4 text-sm font-semibold text-white shadow-md hover:bg-zinc-800 md:hidden">
          <Plus size={19} aria-hidden="true" />
          Compose
        </button>
      )}

      <Dialog open={Boolean(scheduledDialog)} onOpenChange={(open) => { if (!open && !scheduledBusy) setScheduledDialog(null); }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-xl">
          <DialogHeader>
            <DialogTitle>
              {scheduledDialog?.mode === 'cancel' ? 'Cancel scheduled send?' : 'Reschedule send'}
            </DialogTitle>
            <DialogDescription>
              {scheduledDialog?.mode === 'cancel'
                ? scheduledDialog.item.hasDraft
                  ? 'This message will not be sent and will return to Drafts.'
                  : 'This scheduled message will be cancelled and removed.'
                : 'Choose a new date and time to send this message.'}
            </DialogDescription>
          </DialogHeader>
          {scheduledDialog?.mode === 'time' && (
            <div className="space-y-2 py-2">
              <Label htmlFor="scheduled-reschedule-input" className="text-xs font-medium text-zinc-700">
                Send date &amp; time
              </Label>
              <Input
                id="scheduled-reschedule-input"
                type="datetime-local"
                value={scheduledTimeInput}
                onChange={(e) => {
                  setScheduledTimeInput(e.target.value);
                  setScheduledError('');
                }}
              />
            </div>
          )}
          {scheduledError && (
            <p className="text-xs text-red-600">{scheduledError}</p>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" size="sm" disabled={scheduledBusy} onClick={() => setScheduledDialog(null)}>
              Keep as is
            </Button>
            <Button
              type="button"
              size="sm"
              variant={scheduledDialog?.mode === 'cancel' ? 'destructive' : 'default'}
              disabled={scheduledBusy}
              onClick={async () => {
                if (!scheduledDialog || scheduledBusy) return;
                const { item, mode } = scheduledDialog;
                if (mode === 'time') {
                  const nextDate = new Date(scheduledTimeInput);
                  if (!Number.isFinite(nextDate.getTime()) || nextDate.getTime() <= Date.now()) {
                    setScheduledError('Choose a valid time in the future.');
                    return;
                  }
                  setScheduledBusy(true);
                  try {
                    const res = await fetch('/api/mail/scheduled', {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ id: item.id, sendAt: nextDate.toISOString() }),
                    });
                    const data = await res.json();
                    if (!res.ok || !data?.ok) {
                      setScheduledError(data?.error || 'Could not update schedule.');
                      return;
                    }
                    setScheduledDialog(null);
                    toast({ title: 'Send time updated' });
                    window.dispatchEvent(new Event('revlet-scheduled-changed'));
                    void loadScheduledItems();
                  } finally {
                    setScheduledBusy(false);
                  }
                } else {
                  setScheduledBusy(true);
                  try {
                    const res = await fetch(`/api/mail/scheduled?id=${encodeURIComponent(item.id)}`, { method: 'DELETE' });
                    const data = await res.json();
                    if (!res.ok || !data?.ok) {
                      setScheduledError(data?.error || 'Could not cancel scheduled send.');
                      return;
                    }
                    setScheduledDialog(null);
                    setSelectedScheduledId(null);
                    toast({ title: item.hasDraft ? 'Moved back to Drafts' : 'Scheduled send cancelled' });
                    window.dispatchEvent(new Event('revlet-scheduled-changed'));
                    void Promise.all([loadScheduledItems(), refreshMailbox()]);
                  } finally {
                    setScheduledBusy(false);
                  }
                }
              }}
            >
              {scheduledBusy ? 'Saving…' : scheduledDialog?.mode === 'cancel' ? 'Cancel send' : 'Save time'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(snoozeDialog)} onOpenChange={(open) => { if (!open && !snoozeSaving) setSnoozeDialog(null); }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl">
          <DialogHeader>
            <DialogTitle>Snooze until</DialogTitle>
            <DialogDescription>Messages return to Inbox at the time you choose.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={async (event) => {
            event.preventDefault();
            if (snoozeSaving || !snoozeDialog) return;
            setSnoozeSaving(true);
            const choose = snoozeDialog === 'thread' ? handleThreadSnooze : handleSnoozeSelected;
            const saved = await choose(new Date(customSnoozeInput));
            setSnoozeSaving(false);
            if (saved) setSnoozeDialog(null);
          }}>
            <label className="block text-sm font-medium">
              Date and time
              <input type="datetime-local" required value={customSnoozeInput} onChange={(event) => setCustomSnoozeInput(event.target.value)}
                className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-zinc-300 px-2 text-base" />
            </label>
            <DialogFooter className="gap-2">
              <button type="button" disabled={snoozeSaving} onClick={() => setSnoozeDialog(null)} className="min-h-11 rounded-lg border border-zinc-200 px-4 text-sm font-medium hover:bg-zinc-100">Cancel</button>
              <button type="submit" disabled={snoozeSaving} className="min-h-11 rounded-lg bg-zinc-950 px-4 text-sm font-medium text-white disabled:opacity-50">{snoozeSaving ? 'Saving…' : 'Snooze'}</button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={pendingDeleteIds.length > 0} onOpenChange={(open) => { if (!open && !isDeleting) setPendingDeleteIds([]); }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-xl">
          <DialogHeader>
            <DialogTitle>{pendingDeleteIds.length === 1 ? 'Delete this message?' : `Delete ${pendingDeleteIds.length} messages?`}</DialogTitle>
            <DialogDescription>Deleted messages can’t be recovered.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <button type="button" disabled={isDeleting} onClick={() => setPendingDeleteIds([])} className="min-h-11 rounded-lg border border-zinc-200 px-4 text-sm font-medium hover:bg-zinc-100">Cancel</button>
            <button type="button" disabled={isDeleting} onClick={() => void handleConfirmedDelete()} className="min-h-11 rounded-lg bg-red-700 px-4 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50">{isDeleting ? 'Deleting…' : 'Delete forever'}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Floating Compose Modal */}
      <FloatingComposeModal />

      {/* Google Mail-Style Comprehensive Settings Modal */}
      <GmailSettingsModal
        isOpen={isSettingsModalOpen}
        initialTab={settingsInitialTab}
        onClose={() => {
          setIsSettingsModalOpen(false);
          setSettingsInitialTab(undefined);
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
                  {currentUser?.email?.split('@')[1] || orgDomains?.[0]?.domain_name || 'revlet.me'}
                </span>
              </div>

              <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500 font-medium">Organizational Unit</span>
                <span className="font-mono font-medium text-slate-900">
                  {activeMailbox?.department_group || '/'}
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
                    className={cn( "w-4 h-4 text-slate-400 transition-transform duration-200",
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
                      <div className="pt-1 space-y-0.5 text-[11px]">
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
          if (folder !== 'scheduled') setActiveFolder(folder);
          setSelectedAliasFilter(null);
          setSearchQuery('');
          router.push(`/mail/${folder}`);
        }}
        onOpenCompose={() => openComposeNew()}
        onOpenRules={() => setIsRulesModalOpen(true)}
        onOpenShortcuts={() => setIsShortcutsHelpOpen(true)}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        onRefresh={handleManualRefresh}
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
        email={activeMailboxEmails.find(message => message.id === securityEmail?.id) ?? securityEmail}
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
            {previewAttachment && (/svg/i.test(previewAttachment.type) || /\.svg$/i.test(previewAttachment.name)) ? (
              <p className="p-4 text-sm">Download this SVG to view it.</p>
            ) : previewAttachment &&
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
