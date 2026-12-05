"use client";

import { buildOutboundMessageBody } from '@/lib/outbound-message-body';
import { escapeHtmlText, sanitizeEmailHtml } from '@/lib/html-sanitizer';
import React, { createContext, useContext, useState, useMemo, useCallback, useEffect } from 'react';
import { DEFAULT_MAIL_PAGE_SIZE, readMailPageCursor, normalizeMailPageSize } from '@/lib/mail-pagination';
import { sanitizeUserError } from '@/lib/sanitize-error';
import { toast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import {
  broadcastAuthClear,
  clearAllPrivateClientStorage,
  clearCachedEmails,
  purgeLegacyLocalStorageSnapshot,
  readCachedEmails,
  subscribeAuthClear,
  writeCachedEmails,
} from '@/lib/mail-cache-db';
import {
  Domain,
  EmailAlias,
  GroupAlias,
  JmapAttachment,
  JmapEmail,
  JmapFolderRole,
  JmapIdentity,
  Mailbox,
  MailboxRole,
  Organization,
  OutboundDeliveryLog,
  PurgeExecutionReport,
  RetentionPolicy,
  StalwartSyncLog,
  UserMailSettings,
} from '@/types/schema';
import {
  INITIAL_DELIVERY_LOGS,
  INITIAL_DOMAINS,
  INITIAL_EMAIL_ALIASES,
  INITIAL_GROUP_ALIASES,
  INITIAL_JMAP_EMAILS,
  INITIAL_MAILBOXES,
  INITIAL_ORGANIZATIONS,
  INITIAL_PURGE_REPORTS,
  INITIAL_STALWART_SYNC_LOGS,
} from '@/lib/seed-data';
import { StalwartAdminService } from '@/services/mail-directory-service';
import { AwsSesDnsService } from '@/services/mail-dns-service';
import { OutboundQuotaProxyService } from '@/services/outbound-quota';
import { EphemeralPurgeEngine } from '@/services/ephemeral-purge';
import { MailUserSession, SharedMailboxAccess } from '@/lib/session';

interface ComposePrefill {
  composeId?: string;
  retrySubmissionId?: string;
  isOpen: boolean;
  draftId?: string | null;
  fromIdentityId?: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  quotedText?: string;
  replyToMessageId?: string;
  replyThreadId?: string | null;
  replyInReplyTo?: string[];
  replyReferences?: string[];
  attachments?: JmapAttachment[];
  autoMatchedAlias?: string | null;
}

interface RevletMailContextValue {
  // Authenticated Mail User Session
  currentUser: MailUserSession | null;
  isAuthLoading: boolean;
  logout: () => Promise<void>;

  // Organizations & Active Selection
  organizations: Organization[];
  activeOrg: Organization;
  setActiveOrgId: (orgId: string) => void;
  updateOrgPolicy: (
    orgId: string,
    updates: Partial<
      Pick<
        Organization,
        | 'retention_policy'
        | 'monthly_outbound_limit'
        | 'daily_outbound_limit'
        | 'status'
        | 'ses_bounce_rate'
      >
    >
  ) => void;

  // Domains & DNS
  domains: Domain[];
  orgDomains: Domain[];
  addDomain: (domainName: string) => Domain;
  verifyDomainDns: (domainId: string) => void;
  setDomainCatchAll: (domainId: string, catchAllMailboxId: string | null) => void;

  // Mailboxes & Active Webmail Account
  mailboxes: Mailbox[];
  orgMailboxes: Mailbox[];
  activeMailbox: Mailbox;
  setActiveMailboxId: (mailboxId: string) => void;
  createMailbox: (input: {
    primary_email: string;
    display_name: string;
    role: MailboxRole;
    department_group: string;
    domain_id: string;
    quota_bytes?: number;
    aliases?: string[];
  }) => Mailbox;
  toggleMailboxActive: (mailboxId: string) => void;
  bulkImportCsvMailboxes: (
    rows: {
      name: string;
      primary_email: string;
      role: MailboxRole;
      department: string;
      aliases: string[];
      temp_password?: string;
    }[]
  ) => { importedMailboxes: number; importedAliases: number };

  // 1-to-1 Email Aliases & JMAP Identities
  emailAliases: EmailAlias[];
  orgEmailAliases: EmailAlias[];
  activeMailboxAliases: EmailAlias[];
  sortedJmapIdentities: JmapIdentity[];
  addEmailAlias: (input: {
    mailbox_id: string;
    alias_email: string;
    display_name: string;
    can_send_as?: boolean;
  }) => EmailAlias;
  toggleAliasSendAs: (aliasId: string) => void;
  deleteEmailAlias: (aliasId: string) => void;
  updateIdentityProfile: (input: {
    identityId: string;
    email?: string;
    isPrimary: boolean;
    aliasId?: string;
    displayName: string;
    signatureHtml: string;
  }) => Promise<void> | void;

  // 1-to-Many Group Aliases (Distribution Lists)
  groupAliases: GroupAlias[];
  orgGroupAliases: GroupAlias[];
  activeMailboxGroups: GroupAlias[];
  sharedMailboxes: Array<{
    id: string;
    displayName: string;
    email: string;
    accessLevel: 'FULL_ACCESS' | 'SEND_AS' | 'READ_ONLY';
  }>;
  createGroupAlias: (input: {
    domain_id: string;
    group_email: string;
    name: string;
    description?: string;
    member_emails: string[];
  }) => GroupAlias;
  updateGroupMembers: (groupId: string, memberEmails: string[]) => void;
  deleteGroupAlias: (groupId: string) => void;

  // JMAP Emails & Webmail Operations
  emails: JmapEmail[];
  activeMailboxEmails: JmapEmail[];
  isEmailsLoading: boolean;
  emailTotal: number;
  hasMoreEmails: boolean;
  isLoadingMore: boolean;
  serverFolderCounts: Record<JmapFolderRole, { total: number; unread: number }>;
  mailSyncError: string | null;
  loadingThreadId: string | null;
  loadFolderEmails: (
    folder: JmapFolderRole | 'starred' | 'all',
    options?: { force?: boolean }
  ) => Promise<JmapEmail[]>;
  loadFullThread: (
    threadId: string,
    emailId?: string,
    options?: { byMessageId?: boolean; signal?: AbortSignal; prefetch?: boolean }
  ) => Promise<JmapEmail[]>;
  loadMoreEmails: () => Promise<boolean>;
  serverSearchEmails: (query: string, append?: boolean) => Promise<boolean>;
  searchPage: { query: string; hasMore: boolean; ids: string[] } | null;
  userSettings: UserMailSettings;
  updateUserSettings: (updates: Partial<UserMailSettings>, persistServer?: boolean) => Promise<boolean>;
  refreshMailbox: () => Promise<void>;
  isUnifiedInbox: boolean;
  setIsUnifiedInbox: (val: boolean) => void;
  toggleEmailStar: (emailId: string, forceStarred?: boolean) => Promise<boolean>;
  toggleEmailRead: (emailId: string, forceRead?: boolean) => void;
  moveEmailToFolder: (emailId: string, folder: JmapFolderRole) => Promise<boolean>;
  snoozeEmail: (emailId: string, until: Date | string) => Promise<boolean>;
  batchSnoozeEmails: (emailIds: string[], until: Date | string) => Promise<boolean>;
  unsnoozeEmails: (emailIds: string[]) => Promise<boolean>;
  batchActionEmails: (
    emailIds: string[],
    action: 'archive' | 'delete' | 'read' | 'unread' | 'star' | 'unstar' | 'spam' | 'inbox' | 'destroy'
  ) => Promise<boolean>;
  undoLastAction: () => Promise<void>;
  dismissUndo: () => void;
  permanentlyDeleteEmails: (emailIds: string[]) => Promise<boolean>;
  sendOutboundEmail: (input: {
    fromIdentityId: string;
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    bodyText: string;
    bodyHtml?: string;
    quotedText?: string;
    inReplyTo?: string[];
    references?: string[];
    threadId?: string | null;
    attachments?: JmapAttachment[];
    draftId?: string | null;
    requestReadReceipt?: boolean;
    submissionId?: string;
  }) => Promise<{
    ok: boolean;
    smtpMessage: string;
    deliveryState?: 'delivered' | 'queued' | 'partial' | 'failed';
    failedRecipients?: Array<{ email: string; smtpReply?: string }>;
  }>;
  simulateInboundEmail: (input: {
    fromName: string;
    fromEmail: string;
    toRecipient: string;
    subject: string;
    bodyText: string;
  }) => { ok: boolean; routedDescription: string };

  // Compose Modal State (including Smart Reply-From Matching & Drafts)
  composeState: ComposePrefill;
  openComposeNew: (defaultFromIdentityId?: string, prefillTo?: string) => void;
  openSmartReply: (email: JmapEmail, mode?: 'reply' | 'reply_all') => void;
  openSmartForward: (email: JmapEmail, asAttachment?: boolean) => Promise<void>;
  openComposeDraft: (draftEmail: JmapEmail) => void;
  saveDraft: (draft: {
    draftId?: string | null;
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    bodyText: string;
    bodyHtml?: string;
    attachments?: JmapAttachment[];
    fromIdentityId?: string;
  }) => Promise<{ ok: boolean; draftId?: string }>;
  discardDraft: (draftId: string) => Promise<{ ok: boolean }>;
  closeCompose: () => void;
  updateComposeState: (updates: Partial<ComposePrefill>) => void;

  // 21-Day Ephemeral Purge & AWS SES Health Logs
  stalwartSyncLogs: StalwartSyncLog[];
  deliveryLogs: OutboundDeliveryLog[];
  purgeReports: PurgeExecutionReport[];
  triggerEphemeralPurgeNow: (preserveStarred?: boolean) => PurgeExecutionReport;
  simulateSesBounceWebhook: (bounceRatePercent: number) => {
    autoPaused: boolean;
    reason?: string;
  };
  resetDemoState: () => void;
}

const RevletMailContext = createContext<RevletMailContextValue | null>(null);

const DEFAULT_USER_SETTINGS: UserMailSettings = {
    pageSize: DEFAULT_MAIL_PAGE_SIZE,
    undoSendSeconds: 5,
    defaultReplyMode: 'reply',
    keyboardShortcuts: true,
    conversationView: true,
    newestOnTop: false,
    readingPaneLayout: 'right',
    theme: 'light',
    desktopNotifications: false,
    trustedSenders: [],
    blockedSenders: [],
  };

export function RevletMailProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<MailUserSession | null>(null);
  const currentUserRef = React.useRef<MailUserSession | null>(currentUser);
  currentUserRef.current = currentUser;
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  const [organizations, setOrganizations] = useState<Organization[]>(INITIAL_ORGANIZATIONS);
  const [activeOrgId, setActiveOrgIdState] = useState<string>(INITIAL_ORGANIZATIONS[0].id);
  const [domains, setDomains] = useState<Domain[]>(INITIAL_DOMAINS);
  const [mailboxes, setMailboxes] = useState<Mailbox[]>(INITIAL_MAILBOXES);
  const [activeMailboxId, setActiveMailboxIdState] = useState<string>(INITIAL_MAILBOXES[0].id);
  const [emailAliases, setEmailAliases] = useState<EmailAlias[]>(INITIAL_EMAIL_ALIASES);
  const [groupAliases, setGroupAliases] = useState<GroupAlias[]>(INITIAL_GROUP_ALIASES);
  const [emails, setEmails] = useState<JmapEmail[]>([]);
  const authGenerationRef = React.useRef(0);
  const verifiedAccountKeyRef = React.useRef<string>('');
  const jmapStateRef = React.useRef<string | null>(null);
  const activeFolderRef = React.useRef<JmapFolderRole | 'starred' | 'all'>('inbox');
  const loadedFoldersRef = React.useRef<Set<string>>(new Set());
  const folderPageCursorRef = React.useRef(new Map<string, {
    nextPosition: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
    collapseThreads: boolean;
  }>());
  const loadingMoreRef = React.useRef(false);
  const searchCursorRef = React.useRef<{ query: string; nextPosition: number; hasMore: boolean } | null>(null);
  const [searchPage, setSearchPage] = useState<{ query: string; hasMore: boolean; ids: string[] } | null>(null);
  const [serverFolderCounts, setServerFolderCounts] = useState<
    Record<JmapFolderRole, { total: number; unread: number }>
  >({
    inbox: { total: 0, unread: 0 },
    starred: { total: 0, unread: 0 },
    sent: { total: 0, unread: 0 },
    drafts: { total: 0, unread: 0 },
    spam: { total: 0, unread: 0 },
    trash: { total: 0, unread: 0 },
    archive: { total: 0, unread: 0 },
    snoozed: { total: 0, unread: 0 },
  });
  const [mailSyncError, setMailSyncError] = useState<string | null>(null);
  const [loadingThreadId, setLoadingThreadId] = useState<string | null>(null);
  const [isEmailsLoading, setIsEmailsLoading] = useState(true);
  const [emailTotal, setEmailTotal] = useState(0);
  const [hasMoreEmails, setHasMoreEmails] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [userSettings, setUserSettings] = useState<UserMailSettings>(DEFAULT_USER_SETTINGS);
  const knownEmailIdsRef = React.useRef<Set<string>>(new Set());
  const hasInitializedEmailsRef = React.useRef(false);
  const userSettingsRef = React.useRef<UserMailSettings>(userSettings);
  useEffect(() => {
    userSettingsRef.current = userSettings;
  }, [userSettings]);
  const [isUnifiedInbox, setIsUnifiedInbox] = useState(false);
  const [stalwartSyncLogs, setStalwartSyncLogs] = useState<StalwartSyncLog[]>(
    INITIAL_STALWART_SYNC_LOGS
  );
  const [deliveryLogs, setDeliveryLogs] = useState<OutboundDeliveryLog[]>(INITIAL_DELIVERY_LOGS);
  const [purgeReports, setPurgeReports] = useState<PurgeExecutionReport[]>(INITIAL_PURGE_REPORTS);
  const [hydrated, setHydrated] = useState(false);

  const [composeState, setComposeState] = useState<ComposePrefill>({
    isOpen: false,
    draftId: null,
    to: [],
    cc: [],
    bcc: [],
    subject: '',
    bodyText: '',
    autoMatchedAlias: null,
  });

  // Track pending optimistic user mutations (flags, folder) with a short TTL
  // so background polling never overwrites in-flight user actions.
  const pendingMutationsRef = React.useRef<
    Map<
      string,
      {
        isFlagged?: boolean;
        isUnread?: boolean;
        folder?: JmapFolderRole;
        destroyed?: boolean;
        timestamp: number;
      }
    >
  >(new Map());

  const isFetchingEmailsRef = React.useRef(false);
  const folderAbortRef = React.useRef<AbortController | null>(null);
  const searchAbortRef = React.useRef<AbortController | null>(null);
  const prefetchBodyCacheRef = React.useRef(new Map<string, Promise<JmapEmail[]>>());

  // Only the most recent confirmed action can be undone.
  const undoStackRef = React.useRef<{
    ids: string[];
    prevValues: Map<string, JmapEmail>;
    action: 'move' | 'star' | 'unstar' | 'read' | 'unread';
    generation: number;
  } | null>(null);
  const undoDismissRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissUndo = useCallback(() => {
    if (undoDismissRef.current) {
      clearTimeout(undoDismissRef.current);
      undoDismissRef.current = null;
    }
    undoStackRef.current = null;
  }, []);

  const applyPendingMutations = useCallback((incoming: JmapEmail[]): JmapEmail[] => {
    const now = Date.now();
    return incoming
      .filter((e: JmapEmail) => {
        const pending = pendingMutationsRef.current.get(e.id);
        if (pending?.destroyed) {
          if (now - pending.timestamp <= 15000) return false;
          pendingMutationsRef.current.delete(e.id);
        }
        return true;
      })
      .map((e: JmapEmail) => {
        const pending = pendingMutationsRef.current.get(e.id);
        if (!pending) return e;
        if (now - pending.timestamp > 15000) {
          pendingMutationsRef.current.delete(e.id);
          return e;
        }
        let stillPending = false;
        let nextFlagged = e.isFlagged;
        let nextUnread = e.isUnread;
        let nextFolder = e.folder;
        if (pending.isFlagged !== undefined) {
          if (pending.isFlagged === e.isFlagged) pending.isFlagged = undefined;
          else { nextFlagged = pending.isFlagged; stillPending = true; }
        }
        if (pending.isUnread !== undefined) {
          if (pending.isUnread === e.isUnread) pending.isUnread = undefined;
          else { nextUnread = pending.isUnread; stillPending = true; }
        }
        if (pending.folder !== undefined) {
          if (pending.folder === e.folder) pending.folder = undefined;
          else { nextFolder = pending.folder; stillPending = true; }
        }
        if (!stillPending) pendingMutationsRef.current.delete(e.id);
        return {
          ...e,
          isFlagged: nextFlagged,
          isUnread: nextUnread,
          folder: nextFolder,
          snoozedUntil: nextFolder === 'snoozed' ? e.snoozedUntil || null : null,
        };
      });
  }, []);

  const notifyNewUnread = useCallback((candidates: JmapEmail[]) => {
    if (
      !hasInitializedEmailsRef.current ||
      !userSettingsRef.current.desktopNotifications ||
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted'
    ) {
      return;
    }
    const newUnread = candidates.filter(
      (m) => m.folder === 'inbox' && m.isUnread && !knownEmailIdsRef.current.has(m.id)
    );
    if (newUnread.length === 0) return;
    const first = newUnread[0];
    const senderLabel = first.from.name || first.from.email || 'New Email';
    const bodyText =
      newUnread.length > 1
        ? `${first.subject || '(No Subject)'} (+${newUnread.length - 1} more)`
        : first.subject || '(No Subject)';
    const notifOptions: NotificationOptions = {
      body: bodyText,
      tag: `revlet-mail-${first.id}`,
      icon: '/favicon-192x192.png',
      badge: '/favicon-48x48.png',
      data: { url: `/mail/thread/${encodeURIComponent(first.threadId || first.id)}` },
    };
    const showFallback = () => {
      try {
        const notification = new Notification(senderLabel, notifOptions);
        notification.onclick = () => {
          try { window.focus(); notification.close(); } catch {}
        };
      } catch {}
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg && typeof reg.showNotification === 'function') {
            return reg.showNotification(senderLabel, notifOptions);
          }
          showFallback();
        })
        .catch(showFallback);
    } else {
      showFallback();
    }
  }, []);

  // A response for an older account must never clear the current account.
  const fetchMailbox = useCallback(async (url: string, init?: RequestInit) => {
    const generation = authGenerationRef.current;
    const res = await fetch(url, init);
    if (res.status !== 401 && res.status !== 403) return res;
    if (generation !== authGenerationRef.current) return res;
    if (res.status === 403) {
      const me = await fetch('/api/auth/me', { cache: 'no-store' }).catch(() => null);
      if (me?.status !== 401 && me?.status !== 403) return res;
    }
    if (generation !== authGenerationRef.current) return res;
    authGenerationRef.current++;
    verifiedAccountKeyRef.current = '';
    setCurrentUser(null);
    setEmails([]);
    folderPageCursorRef.current.clear();
    loadedFoldersRef.current.clear();
    await clearAllPrivateClientStorage();
    broadcastAuthClear('revoked');
    return res;
  }, []);

  const loadFolderEmails = useCallback(
    async (
      folder: JmapFolderRole | 'starred' | 'all' = activeFolderRef.current,
      options?: { force?: boolean }
    ): Promise<JmapEmail[]> => {
      const user = currentUserRef.current;
      if (!user || user.mfaPending || !user.orgId || !user.userId || !user.email) return [];
      const folderChanged = activeFolderRef.current !== folder;
      activeFolderRef.current = folder;
      if (folderChanged) folderAbortRef.current?.abort();
      const collapseThreads = userSettingsRef.current.conversationView !== false;
      const pageSize = normalizeMailPageSize(userSettingsRef.current.pageSize);
      const cachedPage = folderPageCursorRef.current.get(folder);
      if (!options?.force && loadedFoldersRef.current.has(folder) && cachedPage?.collapseThreads === collapseThreads && cachedPage.pageSize === pageSize) {
        setEmailTotal(cachedPage.total);
        setHasMoreEmails(cachedPage.hasMore);
        setIsEmailsLoading(false);
        return [];
      }
      if (folderChanged || cachedPage?.collapseThreads !== collapseThreads || cachedPage?.pageSize !== pageSize) {
        setEmailTotal(0);
        setHasMoreEmails(false);
      }

      const reqGen = authGenerationRef.current;

      // Hydrate folder cache immediately if not yet loaded
      if (!loadedFoldersRef.current.has(folder)) {
        void readCachedEmails<JmapEmail>(user.orgId, user.userId, user.email, folder).then((snap) => {
          if (authGenerationRef.current !== reqGen || activeFolderRef.current !== folder || loadedFoldersRef.current.has(folder) || !snap || snap.emails.length === 0) return;
          setEmails((prev) => {
            const byId = new Map(prev.map((e) => [e.id, e]));
            for (const item of snap.emails) {
              if (!byId.has(item.id)) byId.set(item.id, item);
            }
            return Array.from(byId.values()).sort(
              (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
            );
          });
        });
      }

      if (folderAbortRef.current) {
        folderAbortRef.current.abort();
      }
      const abortController = new AbortController();
      folderAbortRef.current = abortController;
      isFetchingEmailsRef.current = true;
      setMailSyncError(null);
      try {
        const qs = new URLSearchParams({
          folder,
          limit: String(pageSize),
          mode: 'summary',
          collapseThreads: collapseThreads ? 'true' : 'false',
        });
        const res = await fetchMailbox(`/api/mail/emails?${qs.toString()}`, {
          cache: 'no-store',
          signal: abortController.signal,
        });
        if (abortController.signal.aborted || authGenerationRef.current !== reqGen || activeFolderRef.current !== folder) return [];
        if (res.status === 401 || res.status === 403) return [];
        if (!res.ok) {
          setMailSyncError('Could not load mail. Try again.');
          return [];
        }
        const data = await res.json();
        if (abortController.signal.aborted || authGenerationRef.current !== reqGen || activeFolderRef.current !== folder) return [];
        if (data.ok && Array.isArray(data.emails)) {
          const mergedLive = applyPendingMutations(data.emails as JmapEmail[]);
          if (typeof data.state === 'string' && data.state) {
            jmapStateRef.current = data.state;
          }
          if (data.folderCounts && typeof data.folderCounts === 'object') {
            setServerFolderCounts(data.folderCounts);
          }
          if (folder === 'all' || folder === 'starred') {
            loadedFoldersRef.current.clear();
            folderPageCursorRef.current.clear();
          } else {
            loadedFoldersRef.current.delete('all');
            loadedFoldersRef.current.delete('starred');
          }
          loadedFoldersRef.current.add(folder);

          setEmails((prev) => {
            const byId = new Map<string, JmapEmail>();
            // Preserve emails from other folders and any full bodies already loaded
            for (const existing of prev) {
              const inFolder = folder === 'all' || (folder === 'starred' ? existing.isFlagged : existing.folder === folder);
              if (!inFolder) byId.set(existing.id, existing);
            }
            const existingById = new Map(prev.map(item => [item.id, item]));
            for (const next of mergedLive) {
              const prevItem = existingById.get(next.id);
              if (prevItem && !prevItem.isSummaryOnly && next.isSummaryOnly) {
                // Keep hydrated full body while updating mutable metadata (unread, starred, folder, threadCount)
                byId.set(next.id, {
                  ...prevItem,
                  folder: next.folder,
                  isUnread: next.isUnread,
                  isFlagged: next.isFlagged,
                  snoozedUntil: next.snoozedUntil,
                  threadMessageCount: next.threadMessageCount ?? prevItem.threadMessageCount,
                });
              } else {
                byId.set(next.id, next);
              }
            }
            return Array.from(byId.values()).sort(
              (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
            );
          });

          const { nextPosition, total, hasMore } = readMailPageCursor(data, 0);
          folderPageCursorRef.current.set(folder, { nextPosition, pageSize, total, hasMore, collapseThreads });
          setEmailTotal(total);
          setHasMoreEmails(hasMore);

          // Persist folder summaries asynchronously in tenant+account-scoped IndexedDB
          void writeCachedEmails(
            user.orgId,
            user.userId,
            user.email,
            mergedLive,
            typeof data.total === 'number' ? data.total : mergedLive.length,
            folder,
            typeof data.state === 'string' ? data.state : null
          );

          // Persist mailbox folder list + counts in sessionStorage for instant sidebar on reload
          try {
            const mailboxStorageKey = `revletmail:mailboxes:${user.orgId}:${user.userId}`;
            const payload = {
              mailboxes: Array.isArray(data.mailboxes) ? data.mailboxes : [],
              folderCounts: data.folderCounts || {},
            };
            sessionStorage.setItem(mailboxStorageKey, JSON.stringify(payload));
          } catch {}

          notifyNewUnread(mergedLive);
          mergedLive.forEach((m) => knownEmailIdsRef.current.add(m.id));
          hasInitializedEmailsRef.current = true;
          return mergedLive;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || abortController.signal.aborted) return [];
        if (authGenerationRef.current !== reqGen) return [];
        console.warn('[RevletMailContext] Failed to fetch live emails:', err);
        setMailSyncError('Could not load mail. Try again.');
        const snapshot = await readCachedEmails<JmapEmail>(
          user.orgId,
          user.userId,
          user.email,
          folder
        ).catch(() => null);
        if (authGenerationRef.current === reqGen && snapshot && snapshot.emails.length > 0) {
          setEmails((prev) => (prev.length === 0 ? snapshot.emails : prev));
          setEmailTotal((prev) => (prev === 0 ? snapshot.total : prev));
        }
        return [];
      } finally {
        if (folderAbortRef.current === abortController) {
          isFetchingEmailsRef.current = false;
          if (!abortController.signal.aborted) setIsEmailsLoading(false);
        }
      }
      return [];
    },
    [fetchMailbox, applyPendingMutations, notifyNewUnread]
  );

  React.useEffect(() => {
    folderPageCursorRef.current.clear();
    loadedFoldersRef.current.clear();
  }, [userSettings.pageSize, userSettings.conversationView]);

  const fetchLiveEmails = useCallback(async () => {
    await loadFolderEmails(activeFolderRef.current, { force: true });
  }, [loadFolderEmails]);

  // Apply JMAP Email/changes deltas by ID without re-downloading the entire inbox
  // Returns true if delta sync succeeded, false if it failed (caller should fall back to full fetch)
  const syncEmailDeltas = useCallback(async (): Promise<boolean> => {
    const user = currentUserRef.current;
    if (!user || user.mfaPending || !user.orgId || !user.userId || !user.email) return false;
    const sinceState = jmapStateRef.current;
    if (!sinceState) {
      await loadFolderEmails(activeFolderRef.current, { force: true });
      return true;
    }

    const reqGen = authGenerationRef.current;
    try {
      const res = await fetchMailbox(
        `/api/mail/emails?sinceState=${encodeURIComponent(sinceState)}`,
        { cache: 'no-store' }
      );
      if (authGenerationRef.current !== reqGen || !res.ok) return false;
      const data = await res.json();
      if (authGenerationRef.current !== reqGen || !data.ok) return false;

      if (data.folderCounts && typeof data.folderCounts === 'object') {
        setServerFolderCounts(data.folderCounts);
      }
      if (typeof data.state === 'string' && data.state) {
        jmapStateRef.current = data.state;
      }

      if (data.needsFullRefresh) {
        await loadFolderEmails(activeFolderRef.current, { force: true });
        return true;
      }

      const created: JmapEmail[] = Array.isArray(data.created)
        ? applyPendingMutations(data.created)
        : [];
      const updated: JmapEmail[] = Array.isArray(data.updated)
        ? applyPendingMutations(data.updated)
        : [];
      const destroyed: string[] = Array.isArray(data.destroyed) ? data.destroyed : [];

      if (created.length === 0 && updated.length === 0 && destroyed.length === 0) {
        return true;
      }

      void clearCachedEmails();
      folderPageCursorRef.current.clear();
      loadedFoldersRef.current.clear();
      const destroyedSet = new Set(destroyed);
      setEmails((prev) => {
        const byId = new Map<string, JmapEmail>();
        for (const item of prev) {
          if (!destroyedSet.has(item.id)) {
            byId.set(item.id, item);
          }
        }
        for (const item of [...updated, ...created]) {
          const prevItem = byId.get(item.id);
          if (prevItem && !prevItem.isSummaryOnly && item.isSummaryOnly) {
            byId.set(item.id, {
              ...prevItem,
              folder: item.folder,
              isUnread: item.isUnread,
              isFlagged: item.isFlagged,
              snoozedUntil: item.snoozedUntil,
              threadMessageCount: item.threadMessageCount ?? prevItem.threadMessageCount,
            });
          } else {
            byId.set(item.id, item);
          }
        }
        const nextList = Array.from(byId.values()).sort(
          (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
        );
        return nextList;
      });

      const newInboxCount = hasInitializedEmailsRef.current
        ? created.filter((message) => message.folder === 'inbox' && message.isUnread
          && !knownEmailIdsRef.current.has(message.id)
          && !userSettingsRef.current.blockedSenders?.includes(message.from.email.toLowerCase())).length
        : 0;
      notifyNewUnread(created);
      created.forEach((m) => knownEmailIdsRef.current.add(m.id));
      if (newInboxCount > 0) {
        window.dispatchEvent(new CustomEvent('revlet:mail-arrived', { detail: newInboxCount }));
      }
      return true;
    } catch {
      // Non-fatal; next reconnect or manual refresh reconciles
      return false;
    }
  }, [fetchMailbox, applyPendingMutations, loadFolderEmails, notifyNewUnread]);

  // Fetch full message/thread bodies on demand when a user opens a conversation or direct draft
  const loadFullThread = useCallback(
    async (
      threadId: string,
      emailId?: string,
      options?: { byMessageId?: boolean; signal?: AbortSignal; prefetch?: boolean }
    ): Promise<JmapEmail[]> => {
      const user = currentUserRef.current;
      if (!user || user.mfaPending) return [];
      const useMessageId = Boolean(options?.byMessageId || (!threadId && emailId));
      const key = useMessageId ? emailId || '' : threadId || emailId || '';
      if (!key) return [];
      const reqGen = authGenerationRef.current;
      const cacheKey = `${reqGen}:${useMessageId ? 'message' : 'thread'}:${key}`;
      if (!options?.prefetch) setLoadingThreadId(key);
      try {
        let request = prefetchBodyCacheRef.current.get(cacheKey);
        if (!request) {
          const qs = useMessageId
            ? `id=${encodeURIComponent(emailId || '')}`
            : `threadId=${encodeURIComponent(threadId)}`;
          request = fetchMailbox(`/api/mail/emails?${qs}`, {
            cache: 'no-store',
            signal: options?.prefetch ? undefined : options?.signal,
          }).then(async res => {
            const data = res.ok ? await res.json() : null;
            return data?.ok && Array.isArray(data.emails) ? data.emails as JmapEmail[] : [];
          }).catch(() => []);
          if (options?.prefetch) {
            const pending = request;
            const cache = prefetchBodyCacheRef.current;
            if (cache.size >= 8) {
              const oldest = cache.keys().next().value;
              if (oldest !== undefined) cache.delete(oldest);
            }
            cache.set(cacheKey, pending);
            void pending.then(messages => {
              if ((!messages.length || authGenerationRef.current !== reqGen)
                  && prefetchBodyCacheRef.current.get(cacheKey) === pending) {
                prefetchBodyCacheRef.current.delete(cacheKey);
              }
            });
          }
        }
        const messages = await request;
        if (options?.prefetch || options?.signal?.aborted || authGenerationRef.current !== reqGen || !messages.length) return [];
        prefetchBodyCacheRef.current.delete(cacheKey);
        const fullMsgs = applyPendingMutations(messages).map(message => ({ ...message, isSummaryOnly: false }));
        const nonTrashCount = fullMsgs.filter(
          (m) => m.folder !== 'trash' && m.folder !== 'spam'
        ).length;
        setEmails((prev) => {
          const byId = new Map(prev.map((e) => [e.id, e]));
          for (const msg of fullMsgs) {
            byId.set(msg.id, {
              ...msg,
              threadMessageCount:
                msg.folder === 'trash' || msg.folder === 'spam'
                  ? fullMsgs.length
                  : Math.max(1, nonTrashCount),
            });
          }
          return Array.from(byId.values()).sort(
            (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
          );
        });
        return fullMsgs;
      } catch {
        return [];
      } finally {
        if (!options?.prefetch) setLoadingThreadId((curr) => (curr === key ? null : curr));
      }
    },
    [fetchMailbox, applyPendingMutations]
  );

  const loadMoreEmails = useCallback(async () => {
    const user = currentUserRef.current;
    const folder = activeFolderRef.current;
    const cursor = folderPageCursorRef.current.get(folder);
    if (!user || user.mfaPending || !cursor?.hasMore || loadingMoreRef.current) return false;

    const reqGen = authGenerationRef.current;
    const isCurrent = () =>
      authGenerationRef.current === reqGen &&
      activeFolderRef.current === folder &&
      folderPageCursorRef.current.get(folder) === cursor &&
      cursor.collapseThreads === (userSettingsRef.current.conversationView !== false) &&
      cursor.pageSize === normalizeMailPageSize(userSettingsRef.current.pageSize);

    loadingMoreRef.current = true;
    setIsLoadingMore(true);
    setMailSyncError(null);
    try {
      const qs = new URLSearchParams({
        folder,
        position: String(cursor.nextPosition),
        limit: String(cursor.pageSize),
        mode: 'summary',
        collapseThreads: String(cursor.collapseThreads),
      });
      const res = await fetchMailbox(`/api/mail/emails?${qs.toString()}`, { cache: 'no-store' });
      if (!isCurrent()) return false;
      const data = await res.json();
      if (!isCurrent()) return false;
      if (!res.ok || !data.ok || !Array.isArray(data.emails)) throw new Error('Could not load the next page');

      const page = applyPendingMutations(data.emails as JmapEmail[]);
      setEmails((prev) => {
        const byId = new Map(prev.map((item) => [item.id, item]));
        for (const item of page) {
          const existing = byId.get(item.id);
          if (!existing || existing.isSummaryOnly) byId.set(item.id, item);
        }
        return Array.from(byId.values()).sort(
          (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
        );
      });
      const { nextPosition, total, hasMore } = readMailPageCursor(data, cursor.nextPosition);
      folderPageCursorRef.current.set(folder, { ...cursor, nextPosition, total, hasMore });
      setEmailTotal(total);
      setHasMoreEmails(hasMore);
      if (data.folderCounts && typeof data.folderCounts === 'object') setServerFolderCounts(data.folderCounts);
      return nextPosition > cursor.nextPosition || data.emails.length > 0;
    } catch {
      if (isCurrent()) setMailSyncError('Could not load the next page. Try again.');
      return false;
    } finally {
      loadingMoreRef.current = false;
      setIsLoadingMore(false);
    }
  }, [fetchMailbox, applyPendingMutations]);

  const serverSearchEmails = useCallback(async (query: string, append = false) => {
    const clean = query.trim();
    const cursor = searchCursorRef.current;
    if (append && (cursor?.query !== clean || !cursor.hasMore)) return false;
    searchAbortRef.current?.abort();
    if (!append) {
      searchCursorRef.current = null;
      setSearchPage(null);
    }
    if (!clean) return false;

    const reqGen = authGenerationRef.current;
    const abortController = new AbortController();
    searchAbortRef.current = abortController;
    const isCurrent = () => !abortController.signal.aborted && authGenerationRef.current === reqGen;
    const position = append && cursor ? cursor.nextPosition : 0;
    const params = new URLSearchParams({
      q: clean,
      position: String(position),
      limit: String(normalizeMailPageSize(userSettingsRef.current.pageSize)),
      mode: 'summary',
      collapseThreads: String(userSettingsRef.current.conversationView !== false),
    });
    setMailSyncError(null);
    try {
      let scanPosition = position;
      let data;
      for (let page = 0; page < 10; page++) {
        params.set('position', String(scanPosition));
        const res = await fetchMailbox(`/api/mail/emails?${params.toString()}`, {
          cache: 'no-store', signal: abortController.signal,
        });
        if (!isCurrent()) return false;
        data = await res.json();
        if (!isCurrent()) return false;
        if (!res.ok || !data.ok || !Array.isArray(data.emails)) {
          if (res.status === 400 && typeof data.error === 'string') { setMailSyncError(data.error); return false; }
          throw new Error('Could not load search results');
        }
        const pageCursor = readMailPageCursor(data, scanPosition);
        if (data.emails.length || !pageCursor.hasMore || pageCursor.nextPosition <= scanPosition || page === 9) break;
        scanPosition = pageCursor.nextPosition;
      }
      if (!data) return false;

      setEmails((prev) => {
        const byId = new Map(prev.map((item) => [item.id, item]));
        for (const item of data.emails as JmapEmail[]) {
          if (!byId.has(item.id) || byId.get(item.id)?.isSummaryOnly) byId.set(item.id, item);
        }
        return Array.from(byId.values()).sort(
          (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
        );
      });
      const { nextPosition, hasMore } = readMailPageCursor(data, scanPosition);
      searchCursorRef.current = { query: clean, nextPosition, hasMore };
      const ids = (data.emails as JmapEmail[]).map(item => item.id);
      setSearchPage(previous => ({
        query: clean, hasMore,
        ids: append && previous?.query === clean ? [...new Set([...previous.ids, ...ids])] : ids,
      }));
      return nextPosition > position || data.emails.length > 0;
    } catch {
      if (isCurrent()) setMailSyncError(append ? 'Could not load the next page. Try again.' : 'Could not load search results. Try again.');
      return false;
    }
  }, [fetchMailbox]);

  const updateUserSettings = useCallback(
    async (updates: Partial<UserMailSettings>, persistServer = true) => {
      const prev = userSettingsRef.current;
      const next: UserMailSettings = {
        ...prev,
        ...updates,
        pageSize: normalizeMailPageSize(updates.pageSize ?? prev.pageSize),
        trustedSenders: Array.isArray(updates.trustedSenders)
          ? Array.from(
              new Set(
                updates.trustedSenders
                  .map((s) => String(s).toLowerCase().trim())
                  .filter((s) => s.includes('@'))
              )
            )
          : prev.trustedSenders,
        blockedSenders: Array.isArray(updates.blockedSenders)
          ? Array.from(
              new Set(
                updates.blockedSenders
                  .map((s) => String(s).toLowerCase().trim())
                  .filter((s) => s.includes('@'))
              )
            )
          : prev.blockedSenders,
      };
      if (persistServer && currentUser) {
        const response = await fetchMailbox('/api/mail/settings', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ settings: updates }),
        }).catch(() => null);
        if (!response?.ok) {
          toast({ title: 'Mail settings could not be saved', description: 'Your changes can be retried.', variant: 'destructive' });
          return false;
        }
      }
      userSettingsRef.current = next;
      setUserSettings(next);

      if (typeof window !== 'undefined') {
        try {
          if (currentUser?.email) {
            localStorage.setItem(
              `revletmail_user_settings_${currentUser.orgId}:${currentUser.userId}:${currentUser.email.toLowerCase()}`,
              JSON.stringify(next)
            );
          }
          window.dispatchEvent(new Event('revlet_settings_updated'));
        } catch {}
      }


      return true;
    },
    [fetchMailbox, currentUser]
  );

  const syncAuthAndDirectory = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        // Revoked, suspended, or MFA-pending: wipe cached data across tabs immediately
        authGenerationRef.current += 1;
        verifiedAccountKeyRef.current = '';
        jmapStateRef.current = null;
        loadedFoldersRef.current.clear();
        folderPageCursorRef.current.clear();
    searchCursorRef.current = null;
    setSearchPage(null);
        setCurrentUser(null);
        setEmails([]);
        setEmailTotal(0);
        setHasMoreEmails(false);
        knownEmailIdsRef.current.clear();
        hasInitializedEmailsRef.current = false;
        await clearAllPrivateClientStorage();
        broadcastAuthClear('revoked');
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (data.ok && data.user) {
          const user: MailUserSession = data.user;
          if (user.mfaPending) {
            authGenerationRef.current += 1;
            verifiedAccountKeyRef.current = '';
            setCurrentUser(null);
            setEmails([]);
            return;
          }
          const nextAccountKey = `${user.orgId}::${user.userId}::${user.email.toLowerCase()}`;
          const previousAccount = verifiedAccountKeyRef.current || localStorage.getItem('revletmail_cache_owner');
          if (previousAccount !== nextAccountKey) {
            // Account switched: reset in-memory state before hydrating new account
            authGenerationRef.current += 1;
            jmapStateRef.current = null;
            loadedFoldersRef.current.clear();
            folderPageCursorRef.current.clear();
            searchCursorRef.current = null;
            setSearchPage(null);
            setHasMoreEmails(false);
            setEmails([]);
            setEmailTotal(0);
            knownEmailIdsRef.current.clear();
            hasInitializedEmailsRef.current = false;
          }
          if (previousAccount !== nextAccountKey) {
            if (previousAccount) broadcastAuthClear('account_switch');
            setUserSettings(DEFAULT_USER_SETTINGS);
            userSettingsRef.current = DEFAULT_USER_SETTINGS;
            await clearAllPrivateClientStorage();
          }
          localStorage.setItem('revletmail_cache_owner', nextAccountKey);
          verifiedAccountKeyRef.current = nextAccountKey;
          setCurrentUser((prev) =>
            prev && JSON.stringify(prev) === JSON.stringify(user) ? prev : user
          );

          const userOrg: Organization = {
            id: user.orgId,
            name: '',
            code: `REV-${(user.email.split('@')[1] || 'revlet.me').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase()}`,
            retention_policy: 'EPHEMERAL_21D',
            monthly_outbound_limit: 1000,
            daily_outbound_limit: 100,
            monthly_sent_count: 0,
            daily_sent_count: 0,
            storage_quota_bytes: 2147483648,
            storage_used_bytes: 14500000,
            ses_bounce_rate: 0.1,
            ses_complaint_rate: 0.0,
            status: 'ACTIVE',
            created_at: new Date().toISOString(),
          };

          const domainId = `dom-${(user.email.split('@')[1] || 'revlet.me').replace(/[^a-zA-Z0-9]/g, '-')}`;

          const userMailbox: Mailbox = {
            id: user.userId,
            org_id: user.orgId,
            domain_id: domainId,
            primary_email: user.email,
            display_name: user.email.split('@')[0],
            role: (user.role || 'MEMBER') as Mailbox['role'],
            department_group: '/',
            quota_bytes: 2147483648,
            used_bytes: 14500000,
            is_active: true,
            created_at: new Date().toISOString(),
          };

          const userAliases: EmailAlias[] = [];

          setOrganizations((prev) => {
            const existing = prev.find((o) => o.id === user.orgId);
            return existing
              ? prev.map((o) => (o.id === user.orgId ? userOrg : o))
              : [userOrg, ...prev];
          });
          setActiveOrgIdState(user.orgId);

          setMailboxes((prev) => {
            const existing = prev.find(
              (m) => m.id === user.userId || m.primary_email === user.email
            );
            const savedSig =
              existing?.signature_html ||
              (typeof window !== 'undefined'
                ? localStorage.getItem(`revlet_signature_${user.email.toLowerCase()}`) || ''
                : '');
            const savedName =
              existing?.display_name ||
              (typeof window !== 'undefined'
                ? localStorage.getItem(`revlet_display_name_${user.email.toLowerCase()}`) || user.email.split('@')[0]
                : user.email.split('@')[0]);

            const mergedMailbox: Mailbox = {
              ...userMailbox,
              display_name: savedName || userMailbox.display_name,
              signature_html: savedSig || userMailbox.signature_html,
            };

            return existing
              ? prev.map((m) =>
                  m.id === user.userId || m.primary_email === user.email
                    ? mergedMailbox
                    : m
                )
              : [mergedMailbox, ...prev];
          });
          setActiveMailboxIdState(user.userId);

          // Update active aliases in real time
          setEmailAliases((prev) => {
            const other = prev.filter((a) => a.mailbox_id !== user.userId);
            return [...userAliases, ...other];
          });

          // Sync live distribution groups from directory
          if (Array.isArray(data.groups)) {
            const mappedGroups: GroupAlias[] = data.groups.map((g: any) => ({
              id: g.id,
              org_id: user.orgId,
              domain_id: domainId,
              group_email: g.groupEmail,
              name: g.name,
              description: '',
              member_emails: Array.isArray(g.memberEmails) ? g.memberEmails : [],
              created_at: new Date().toISOString(),
            }));
            setGroupAliases(mappedGroups);
          }
        }
      }
    } catch (err) {
      console.warn('[RevletMailContext] Failed to sync session & directory:', err);
    }
  }, []);

  const refreshMailbox = useCallback(async () => {
    setIsEmailsLoading(true);
    try {
      // Try delta sync first (fast path), fall back to full fetch if needed
      const deltaOk = await syncEmailDeltas();
      if (!deltaOk) {
        await fetchLiveEmails();
      }
      await syncAuthAndDirectory();
    } finally {
      setIsEmailsLoading(false);
    }
  }, [syncEmailDeltas, fetchLiveEmails, syncAuthAndDirectory]);

  // Re-sync directory & shared mailbox delegations when user returns to the tab
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let lastSync = Date.now();
    const handleFocus = () => {
      if (Date.now() - lastSync < 15_000) return;
      lastSync = Date.now();
      void syncAuthAndDirectory();
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [syncAuthAndDirectory]);

  // Deferred organization directory load (groups & recipient suggestions) — never blocks home navigation
  const loadDeferredDirectory = useCallback(async (user: MailUserSession) => {
    const reqGen = authGenerationRef.current;
    try {
      const res = await fetchMailbox('/api/mail/directory', { cache: 'no-store' });
      if (authGenerationRef.current !== reqGen || !res.ok) return;
      const data = await res.json();
      if (authGenerationRef.current !== reqGen || !data.ok) return;
      if (Array.isArray(data.groups)) {
        const domainId = `dom-${(user.email.split('@')[1] || 'revlet.me').replace(/[^a-zA-Z0-9]/g, '-')}`;
        const mappedGroups: GroupAlias[] = data.groups.map((g: any) => ({
          id: g.id,
          org_id: user.orgId,
          domain_id: domainId,
          group_email: g.groupEmail,
          name: g.name,
          description: '',
          member_emails: Array.isArray(g.memberEmails) ? g.memberEmails : [],
          created_at: new Date().toISOString(),
        }));
        setGroupAliases(mappedGroups);
      }
    } catch {
      // Non-fatal
    }
  }, [fetchMailbox]);

  // Verified-account hydration + single shared cross-tab SSE + JMAP delta sync
  useEffect(() => {
    if (!currentUser || currentUser.mfaPending) return;
    const reqGen = authGenerationRef.current;

    try {
      const key = `revletmail:mailboxes:${currentUser.orgId}:${currentUser.userId}`;
      const snapshot = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (snapshot?.folderCounts && typeof snapshot.folderCounts === 'object') {
        setServerFolderCounts(snapshot.folderCounts);
      }
    } catch {}
    prefetchBodyCacheRef.current.clear();
    void loadFolderEmails('inbox', { force: true }).then(inbox => {
      if (authGenerationRef.current !== reqGen) return;
      for (const email of inbox.slice(0, 2)) {
        if (email.isSummaryOnly) void loadFullThread(email.threadId, email.id, { prefetch: true });
      }
    });

    // 2. Defer org directory lookup so home never waits on org-wide reads
    const dirTimer = setTimeout(() => {
      if (authGenerationRef.current === reqGen) {
        void loadDeferredDirectory(currentUser);
      }
    }, 1500);

    // 3. Hydrate cached settings immediately, then load authoritative server-synced settings
    const settingsStorageKey = `revletmail_user_settings_${currentUser.orgId}:${currentUser.userId}:${currentUser.email.toLowerCase()}`;
    const trustedStorageKey = `revlet_trusted_senders_${currentUser.orgId}:${currentUser.userId}:${currentUser.email.toLowerCase()}`;
    const normalizeEmailToken = (raw: unknown) => {
      const s = String(raw || '').toLowerCase().trim();
      return (s.match(/<([^>]+)>/)?.[1] || s).trim();
    };
    let cachedSettingsObj: Partial<UserMailSettings> | null = null;
    try {
      const cachedSettingsRaw = localStorage.getItem(settingsStorageKey);
      const scopedTrustedRaw = localStorage.getItem(trustedStorageKey);
      const scopedTrusted: string[] = scopedTrustedRaw ? JSON.parse(scopedTrustedRaw) : [];
      if (cachedSettingsRaw) {
        const parsed = JSON.parse(cachedSettingsRaw);
        if (parsed && typeof parsed === 'object') {
          cachedSettingsObj = parsed;
          const mergedTrusted = Array.from(
            new Set([
              ...(Array.isArray(parsed.trustedSenders) ? parsed.trustedSenders : []),
              ...(Array.isArray(scopedTrusted) ? scopedTrusted : []),
            ].map(normalizeEmailToken).filter((s) => s.includes('@')))
          );
          const mergedCached = {
            ...userSettingsRef.current,
            ...parsed,
            pageSize: normalizeMailPageSize(parsed.pageSize),
            trustedSenders: mergedTrusted,
          };
          userSettingsRef.current = mergedCached;
          setUserSettings(mergedCached);
        }
      }
    } catch {}

    fetchMailbox('/api/mail/settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (authGenerationRef.current !== reqGen) return;
        if (data?.ok && data.settings) {
          let localTrusted: string[] = [];
          try {
            const rawT = localStorage.getItem(trustedStorageKey);
            if (rawT) localTrusted = JSON.parse(rawT);
          } catch {}
          const serverTrusted = Array.isArray(data.settings.trustedSenders)
            ? data.settings.trustedSenders.map(normalizeEmailToken).filter((s: string) => s.includes('@'))
            : [];
          const mergedTrusted = Array.from(
            new Set([
              ...serverTrusted,
              ...(data.persisted === false && Array.isArray(cachedSettingsObj?.trustedSenders)
                ? cachedSettingsObj!.trustedSenders!
                : []),
              ...(data.persisted === false && Array.isArray(localTrusted) ? localTrusted : []),
            ].map(normalizeEmailToken).filter((s) => s.includes('@')))
          );

          const baseSettings =
            data.persisted === false && cachedSettingsObj
              ? { ...data.settings, ...cachedSettingsObj }
              : data.settings;

          if (data.persisted === false && cachedSettingsObj) {
            void fetchMailbox('/api/mail/settings', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ settings: { ...baseSettings, trustedSenders: mergedTrusted } }),
            }).catch(() => {});
          }

          const nextSettings: UserMailSettings = {
            ...baseSettings,
            pageSize: normalizeMailPageSize(baseSettings.pageSize),
            trustedSenders: mergedTrusted,
            readingPaneLayout: baseSettings.readingPaneLayout ?? cachedSettingsObj?.readingPaneLayout ?? DEFAULT_USER_SETTINGS.readingPaneLayout,
            theme: baseSettings.theme ?? cachedSettingsObj?.theme ?? DEFAULT_USER_SETTINGS.theme,
            desktopNotifications: Boolean(baseSettings.desktopNotifications),
          };
          userSettingsRef.current = nextSettings;
          setUserSettings(nextSettings);
          try {
            localStorage.setItem(settingsStorageKey, JSON.stringify(nextSettings));
            localStorage.setItem(trustedStorageKey, JSON.stringify(mergedTrusted));
          } catch {}
        }

        if (data?.ok && data.identityOverrides && typeof data.identityOverrides === 'object') {
          const overrides = data.identityOverrides as Record<string, { name?: string; htmlSignature?: string }>;
          for (const [ovEmail, ov] of Object.entries(overrides)) {
            if (!ov || typeof ov !== 'object') continue;
            const norm = ovEmail.trim().toLowerCase();
            if (!norm) continue;
            try {
              if (typeof ov.name === 'string' && ov.name.trim()) {
                localStorage.setItem(`revlet_display_name_${norm}`, ov.name.trim());
              }
              if (typeof ov.htmlSignature === 'string') {
                localStorage.setItem(`revlet_signature_${norm}`, ov.htmlSignature);
              }
            } catch {}
          }
          const primaryKey = currentUser.email.toLowerCase();
          const primaryOv = overrides[primaryKey];
          setMailboxes((prev) =>
            prev.map((m) =>
              m.primary_email.toLowerCase() === primaryKey && primaryOv
                ? {
                    ...m,
                    display_name: (primaryOv.name || '').trim() || m.display_name,
                    signature_html:
                      typeof primaryOv.htmlSignature === 'string'
                        ? primaryOv.htmlSignature
                        : m.signature_html,
                  }
                : m
            )
          );
          setEmailAliases((prev) =>
            prev.map((a) => {
              const aliasOv = overrides[a.alias_email.toLowerCase()];
              if (!aliasOv) return a;
              return {
                ...a,
                display_name: (aliasOv.name || '').trim() || a.display_name,
                signature_html:
                  typeof aliasOv.htmlSignature === 'string'
                    ? aliasOv.htmlSignature
                    : a.signature_html,
              };
            })
          );
        }
      })
      .catch(() => {});

    // 4. Single SSE connection per signed-in account across tabs via Web Locks + BroadcastChannel
    let isUnmounted = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let releaseLock: (() => void) | null = null;
    const channelName = `revletmail_sse_${currentUser.orgId}_${currentUser.userId}`;
    let syncChannel: BroadcastChannel | null = null;

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        syncChannel = new BroadcastChannel(channelName);
        syncChannel.onmessage = (ev) => {
          if (isUnmounted) return;
          if (ev.data?.type === 'MAIL_UPDATE') {
            void syncEmailDeltas();
          }
        };
      }
    } catch {
      // BroadcastChannel unavailable
    }

    const startLeaderSse = () => {
      if (isUnmounted || typeof EventSource === 'undefined') return;
      if (eventSource) eventSource.close();
      eventSource = new EventSource('/api/mail/events');
      eventSource.addEventListener('mail-update', () => {
        void syncEmailDeltas();
        try {
          syncChannel?.postMessage({ type: 'MAIL_UPDATE', ts: Date.now() });
        } catch {}
      });
      eventSource.onerror = () => {
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }
        if (!isUnmounted && !reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            startLeaderSse();
            void syncEmailDeltas();
          }, 5000);
        }
      };
    };

    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      void navigator.locks.request(
        `revletmail-sse-leader-${currentUser.orgId}-${currentUser.userId}`,
        () =>
          new Promise<void>((resolve) => {
            if (isUnmounted) {
              resolve();
              return;
            }
            releaseLock = resolve;
            startLeaderSse();
          })
      );
    } else {
      startLeaderSse();
    }

    // Reconcile deltas on network reconnect and recheck authorization if restored from bfcache
    const handleOnline = () => {
      if (!isUnmounted) {
        void syncEmailDeltas();
      }
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!isUnmounted && event.persisted) {
        void syncAuthAndDirectory();
        void syncEmailDeltas();
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      isUnmounted = true;
      clearTimeout(dirTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (eventSource) eventSource.close();
      if (releaseLock) releaseLock();
      if (syncChannel) {
        try {
          syncChannel.close();
        } catch {}
      }
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [fetchMailbox, currentUser, loadFolderEmails, loadFullThread, loadDeferredDirectory, syncEmailDeltas, syncAuthAndDirectory]);

  // Initial O(1) authentication check from /api/auth/me (emails hydrate immediately after verified auth)
  useEffect(() => {
    async function loadInitialSession() {
      try {
        await syncAuthAndDirectory();
      } finally {
        setIsAuthLoading(false);
      }
    }
    void loadInitialSession();
  }, [syncAuthAndDirectory]);

  const logout = useCallback(async () => {
    authGenerationRef.current += 1;
    verifiedAccountKeyRef.current = '';
    folderPageCursorRef.current.clear();
        searchCursorRef.current = null;
        setSearchPage(null);
    setCurrentUser(null);
    setEmails([]);
    setEmailTotal(0);
    setHasMoreEmails(false);
    knownEmailIdsRef.current.clear();
    hasInitializedEmailsRef.current = false;
    try {
      await Promise.all([
        fetch('/api/auth/logout', { method: 'POST' }).catch(() => {}),
        clearAllPrivateClientStorage(),
      ]);
      broadcastAuthClear('logout');
    } finally {
      window.location.href = '/login';
    }
  }, []);

  // Purge legacy origin-wide localStorage snapshot on upgrade & listen for cross-tab auth invalidation
  useEffect(() => {
    purgeLegacyLocalStorageSnapshot();
    setHydrated(true);
    return subscribeAuthClear(() => {
      authGenerationRef.current += 1;
      verifiedAccountKeyRef.current = '';
      folderPageCursorRef.current.clear();
      searchCursorRef.current = null;
      setSearchPage(null);
      setCurrentUser(null);
      setEmails([]);
      setEmailTotal(0);
      setHasMoreEmails(false);
      knownEmailIdsRef.current.clear();
      hasInitializedEmailsRef.current = false;
      void clearAllPrivateClientStorage().finally(() => {
        if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
      });
    });
  }, []);

  const activeOrg = useMemo(() => {
    if (currentUser) {
      const userOrg = organizations.find((o) => o.id === currentUser.orgId);
      if (userOrg) return userOrg;
    }
    return organizations.find((o) => o.id === activeOrgId) || organizations[0];
  }, [organizations, activeOrgId, currentUser]);

  const orgDomains = useMemo(
    () => domains.filter((d) => d.org_id === activeOrg.id),
    [domains, activeOrg.id]
  );

  const orgMailboxes = useMemo(
    () => mailboxes.filter((m) => m.org_id === activeOrg.id),
    [mailboxes, activeOrg.id]
  );

  const activeMailbox = useMemo(() => {
    if (currentUser) {
      const userMb = mailboxes.find(
        (m) =>
          m.id === currentUser.userId ||
          m.primary_email.toLowerCase() === currentUser.email.toLowerCase()
      );
      if (userMb) return userMb;
    }
    const found = orgMailboxes.find((m) => m.id === activeMailboxId);
    return found || orgMailboxes[0] || mailboxes[0];
  }, [orgMailboxes, activeMailboxId, mailboxes, currentUser]);

  const orgEmailAliases = useMemo(
    () => emailAliases.filter((a) => a.org_id === activeOrg.id),
    [emailAliases, activeOrg.id]
  );

  const activeMailboxAliases = useMemo(
    () => orgEmailAliases.filter((a) => a.mailbox_id === activeMailbox?.id),
    [orgEmailAliases, activeMailbox?.id]
  );

  const orgGroupAliases = useMemo(
    () => groupAliases.filter((g) => g.org_id === activeOrg.id),
    [groupAliases, activeOrg.id]
  );

  const activeMailboxGroups = useMemo(() => {
    if (!activeMailbox) return [];
    const primaryLower = activeMailbox.primary_email.toLowerCase();
    return orgGroupAliases.filter((g) =>
      g.member_emails.some((m) => m.toLowerCase() === primaryLower)
    );
  }, [orgGroupAliases, activeMailbox]);

  const sharedMailboxes = useMemo<SharedMailboxAccess[]>(() => [], []);

  // Sorted JMAP Identities (PRD 4.1.2: Primary email ALWAYS first, aliases + send-as shared mailboxes below)
  const sortedJmapIdentities = useMemo(() => {
    if (!activeMailbox) return [];
    const base = StalwartAdminService.resolveSortedJmapIdentities(
      activeMailbox,
      activeMailboxAliases
    );
    const existingEmails = new Set(base.map((i) => i.email.toLowerCase()));
    const sharedIds: JmapIdentity[] = sharedMailboxes
      .filter(
        (sm) =>
          (sm.accessLevel === 'FULL_ACCESS' || sm.accessLevel === 'SEND_AS') &&
          !existingEmails.has(sm.email.toLowerCase())
      )
      .map((sm) => ({
        id: `shared-${sm.id}`,
        name: sm.displayName,
        email: sm.email,
        isPrimary: false,
        mayDelete: false,
        htmlSignature: '',
        textSignature: '',
      }));
    return [...base, ...sharedIds];
  }, [activeMailbox, activeMailboxAliases, sharedMailboxes]);

  const activeMailboxEmails = useMemo(() => {
    if (isUnifiedInbox) return emails;
    if (!activeMailbox) return [];
    const primaryLower = activeMailbox.primary_email.toLowerCase();
    const aliasSet = new Set(
      activeMailboxAliases.map((a) => a.alias_email.toLowerCase())
    );
    const groupSet = new Set([
      ...activeMailboxGroups.map((g) => g.group_email.toLowerCase()),
      ...sharedMailboxes.map((sm) => sm.email.toLowerCase()),
    ]);

    return emails
      .filter((e) => {
        // Direct mailbox ownership
        if (e.mailboxId === activeMailbox.id) return true;
        // Sent from primary, alias, or group
        const fromLower = (e.from?.email || '').toLowerCase();
        if (fromLower === primaryLower || aliasSet.has(fromLower) || groupSet.has(fromLower)) {
          return true;
        }
        // Exact deliveredTo address matches primary, alias, or group
        const deliveredLower = (e.deliveredTo || '').toLowerCase();
        if (deliveredLower === primaryLower || aliasSet.has(deliveredLower) || groupSet.has(deliveredLower)) {
          return true;
        }
        // Matched in 'to' recipients
        if (
          e.to?.some((t) => {
            const tEmail = (t.email || '').toLowerCase();
            return tEmail === primaryLower || aliasSet.has(tEmail) || groupSet.has(tEmail);
          })
        ) {
          return true;
        }
        // Matched in 'cc' recipients
        if (
          e.cc?.some((c) => {
            const cEmail = (c.email || '').toLowerCase();
            return cEmail === primaryLower || aliasSet.has(cEmail) || groupSet.has(cEmail);
          })
        ) {
          return true;
        }
        return false;
      })
      .sort(
        (a, b) =>
          new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
      );
  }, [emails, activeMailbox, activeMailboxAliases, activeMailboxGroups, sharedMailboxes, isUnifiedInbox]);

  const appendStalwartLog = useCallback((log: StalwartSyncLog) => {
    setStalwartSyncLogs((prev) => [log, ...prev.slice(0, 49)]);
  }, []);

  const setActiveOrgId = useCallback(
    (orgId: string) => {
      setActiveOrgIdState(orgId);
      const firstMb = mailboxes.find((m) => m.org_id === orgId);
      if (firstMb) {
        setActiveMailboxIdState(firstMb.id);
      }
    },
    [mailboxes]
  );

  const setActiveMailboxId = useCallback((mailboxId: string) => {
    setActiveMailboxIdState(mailboxId);
  }, []);

  const updateOrgPolicy = useCallback(
    (
      orgId: string,
      updates: Partial<
        Pick<
          Organization,
          | 'retention_policy'
          | 'monthly_outbound_limit'
          | 'daily_outbound_limit'
          | 'status'
          | 'ses_bounce_rate'
        >
      >
    ) => {
      setOrganizations((prev) =>
        prev.map((o) => (o.id === orgId ? { ...o, ...updates } : o))
      );
    },
    []
  );

  // Domain Operations
  const addDomain = useCallback(
    (domainName: string): Domain => {
      const cleaned = domainName.trim().toLowerCase();
      const newDom: Domain = {
        id: `dom-${Date.now()}`,
        org_id: activeOrg.id,
        domain_name: cleaned,
        catch_all_mailbox_id: null,
        mx_verified: false,
        ses_dkim_tokens: AwsSesDnsService.generateSesDkimTokens(cleaned, false),
        ses_verified: false,
        spf_verified: false,
        status: 'PENDING_DNS',
        created_at: new Date().toISOString(),
      };
      setDomains((prev) => [...prev, newDom]);
      return newDom;
    },
    [activeOrg.id]
  );

  const verifyDomainDns = useCallback((domainId: string) => {
    setDomains((prev) =>
      prev.map((d) =>
        d.id === domainId
          ? {
              ...d,
              mx_verified: true,
              spf_verified: true,
              ses_verified: true,
              ses_dkim_tokens: d.ses_dkim_tokens.map((t) => ({ ...t, verified: true })),
              status: 'ACTIVE',
            }
          : d
      )
    );
  }, []);

  const setDomainCatchAll = useCallback(
    (domainId: string, catchAllMailboxId: string | null) => {
      const targetDomain = domains.find((d) => d.id === domainId);
      if (!targetDomain) return;

      const updatedDomain: Domain = {
        ...targetDomain,
        catch_all_mailbox_id: catchAllMailboxId,
      };

      setDomains((prev) =>
        prev.map((d) => (d.id === domainId ? updatedDomain : d))
      );

      // Sync target mailbox principal in Stalwart (PRD 4.1.4: append "@domain.com" to target mailbox emails array)
      const affectedMailboxId = catchAllMailboxId || targetDomain.catch_all_mailbox_id;
      const mb = mailboxes.find((m) => m.id === affectedMailboxId);
      if (mb) {
        const emailsArr = StalwartAdminService.buildPrincipalEmailsArray(
          mb,
          emailAliases,
          updatedDomain
        );
        appendStalwartLog({
          id: `sync-${Date.now()}`,
          org_id: activeOrg.id,
          timestamp: new Date().toISOString(),
          method: 'PATCH',
          endpoint: `/api/principal/${encodeURIComponent(mb.primary_email)}`,
          principal_name: mb.primary_email,
          payload: [{ action: 'set', field: 'emails', value: emailsArr }],
          status_code: 200,
          summary: catchAllMailboxId
            ? `Enabled Catch-All @${targetDomain.domain_name} -> ${mb.primary_email} (emails: [${emailsArr.join(', ')}])`
            : `Disabled Catch-All @${targetDomain.domain_name} on ${mb.primary_email}`,
        });
      }
    },
    [domains, mailboxes, emailAliases, activeOrg.id, appendStalwartLog]
  );

  // Mailbox & 1-to-1 Alias Operations
  const createMailbox = useCallback(
    (input: {
      primary_email: string;
      display_name: string;
      role: MailboxRole;
      department_group: string;
      domain_id: string;
      quota_bytes?: number;
      aliases?: string[];
    }): Mailbox => {
      const cleanEmail = input.primary_email.trim().toLowerCase();
      const newMb: Mailbox = {
        id: `mb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        org_id: activeOrg.id,
        domain_id: input.domain_id,
        primary_email: cleanEmail,
        display_name: input.display_name.trim(),
        role: input.role,
        department_group: input.department_group.trim() || 'General',
        quota_bytes: input.quota_bytes || 536870912,
        used_bytes: 12582912,
        is_active: true,
        created_at: new Date().toISOString(),
      };

      const createdAliases: EmailAlias[] = (input.aliases || [])
        .map((a) => a.trim().toLowerCase())
        .filter((a) => a && a.includes('@') && a !== cleanEmail)
        .map((aliasAddr, idx) => ({
          id: `alias-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          org_id: activeOrg.id,
          domain_id: input.domain_id,
          mailbox_id: newMb.id,
          alias_email: aliasAddr,
          display_name: `${newMb.display_name} (${aliasAddr.split('@')[0]})`,
          can_send_as: true,
          created_at: new Date().toISOString(),
        }));

      setMailboxes((prev) => [...prev, newMb]);
      if (createdAliases.length > 0) {
        setEmailAliases((prev) => [...prev, ...createdAliases]);
      }

      const dom = domains.find((d) => d.id === input.domain_id);
      const emailsArr = StalwartAdminService.buildPrincipalEmailsArray(
        newMb,
        createdAliases,
        dom
      );

      appendStalwartLog({
        id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        org_id: activeOrg.id,
        timestamp: new Date().toISOString(),
        method: 'POST',
        endpoint: '/api/principal',
        principal_name: newMb.primary_email,
        payload: {
          type: 'individual',
          name: newMb.primary_email,
          description: `${newMb.display_name} (${newMb.role})`,
          emails: emailsArr,
          quota: newMb.quota_bytes,
        },
        status_code: 201,
        summary: `Created individual principal ${newMb.primary_email} with ${createdAliases.length} alias(es)`,
      });

      return newMb;
    },
    [activeOrg.id, domains, appendStalwartLog]
  );

  const toggleMailboxActive = useCallback((mailboxId: string) => {
    setMailboxes((prev) =>
      prev.map((m) => (m.id === mailboxId ? { ...m, is_active: !m.is_active } : m))
    );
  }, []);

  const bulkImportCsvMailboxes = useCallback(
    (
      rows: {
        name: string;
        primary_email: string;
        role: MailboxRole;
        department: string;
        aliases: string[];
        temp_password?: string;
      }[]
    ) => {
      const defaultDomain = orgDomains[0] || domains[0];
      let importedMailboxes = 0;
      let importedAliases = 0;

      rows.forEach((row) => {
        if (!row.primary_email || !row.name) return;
        const mb = createMailbox({
          primary_email: row.primary_email,
          display_name: row.name,
          role: row.role || 'MEMBER',
          department_group: row.department || 'General',
          domain_id: defaultDomain.id,
          aliases: row.aliases,
        });
        if (mb) {
          importedMailboxes += 1;
          importedAliases += row.aliases.filter(Boolean).length;
        }
      });

      return { importedMailboxes, importedAliases };
    },
    [orgDomains, domains, createMailbox]
  );

  const addEmailAlias = useCallback(
    (input: {
      mailbox_id: string;
      alias_email: string;
      display_name: string;
      can_send_as?: boolean;
    }): EmailAlias => {
      const targetMb =
        mailboxes.find((m) => m.id === input.mailbox_id) || activeMailbox;
      const cleanAlias = input.alias_email.trim().toLowerCase();

      const newAlias: EmailAlias = {
        id: `alias-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        org_id: activeOrg.id,
        domain_id: targetMb.domain_id,
        mailbox_id: targetMb.id,
        alias_email: cleanAlias,
        display_name: input.display_name.trim() || targetMb.display_name,
        can_send_as: input.can_send_as !== false,
        created_at: new Date().toISOString(),
      };

      const nextAliases = [...emailAliases, newAlias];
      setEmailAliases(nextAliases);

      const dom = domains.find((d) => d.id === targetMb.domain_id);
      const emailsArr = StalwartAdminService.buildPrincipalEmailsArray(
        targetMb,
        nextAliases,
        dom
      );

      appendStalwartLog({
        id: `sync-${Date.now()}`,
        org_id: activeOrg.id,
        timestamp: new Date().toISOString(),
        method: 'PATCH',
        endpoint: `/api/principal/${encodeURIComponent(targetMb.primary_email)}`,
        principal_name: targetMb.primary_email,
        payload: [{ action: 'set', field: 'emails', value: emailsArr }],
        status_code: 200,
        summary: `Attached 1-to-1 alias ${cleanAlias} -> ${targetMb.primary_email} (Send-As: ${newAlias.can_send_as})`,
      });

      return newAlias;
    },
    [mailboxes, activeMailbox, activeOrg.id, emailAliases, domains, appendStalwartLog]
  );

  const toggleAliasSendAs = useCallback((aliasId: string) => {
    setEmailAliases((prev) =>
      prev.map((a) =>
        a.id === aliasId ? { ...a, can_send_as: !a.can_send_as } : a
      )
    );
  }, []);

  const deleteEmailAlias = useCallback(
    (aliasId: string) => {
      const target = emailAliases.find((a) => a.id === aliasId);
      const nextAliases = emailAliases.filter((a) => a.id !== aliasId);
      setEmailAliases(nextAliases);

      if (target) {
        const mb = mailboxes.find((m) => m.id === target.mailbox_id);
        if (mb) {
          const dom = domains.find((d) => d.id === mb.domain_id);
          const emailsArr = StalwartAdminService.buildPrincipalEmailsArray(
            mb,
            nextAliases,
            dom
          );
          appendStalwartLog({
            id: `sync-${Date.now()}`,
            org_id: activeOrg.id,
            timestamp: new Date().toISOString(),
            method: 'PATCH',
            endpoint: `/api/principal/${encodeURIComponent(mb.primary_email)}`,
            principal_name: mb.primary_email,
            payload: [{ action: 'set', field: 'emails', value: emailsArr }],
            status_code: 200,
            summary: `Removed alias ${target.alias_email} from ${mb.primary_email}`,
          });
        }
      }
    },
    [emailAliases, mailboxes, domains, activeOrg.id, appendStalwartLog]
  );

  const updateIdentityProfile = useCallback(
    async (input: {
      identityId: string;
      email?: string;
      isPrimary: boolean;
      aliasId?: string;
      displayName: string;
      signatureHtml: string;
    }) => {
      const cleanName = input.displayName.trim();
      const matchedAlias = input.aliasId
        ? emailAliases.find((a) => a.id === input.aliasId)
        : undefined;
      const targetEmail = (
        input.email ||
        matchedAlias?.alias_email ||
        activeMailbox?.primary_email ||
        currentUser?.email ||
        ''
      )
        .trim()
        .toLowerCase();

      if (targetEmail) {
        try {
          const res = await fetchMailbox('/api/mail/settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              identityOverride: {
                email: targetEmail,
                name: cleanName,
                htmlSignature: input.signatureHtml,
              },
            }),
          });
          if (!res.ok) {
            throw new Error('Failed to save identity profile on server');
          }
        } catch (err) {
          console.warn('[updateIdentityProfile] Server sync failed:', err);
          throw err;
        }
      }

      if (targetEmail === currentUser?.email.toLowerCase()) {
        setMailboxes(previous => previous.map(mailbox =>
          mailbox.primary_email.toLowerCase() === targetEmail
            ? { ...mailbox, display_name: cleanName || mailbox.display_name, signature_html: input.signatureHtml }
            : mailbox
        ));
      }
      if (input.aliasId) {
        setEmailAliases(previous => previous.map(alias => alias.id === input.aliasId
          ? { ...alias, display_name: cleanName || alias.display_name, signature_html: input.signatureHtml }
          : alias));
      }

      if (activeOrg && activeMailbox) {
        appendStalwartLog({
          id: `sync-${Date.now()}`,
          org_id: activeOrg.id,
          timestamp: new Date().toISOString(),
          method: 'JMAP',
          endpoint: '/jmap (Identity/set)',
          principal_name: activeMailbox.primary_email,
          payload: {
            using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:submission'],
            methodCalls: [
              [
                'Identity/set',
                {
                  accountId: activeMailbox.id,
                  update: {
                    [input.identityId]: {
                      name: cleanName,
                      htmlSignature: input.signatureHtml,
                    },
                  },
                },
                'idSet0',
              ],
            ],
          },
          status_code: 200,
          summary: `Updated JMAP Identity "${cleanName}" signature & sender profile via Identity/set`,
        });
      }
    },
    [fetchMailbox, activeMailbox, activeOrg, currentUser, emailAliases, appendStalwartLog]
  );

  // 1-to-Many Group Aliases (Distribution Lists)
  const createGroupAlias = useCallback(
    (input: {
      domain_id: string;
      group_email: string;
      name: string;
      description?: string;
      member_emails: string[];
    }): GroupAlias => {
      const cleanGroupEmail = input.group_email.trim().toLowerCase();
      const newGroup: GroupAlias = {
        id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        org_id: activeOrg.id,
        domain_id: input.domain_id,
        group_email: cleanGroupEmail,
        name: input.name.trim(),
        description: input.description?.trim() || '1-to-Many Department Distribution List',
        member_emails: Array.from(
          new Set(input.member_emails.map((m) => m.trim().toLowerCase()).filter(Boolean))
        ),
        created_at: new Date().toISOString(),
      };

      setGroupAliases((prev) => [...prev, newGroup]);

      appendStalwartLog({
        id: `sync-${Date.now()}`,
        org_id: activeOrg.id,
        timestamp: new Date().toISOString(),
        method: 'POST',
        endpoint: '/api/principal',
        principal_name: newGroup.group_email,
        payload: {
          type: 'list',
          name: newGroup.group_email,
          description: newGroup.name,
          emails: [newGroup.group_email],
          members: newGroup.member_emails,
        },
        status_code: 201,
        summary: `Provisioned 1-to-Many group list ${newGroup.group_email} (${newGroup.member_emails.length} members)`,
      });

      return newGroup;
    },
    [activeOrg.id, appendStalwartLog]
  );

  const updateGroupMembers = useCallback(
    (groupId: string, memberEmails: string[]) => {
      const cleaned = Array.from(
        new Set(memberEmails.map((m) => m.trim().toLowerCase()).filter(Boolean))
      );
      const target = groupAliases.find((g) => g.id === groupId);

      setGroupAliases((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, member_emails: cleaned } : g))
      );

      if (target) {
        appendStalwartLog({
          id: `sync-${Date.now()}`,
          org_id: activeOrg.id,
          timestamp: new Date().toISOString(),
          method: 'PATCH',
          endpoint: `/api/principal/${encodeURIComponent(target.group_email)}`,
          principal_name: target.group_email,
          payload: [{ action: 'set', field: 'members', value: cleaned }],
          status_code: 200,
          summary: `Updated group list ${target.group_email} members (${cleaned.length} recipients)`,
        });
      }
    },
    [groupAliases, activeOrg.id, appendStalwartLog]
  );

  const deleteGroupAlias = useCallback(
    (groupId: string) => {
      const target = groupAliases.find((g) => g.id === groupId);
      setGroupAliases((prev) => prev.filter((g) => g.id !== groupId));
      if (target) {
        appendStalwartLog({
          id: `sync-${Date.now()}`,
          org_id: activeOrg.id,
          timestamp: new Date().toISOString(),
          method: 'DELETE',
          endpoint: `/api/principal/${encodeURIComponent(target.group_email)}`,
          principal_name: target.group_email,
          payload: null,
          status_code: 200,
          summary: `Removed 1-to-Many distribution list ${target.group_email}`,
        });
      }
    },
    [groupAliases, activeOrg.id, appendStalwartLog]
  );

  // JMAP Email Optimistic Actions with Pending State Protection & Targeted Rollback
  const toggleEmailRead = useCallback(
    async (emailId: string, forceRead?: boolean) => {
      const currentEmail = emails.find((e) => e.id === emailId);
      const prevUnread = currentEmail?.isUnread ?? false;
      const targetUnread =
        forceRead !== undefined ? !forceRead : !prevUnread;

      setEmails((prev) =>
        prev.map((e) => (e.id === emailId ? { ...e, isUnread: targetUnread } : e))
      );

      const existing = pendingMutationsRef.current.get(emailId) || { timestamp: Date.now() };
      pendingMutationsRef.current.set(emailId, {
        ...existing,
        isUnread: targetUnread,
        timestamp: Date.now(),
      });

      try {
        const res = await fetchMailbox('/api/mail/emails', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ emailId, action: targetUnread ? 'unread' : 'read' }),
        });
        if (!res.ok) {
          throw new Error(`Read state update failed (${res.status})`);
        }
      } catch (err) {
        console.warn('[toggleEmailRead] Error:', err);
        pendingMutationsRef.current.delete(emailId);
        setEmails((prev) =>
          prev.map((e) => (e.id === emailId ? { ...e, isUnread: prevUnread } : e))
        );
        toast({
          variant: 'destructive',
          title: 'Could not update read state',
          description: 'Your change was reverted. Please try again.',
        });
      } finally {
        fetchLiveEmails();
      }
    },
    [fetchMailbox, emails, fetchLiveEmails]
  );

  const undoLastAction = useCallback(async () => {
    const undo = undoStackRef.current;
    if (!undo) return;
    dismissUndo();
    const isCurrentSession = () => authGenerationRef.current === undo.generation;
    if (!isCurrentSession()) return;

    type MailPatch = Partial<Pick<JmapEmail, 'isFlagged' | 'isUnread' | 'folder' | 'snoozedUntil'>>;
    type Reversal = {
      action: typeof undo.action;
      folder?: JmapFolderRole;
      until?: string;
      patch: MailPatch;
      ids: string[];
    };
    const groups = new Map<string, Reversal>();
    for (const id of undo.ids) {
      const prev = undo.prevValues.get(id);
      if (!prev) continue;

      let reversal: Omit<Reversal, 'ids'>;
      if (undo.action === 'move') {
        const until = prev.folder === 'snoozed' && prev.snoozedUntil
          && Date.parse(prev.snoozedUntil) > Date.now() ? prev.snoozedUntil : undefined;
        const folder = prev.folder === 'snoozed' && !until ? 'inbox' : prev.folder;
        reversal = { action: 'move', folder, until, patch: { folder, snoozedUntil: until ?? null } };
      } else if (undo.action === 'star' || undo.action === 'unstar') {
        if (prev.isFlagged === (undo.action === 'star')) continue;
        reversal = { action: prev.isFlagged ? 'star' : 'unstar', patch: { isFlagged: prev.isFlagged } };
      } else {
        if (prev.isUnread === (undo.action === 'unread')) continue;
        reversal = { action: prev.isUnread ? 'unread' : 'read', patch: { isUnread: prev.isUnread } };
      }

      const key = JSON.stringify([reversal.action, reversal.folder, reversal.until]);
      const group = groups.get(key);
      if (group) group.ids.push(id);
      else groups.set(key, { ...reversal, ids: [id] });
    }
    if (!groups.size) return;

    const restored = new Map<string, MailPatch>();
    let failed = false;
    for (const { ids, action, folder, until, patch } of groups.values()) {
      for (let offset = 0; offset < ids.length; offset += 250) {
        if (!isCurrentSession()) return;
        const emailIds = ids.slice(offset, offset + 250);
        try {
          const response = await fetchMailbox('/api/mail/emails', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ emailIds, action, folder, until }),
          });
          const data = await response.json().catch(() => ({}));
          const confirmed = new Set(Array.isArray(data.updatedIds) ? data.updatedIds : []);
          for (const id of emailIds) {
            if (confirmed.has(id)) restored.set(id, patch);
            else failed = true;
          }
          if (!response.ok) failed = true;
        } catch {
          failed = true;
        }
      }
    }
    if (!isCurrentSession()) return;

    if (restored.size) {
      const timestamp = Date.now();
      for (const [id, patch] of restored) {
        pendingMutationsRef.current.set(id, {
          ...pendingMutationsRef.current.get(id),
          ...patch,
          timestamp,
        });
      }
      setEmails(previous => previous.map(email => {
        const patch = restored.get(email.id);
        return patch ? { ...email, ...patch } : email;
      }));
      void clearCachedEmails();
      folderPageCursorRef.current.clear();
      loadedFoldersRef.current.clear();
    }
    void fetchLiveEmails();
    if (failed) {
      toast({
        variant: 'destructive',
        title: restored.size ? 'Some messages could not be undone' : 'Undo failed',
        description: 'The mailbox is being refreshed.',
      });
    } else {
      toast({ title: 'Undone', description: 'Change reverted.' });
    }
  }, [dismissUndo, fetchMailbox, fetchLiveEmails]);

  const applyMailboxUpdate = useCallback(async (
    ids: string[],
    action: 'move' | 'destroy' | 'star' | 'unstar' | 'read' | 'unread',
    folder?: JmapFolderRole,
    until?: string,
  ) => {
    if (!ids.length) return false;
    const user = currentUserRef.current;
    const generation = authGenerationRef.current;
    const matchesUser = () => authGenerationRef.current === generation && currentUserRef.current?.email === user?.email
      && currentUserRef.current?.orgId === user?.orgId;

    // Dismiss any pending undo before starting a new action
    dismissUndo();

    // Capture previous state for undo — store full email objects for complete rollback
    const prevValues = new Map<string, JmapEmail>();
    for (const id of ids) {
      const email = emails.find((e) => e.id === id);
      if (email) {
        prevValues.set(id, email);
      }
    }

    // Apply optimistic updates immediately
    setEmails((previous) => previous.flatMap((item) => {
      if (!prevValues.has(item.id)) return [item];
      if (action === 'destroy') return [];
      return [{
        ...item,
        ...(folder ? { folder, snoozedUntil: until || null } : {}),
        ...(action === 'star' || action === 'unstar' ? { isFlagged: action === 'star' } : {}),
        ...(action === 'read' || action === 'unread' ? { isUnread: action === 'unread' } : {}),
      }];
    }));

    const updated = new Set<string>();
    let uncertain = false;
    try {
      for (let i = 0; i < ids.length; i += 250) {
        if (!matchesUser()) return false;
        const emailIds = ids.slice(i, i + 250);
        const res = await fetchMailbox('/api/mail/emails', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ emailIds, action, folder, until }),
        });
        const data = await res.json().catch(() => ({}));
        if (!matchesUser()) return false;

        const confirmedIds = new Set(Array.isArray(data.updatedIds) ? data.updatedIds : []);
        for (const id of emailIds) {
          if (confirmedIds.has(id)) updated.add(id);
        }
        if (!res.ok || !confirmedIds.size) uncertain = true;
      }
    } catch (error) {
      console.warn('[mailbox update]', error);
      uncertain = true;
    }
    if (!matchesUser()) return false;

    const rejected = [...prevValues].filter(([id]) => !updated.has(id));
    if (rejected.length) {
      setEmails(previous => {
        const byId = new Map(previous.map(email => [email.id, email]));
        for (const [id, email] of rejected) byId.set(id, email);
        return [...byId.values()];
      });
    }

    const complete = updated.size === ids.length;
    if (updated.size) {
      const timestamp = Date.now();
      for (const id of updated) {
        pendingMutationsRef.current.set(id, {
          ...pendingMutationsRef.current.get(id),
          ...(action === 'destroy' ? { destroyed: true } : {}),
          ...(folder ? { folder } : {}),
          ...(action === 'star' || action === 'unstar' ? { isFlagged: action === 'star' } : {}),
          ...(action === 'read' || action === 'unread' ? { isUnread: action === 'unread' } : {}),
          timestamp,
        });
      }
      void clearCachedEmails();
      folderPageCursorRef.current.clear();
      loadedFoldersRef.current.clear();
    }

    if (updated.size && action !== 'destroy') {
      const undoIds = [...updated].filter(id => {
        const previous = prevValues.get(id);
        if (!previous) return false;
        if (action === 'star' || action === 'unstar') return previous.isFlagged !== (action === 'star');
        if (action === 'read' || action === 'unread') return previous.isUnread !== (action === 'unread');
        return previous.folder !== folder || (previous.snoozedUntil ?? null) !== (until ?? null);
      });
      const undo = { ids: undoIds, prevValues, action, generation };
      if (undoIds.length) {
        dismissUndo();
        undoStackRef.current = undo;
      }

      const moveTitles: Partial<Record<JmapFolderRole, string>> = {
        archive: 'Archived', inbox: 'Moved to Inbox', spam: 'Reported as spam',
        trash: 'Moved to Trash', snoozed: 'Snoozed',
      };
      const titles = { star: 'Starred', unstar: 'Stars removed', read: 'Marked as read', unread: 'Marked as unread' };
      const title = action === 'move' ? (folder && moveTitles[folder]) || 'Moved' : titles[action];
      const notice = toast({
        title: complete ? title : 'Some messages could not be updated',
        variant: complete ? 'default' : 'destructive',
        description: complete && until
          ? new Date(until).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
          : `${updated.size} of ${ids.length} messages updated`,
        mailMotion: complete
          ? folder === 'archive' || folder === 'trash' ? folder
            : action === 'star' || action === 'unstar' ? 'star' : undefined
          : undefined,
        duration: undoIds.length ? 4000 : undefined,
        action: undoIds.length ? (
          <ToastAction altText="Undo mailbox change" onClick={() => {
            if (undoStackRef.current === undo) void undoLastAction();
          }}>
            Undo
          </ToastAction>
        ) : undefined,
      });
      if (undoIds.length) {
        undoDismissRef.current = setTimeout(() => {
          if (undoStackRef.current === undo) dismissUndo();
          notice.dismiss();
        }, 4000);
      }
    } else if (!complete) {
      toast({
        variant: 'destructive',
        title: updated.size ? 'Some messages could not be deleted' : action === 'destroy'
          ? 'Could not delete messages' : until ? 'Could not snooze messages' : 'Could not update messages',
        description: 'Try again.',
      });
    }

    if (updated.size || uncertain) void fetchLiveEmails();
    return complete;
  }, [fetchMailbox, fetchLiveEmails, emails, dismissUndo, undoLastAction]);

  const permanentlyDeleteEmails = useCallback(
    (emailIds: string[]) => applyMailboxUpdate(emailIds, 'destroy'),
    [applyMailboxUpdate],
  );

  const moveEmailToFolder = useCallback((emailId: string, folder: JmapFolderRole) => {
    if (folder === 'trash' && emails.find((item) => item.id === emailId)?.folder === 'drafts') {
      return permanentlyDeleteEmails([emailId]);
    }
    return applyMailboxUpdate([emailId], 'move', folder);
  }, [applyMailboxUpdate, emails, permanentlyDeleteEmails]);

  const toggleEmailStar = useCallback((emailId: string, forceStarred?: boolean) => {
    const starred = forceStarred ?? !emails.find((item) => item.id === emailId)?.isFlagged;
    return applyMailboxUpdate([emailId], starred ? 'star' : 'unstar');
  }, [applyMailboxUpdate, emails]);

  const batchSnoozeEmails = useCallback((ids: string[], until: Date | string) => (
    applyMailboxUpdate(ids, 'move', 'snoozed', typeof until === 'string' ? until : until.toISOString())
  ), [applyMailboxUpdate]);
  const snoozeEmail = useCallback((id: string, until: Date | string) => batchSnoozeEmails([id], until), [batchSnoozeEmails]);
  const unsnoozeEmails = useCallback((ids: string[]) => applyMailboxUpdate(ids, 'move', 'inbox'), [applyMailboxUpdate]);

  const batchActionEmails = useCallback(async (
    ids: string[],
    action: 'archive' | 'delete' | 'read' | 'unread' | 'star' | 'unstar' | 'spam' | 'inbox' | 'destroy',
  ) => {
    if (action === 'delete') {
      const drafts = new Set(emails.filter((item) => item.folder === 'drafts').map((item) => item.id));
      const draftIds = ids.filter((id) => drafts.has(id));
      const messageIds = ids.filter((id) => !drafts.has(id));
      const deleted = !draftIds.length || await permanentlyDeleteEmails(draftIds);
      const moved = !messageIds.length || await applyMailboxUpdate(messageIds, 'move', 'trash');
      return deleted && moved;
    }
    if (action === 'archive' || action === 'spam' || action === 'inbox') return applyMailboxUpdate(ids, 'move', action);
    return applyMailboxUpdate(ids, action);
  }, [applyMailboxUpdate, emails, permanentlyDeleteEmails]);

  // Outbound Email Submission via Quota & Alias Verification Proxy + Stalwart JMAP Submission
  const sendOutboundEmail = useCallback(
    async (input: {
      fromIdentityId: string;
      to: string[];
      cc?: string[];
      bcc?: string[];
      subject: string;
      bodyText: string;
      bodyHtml?: string;
      quotedText?: string;
      inReplyTo?: string[];
      references?: string[];
      threadId?: string | null;
      attachments?: JmapAttachment[];
      draftId?: string | null;
      requestReadReceipt?: boolean;
      submissionId?: string;
    }): Promise<{
      ok: boolean;
      smtpMessage: string;
      deliveryState?: 'delivered' | 'queued' | 'partial' | 'failed';
      failedRecipients?: Array<{ email: string; smtpReply?: string }>;
    }> => {
      const selectedIdentity =
        sortedJmapIdentities.find((id) => id.id === input.fromIdentityId) ||
        sortedJmapIdentities[0] || {
          id: 'id-primary',
          name: currentUser?.email?.split('@')[0] || activeMailbox.display_name,
          email: currentUser?.email || activeMailbox.primary_email,
          isPrimary: true,
          htmlSignature: '',
        };

      const relayResult = OutboundQuotaProxyService.verifyAndRelayOutbound({
        org: activeOrg,
        mailbox: activeMailbox,
        aliases: [
          ...activeMailboxAliases,
          ...sharedMailboxes.filter(mailbox => mailbox.accessLevel === 'SEND_AS' || mailbox.accessLevel === 'FULL_ACCESS')
            .map(mailbox => ({
              id: mailbox.id, org_id: activeOrg.id, domain_id: activeMailbox.domain_id,
              mailbox_id: activeMailbox.id, alias_email: mailbox.email,
              display_name: mailbox.displayName, can_send_as: true, created_at: '',
            })),
        ],
        fromEmail: selectedIdentity.email,
        fromDisplayName: selectedIdentity.name,
        toEmails: input.to,
        ccEmails: input.cc,
        bccEmails: input.bcc,
        subject: input.subject || '(No Subject)',
      });

      setDeliveryLogs((prev) => [relayResult.deliveryLog, ...prev.slice(0, 49)]);

      if (!relayResult.allowed) {
        return {
          ok: false,
          smtpMessage: relayResult.smtpMessage,
        };
      }

      const { bodyText: fullPlainText, bodyHtml: composedBodyHtml } = buildOutboundMessageBody({
        bodyText: input.bodyText, bodyHtml: input.bodyHtml, quotedText: input.quotedText,
        signatureHtml: selectedIdentity.htmlSignature,
      });
      const cleanBodyText = input.bodyText.trimEnd();

      let serverEmailId = `msg-sent-${Date.now()}`;
      let serverThreadId = input.threadId || `thr-sent-${Date.now()}`;
      let serverSmtpMessage = relayResult.smtpMessage;
      let serverDeliveryState: 'delivered' | 'queued' | 'partial' | 'failed' | undefined = undefined;
      let serverFailedRecipients: Array<{ email: string; smtpReply?: string }> | undefined = undefined;

      const targetDraftId = input.draftId || composeState.draftId;

      // Transmit message through Stalwart JMAP Submission when authenticated
      if (currentUser) {
        try {
          const res = await fetchMailbox('/api/mail/emails', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fromEmail: selectedIdentity.email,
              fromName: selectedIdentity.name,
              to: input.to,
              cc: input.cc || [],
              bcc: input.bcc || [],
              subject: input.subject || '(No Subject)',
              bodyText: fullPlainText,
              bodyHtml: composedBodyHtml,
              inReplyTo: input.inReplyTo || [],
              references: input.references || [],
              attachments: input.attachments || [],
              requestReadReceipt: Boolean(input.requestReadReceipt),
              draftId: targetDraftId || undefined,
              ...(input.submissionId ? { submissionId: input.submissionId } : {}),
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) {
            return {
              ok: false,
              smtpMessage: sanitizeUserError(
                data.error,
                'Unable to send message right now. Please try again.'
              ),
              deliveryState: data.deliveryState,
              failedRecipients: data.failedRecipients,
            };
          }
          if (data.emailId) serverEmailId = data.emailId;
          if (data.threadId) serverThreadId = data.threadId;
          if (data.smtpMessage) serverSmtpMessage = data.smtpMessage;
          serverDeliveryState = data.deliveryState;
          serverFailedRecipients = data.failedRecipients;

          // Clear draftId & remove draft from local list now that message was submitted
          if (targetDraftId) {
            setEmails((prev) => prev.filter((e) => e.id !== targetDraftId));
          }
          if (composeState.draftId || targetDraftId) {
            setComposeState((prev) => ({ ...prev, draftId: null }));
          }
        } catch (err: any) {
          return {
            ok: false,
            smtpMessage: sanitizeUserError(
              err,
              'Unable to reach mail service. Please check your connection and try again.'
            ),
          };
        }
      } else if (targetDraftId) {
        setEmails((prev) => prev.filter((e) => e.id !== targetDraftId));
      }

      // Update Redis-mirrored daily & monthly outbound quota counters on the org
      setOrganizations((prev) =>
        prev.map((o) =>
          o.id === activeOrg.id
            ? {
                ...o,
                daily_sent_count: relayResult.updatedDailySent,
                monthly_sent_count: relayResult.updatedMonthlySent,
              }
            : o
        )
      );

      const newSentMessage: JmapEmail = {
        id: serverEmailId,
        threadId: serverThreadId,
        mailboxId: activeMailbox.id,
        orgId: activeOrg.id,
        folder: 'sent',
        from: {
          name: selectedIdentity.name,
          email: selectedIdentity.email,
        },
        to: input.to.map((addr) => ({ name: addr.split('@')[0], email: addr })),
        cc: (input.cc || []).map((addr) => ({ name: addr.split('@')[0], email: addr })),
        bcc: (input.bcc || []).map((addr) => ({ name: addr.split('@')[0], email: addr })),
        deliveredTo: !selectedIdentity.isPrimary ? selectedIdentity.email : '',
        aliasBadge: !selectedIdentity.isPrimary
          ? {
              type: 'ALIAS_1TO1',
              address: selectedIdentity.email,
              label: `sent-as: ${selectedIdentity.email.split('@')[0]}@`,
            }
          : null,
        subject: input.subject || '(No Subject)',
        snippet: cleanBodyText.slice(0, 140),
        bodyText: fullPlainText,
        bodyHtml: composedBodyHtml,
        receivedAt: new Date().toISOString(),
        isUnread: false,
        isFlagged: false,
        hasAttachment: Boolean(input.attachments && input.attachments.length > 0),
        attachments: input.attachments || [],
        sizeBytes: 18400 + (input.attachments || []).reduce((s, a) => s + a.size, 0),
        headers: {
          messageId: `<${Date.now()}.${selectedIdentity.email}>`,
          ...(input.inReplyTo?.length ? { inReplyTo: input.inReplyTo } : {}),
          ...(input.references?.length ? { references: input.references } : {}),
          sesConfigurationSet: relayResult.sesConfigurationSet,
          dkimResult: 'PASS',
          spfResult: 'PASS',
        },
      };

      setEmails((prev) => {
        const filtered = prev.filter((e) => e.id !== newSentMessage.id);
        return [newSentMessage, ...filtered];
      });

      if (currentUser) {
        void clearCachedEmails();
        folderPageCursorRef.current.clear();
        loadedFoldersRef.current.clear();
        fetchLiveEmails();
      }

      // If recipient is an internal alias, group list, plus-address, or catch-all in our org, also deliver inbound copy!
      [...input.to, ...(input.cc || []), ...(input.bcc || [])].forEach((recipientRaw) => {
        const recipient = recipientRaw.trim().toLowerCase();
        // Check if recipient is a 1-to-Many group list
        const matchedGroup = orgGroupAliases.find(
          (g) => g.group_email.toLowerCase() === recipient
        );
        if (matchedGroup) {
          matchedGroup.member_emails.forEach((memberEmail) => {
            const targetMb = orgMailboxes.find(
              (m) => m.primary_email.toLowerCase() === memberEmail.toLowerCase()
            );
            if (targetMb) {
              const fanoutMsg: JmapEmail = {
                ...newSentMessage,
                id: `msg-fanout-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                mailboxId: targetMb.id,
                folder: 'inbox',
                isUnread: true,
                deliveredTo: matchedGroup.group_email,
                aliasBadge: {
                  type: 'GROUP_LIST',
                  address: matchedGroup.group_email,
                  label: `list: ${matchedGroup.group_email.split('@')[0]}@`,
                },
              };
              setEmails((prev) => [fanoutMsg, ...prev]);
            }
          });
        }
      });

      return {
        ok: true,
        smtpMessage: serverSmtpMessage,
        deliveryState: serverDeliveryState,
        ...(serverFailedRecipients ? { failedRecipients: serverFailedRecipients } : {}),
      };
    },
    [
      fetchMailbox,
      composeState.draftId,
      sharedMailboxes,
      sortedJmapIdentities,
      currentUser,
      activeOrg,
      activeMailbox,
      activeMailboxAliases,
      orgGroupAliases,
      orgMailboxes,
      fetchLiveEmails,
    ]
  );

  // Inbound Routing Simulator (tests 1-to-1 Alias, 1-to-Many Group List, +tag Subaddressing, and Domain Catch-All!)
  const simulateInboundEmail = useCallback(
    (input: {
      fromName: string;
      fromEmail: string;
      toRecipient: string;
      subject: string;
      bodyText: string;
    }) => {
      const recipient = input.toRecipient.trim().toLowerCase();
      const [localPart, domainPart] = recipient.split('@');
      if (!localPart || !domainPart) {
        return { ok: false, routedDescription: 'Invalid recipient email address format.' };
      }

      const baseLocal = localPart.split('+')[0];
      const hasPlusTag = localPart.includes('+');
      const baseAddress = `${baseLocal}@${domainPart}`;

      // 1. Check 1-to-Many Group List
      const matchedGroup = orgGroupAliases.find(
        (g) => g.group_email.toLowerCase() === baseAddress
      );
      if (matchedGroup) {
        const deliveredMailboxes: string[] = [];
        matchedGroup.member_emails.forEach((memberEmail) => {
          const mb = orgMailboxes.find(
            (m) => m.primary_email.toLowerCase() === memberEmail.toLowerCase()
          );
          if (mb) {
            deliveredMailboxes.push(mb.primary_email);
            const msg: JmapEmail = {
              id: `msg-in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              threadId: `thr-in-${Date.now()}`,
              mailboxId: mb.id,
              orgId: activeOrg.id,
              folder: 'inbox',
              from: { name: input.fromName || 'External Sender', email: input.fromEmail },
              to: [{ name: matchedGroup.name, email: recipient }],
              deliveredTo: recipient,
              aliasBadge: {
                type: 'GROUP_LIST',
                address: matchedGroup.group_email,
                label: `list: ${matchedGroup.group_email.split('@')[0]}@`,
              },
              subject: input.subject,
              snippet: input.bodyText.slice(0, 140),
              bodyText: input.bodyText,
              bodyHtml: `<p>${input.bodyText.replace(/\n/g, '<br/>')}</p>`,
              receivedAt: new Date().toISOString(),
              isUnread: true,
              isFlagged: false,
              hasAttachment: false,
              attachments: [],
              sizeBytes: 22400,
              headers: {
                messageId: `<${Date.now()}@inbound.revlet.me>`,
                dkimResult: 'PASS',
                spfResult: 'PASS',
              },
            };
            setEmails((prev) => [msg, ...prev]);
          }
        });

        return {
          ok: true,
          routedDescription: `1-to-Many Group Fan-Out (${matchedGroup.group_email}) delivered copies to ${deliveredMailboxes.length} member mailbox(es): ${deliveredMailboxes.join(', ')}`,
        };
      }

      // 2. Check 1-to-1 Alias
      const matchedAlias = orgEmailAliases.find(
        (a) => a.alias_email.toLowerCase() === baseAddress
      );
      if (matchedAlias) {
        const targetMb = orgMailboxes.find((m) => m.id === matchedAlias.mailbox_id);
        if (targetMb) {
          const msg: JmapEmail = {
            id: `msg-in-${Date.now()}`,
            threadId: `thr-in-${Date.now()}`,
            mailboxId: targetMb.id,
            orgId: activeOrg.id,
            folder: 'inbox',
            from: { name: input.fromName || 'External Sender', email: input.fromEmail },
            to: [{ name: matchedAlias.display_name, email: recipient }],
            deliveredTo: recipient,
            aliasBadge: {
              type: hasPlusTag ? 'PLUS_TAG' : 'ALIAS_1TO1',
              address: recipient,
              label: `to: ${recipient.split('@')[0]}@`,
            },
            subject: input.subject,
            snippet: input.bodyText.slice(0, 140),
            bodyText: input.bodyText,
            bodyHtml: `<p>${input.bodyText.replace(/\n/g, '<br/>')}</p>`,
            receivedAt: new Date().toISOString(),
            isUnread: true,
            isFlagged: false,
            hasAttachment: false,
            attachments: [],
            sizeBytes: 21500,
            headers: {
              messageId: `<${Date.now()}@inbound.revlet.me>`,
              dkimResult: 'PASS',
              spfResult: 'PASS',
            },
          };
          setEmails((prev) => [msg, ...prev]);
          return {
            ok: true,
            routedDescription: `Routed 1-to-1 alias ${recipient} -> primary mailbox ${targetMb.primary_email}`,
          };
        }
      }

      // 3. Check Primary Mailbox (including Plus-Addressing username+tag@domain.com)
      const matchedPrimary = orgMailboxes.find(
        (m) => m.primary_email.toLowerCase() === baseAddress
      );
      if (matchedPrimary) {
        const msg: JmapEmail = {
          id: `msg-in-${Date.now()}`,
          threadId: `thr-in-${Date.now()}`,
          mailboxId: matchedPrimary.id,
          orgId: activeOrg.id,
          folder: 'inbox',
          from: { name: input.fromName || 'External Sender', email: input.fromEmail },
          to: [{ name: matchedPrimary.display_name, email: recipient }],
          deliveredTo: recipient,
          aliasBadge: hasPlusTag
            ? {
                type: 'PLUS_TAG',
                address: recipient,
                label: `to: ${recipient.split('@')[0]}@`,
              }
            : null,
          subject: input.subject,
          snippet: input.bodyText.slice(0, 140),
          bodyText: input.bodyText,
          bodyHtml: `<p>${input.bodyText.replace(/\n/g, '<br/>')}</p>`,
          receivedAt: new Date().toISOString(),
          isUnread: true,
          isFlagged: false,
          hasAttachment: false,
          attachments: [],
          sizeBytes: 19800,
          headers: {
            messageId: `<${Date.now()}@inbound.revlet.me>`,
            dkimResult: 'PASS',
            spfResult: 'PASS',
          },
        };
        setEmails((prev) => [msg, ...prev]);
        return {
          ok: true,
          routedDescription: hasPlusTag
            ? `Subaddressing (+tag) routed ${recipient} -> ${matchedPrimary.primary_email}`
            : `Delivered directly to primary mailbox ${matchedPrimary.primary_email}`,
        };
      }

      // 4. Check Domain Catch-All
      const matchedDomain = orgDomains.find(
        (d) => d.domain_name.toLowerCase() === domainPart && d.catch_all_mailbox_id
      );
      if (matchedDomain && matchedDomain.catch_all_mailbox_id) {
        const fallbackMb = orgMailboxes.find(
          (m) => m.id === matchedDomain.catch_all_mailbox_id
        );
        if (fallbackMb) {
          const msg: JmapEmail = {
            id: `msg-in-${Date.now()}`,
            threadId: `thr-in-${Date.now()}`,
            mailboxId: fallbackMb.id,
            orgId: activeOrg.id,
            folder: 'inbox',
            from: { name: input.fromName || 'External Sender', email: input.fromEmail },
            to: [{ name: recipient.split('@')[0], email: recipient }],
            deliveredTo: recipient,
            aliasBadge: {
              type: 'CATCH_ALL',
              address: recipient,
              label: `catch-all: ${recipient.split('@')[0]}@`,
            },
            subject: input.subject,
            snippet: input.bodyText.slice(0, 140),
            bodyText: input.bodyText,
            bodyHtml: `<p>${input.bodyText.replace(/\n/g, '<br/>')}</p>`,
            receivedAt: new Date().toISOString(),
            isUnread: true,
            isFlagged: false,
            hasAttachment: false,
            attachments: [],
            sizeBytes: 20400,
            headers: {
              messageId: `<${Date.now()}@inbound.revlet.me>`,
              dkimResult: 'PASS',
              spfResult: 'PASS',
            },
          };
          setEmails((prev) => [msg, ...prev]);
          return {
            ok: true,
            routedDescription: `Domain Catch-All (@${matchedDomain.domain_name}) routed unmatched address ${recipient} -> fallback mailbox ${fallbackMb.primary_email}`,
          };
        }
      }

      return {
        ok: false,
        routedDescription: `550 5.1.1 <${recipient}>: Recipient address rejected: User unknown in virtual mailbox table (Catch-All disabled).`,
      };
    },
    [orgGroupAliases, orgMailboxes, orgEmailAliases, orgDomains, activeOrg.id]
  );

  // Compose & Smart Reply-From Matching (PRD Section 5.2.3 & 5.2.4)
  const openComposeNew = useCallback(
    (defaultFromIdentityId?: string, prefillTo?: string) => {
      // PRD 4.1.2: Always default to primary_email identity (sortedJmapIdentities[0])
      const primaryIdentity =
        sortedJmapIdentities.find((i) => i.isPrimary) || sortedJmapIdentities[0];
      const chosenIdentity =
        sortedJmapIdentities.find(
          (i) =>
            i.id === defaultFromIdentityId ||
            (defaultFromIdentityId &&
              i.email.toLowerCase() === defaultFromIdentityId.toLowerCase())
        ) ||
        primaryIdentity;

      setComposeState({
        composeId: crypto.randomUUID(),
        isOpen: true,
        draftId: null,
        fromIdentityId: chosenIdentity?.id,
        to: prefillTo ? [prefillTo] : [],
        cc: [],
        bcc: [],
        subject: '',
        bodyText: '',
        quotedText: '',
        replyToMessageId: undefined,
        replyThreadId: null,
        replyInReplyTo: [],
        replyReferences: [],
        attachments: [],
        autoMatchedAlias: null,
      });
    },
    [sortedJmapIdentities]
  );

  const extractPlainTextFromEmail = (email: JmapEmail): string => {
    const direct = (email.bodyText || '').trimEnd();
    if (direct) return direct;
    const htmlFallback = (email.bodyHtml || '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .trimEnd();
    return htmlFallback || email.snippet || '';
  };

  const openSmartReply = useCallback(
    (email: JmapEmail, mode?: 'reply' | 'reply_all') => {
      // PRD 5.2.3: Smart Reply-From Matching!
      // When replying to an email sent to an alias or send-as shared mailbox,
      // automatically pre-select that identity as "From" instead of primary_email.
      const matchedIdentity = StalwartAdminService.matchReplyFromIdentity(
        sortedJmapIdentities,
        email.deliveredTo,
        [...(email.to || []), ...(email.cc || [])]
      );

      const cleanSubj = (email.subject || '(No Subject)').trim();
      const reSubject = /^re:/i.test(cleanSubj) ? cleanSubj : `Re: ${cleanSubj}`;

      // Respect explicit mode or Default reply behavior (Reply vs Reply all) from user preferences
      const defaultReplyPref = userSettingsRef.current.defaultReplyMode;
      const isReplyAll = mode ? mode === 'reply_all' : defaultReplyPref === 'reply_all';

      const replyCc: string[] = [];
      const seenCc = new Set<string>();
      if (isReplyAll) {
        const pushUniqueCc = (addrEmail: string) => {
          const eLow = (addrEmail || '').trim().toLowerCase();
          if (
            eLow &&
            eLow !== matchedIdentity.email.toLowerCase() &&
            eLow !== email.from.email.toLowerCase() &&
            !seenCc.has(eLow)
          ) {
            seenCc.add(eLow);
            replyCc.push(addrEmail.trim());
          }
        };
        (email.to || []).forEach((addr) => pushUniqueCc(addr.email));
        (email.cc || []).forEach((addr) => pushUniqueCc(addr.email));
      }

      const cleanOriginalText = extractPlainTextFromEmail(email);
      const quotedLines = cleanOriginalText
        ? cleanOriginalText.split('\n').map((line) => `> ${line}`).join('\n')
        : '>';

      const parentMsgId = email.headers?.messageId?.trim();
      const prevRefs = Array.isArray(email.headers?.references) ? email.headers!.references : [];
      const nextRefs = parentMsgId
        ? Array.from(new Set([...prevRefs, parentMsgId]))
        : prevRefs;

      setComposeState({
        composeId: crypto.randomUUID(),
        isOpen: true,
        draftId: null,
        fromIdentityId: matchedIdentity.id,
        to: [email.from.email],
        cc: replyCc,
        bcc: [],
        subject: reSubject,
        bodyText: '',
        quotedText: `On ${new Date(email.receivedAt).toLocaleString()}, ${email.from.name || email.from.email} <${email.from.email}> wrote:\n${quotedLines}`,
        replyToMessageId: email.id,
        replyThreadId: email.threadId || null,
        replyInReplyTo: parentMsgId ? [parentMsgId] : [],
        replyReferences: nextRefs,
        attachments: [],
        autoMatchedAlias: !matchedIdentity.isPrimary ? matchedIdentity.email : null,
      });
    },
    [sortedJmapIdentities]
  );

  const openSmartForward = useCallback(
    async (email: JmapEmail, asAttachment = false) => {
      if (email.isSummaryOnly || (asAttachment && !email.blobId)) {
        const messages = await loadFullThread('', email.id, { byMessageId: true });
        const full = messages.find((message) => message.id === email.id && !message.isSummaryOnly);
        if (!full) {
          toast({ title: 'Could not load the full message to forward', variant: 'destructive' });
          return;
        }
        email = full;
      }
      if (asAttachment && !email.blobId) {
        toast({ title: 'The original email is unavailable', variant: 'destructive' });
        return;
      }
      const matchedIdentity = StalwartAdminService.matchReplyFromIdentity(
        sortedJmapIdentities,
        email.deliveredTo,
        [...(email.to || []), ...(email.cc || [])]
      );

      const cleanSubj = (email.subject || '(No Subject)').trim();
      const fwdSubject = /^(fwd?|fw):/i.test(cleanSubj)
        ? cleanSubj
        : `Fwd: ${cleanSubj}`;

      const formatAddr = (a: { name?: string; email: string }) =>
        a.name && a.name.toLowerCase() !== a.email.toLowerCase()
          ? `${a.name} <${a.email}>`
          : a.email;

      const toLine =
        email.to && email.to.length > 0
          ? email.to.map(formatAddr).join(', ')
          : email.deliveredTo || '';
      const ccLine =
        email.cc && email.cc.length > 0
          ? `\nCc: ${email.cc.map(formatAddr).join(', ')}`
          : '';

      const fullOriginalBody = extractPlainTextFromEmail(email);

      const forwardedBlock =
        `\n\n---------- Forwarded message ---------\n` +
        `From: ${formatAddr(email.from)}\n` +
        `Date: ${new Date(email.receivedAt).toLocaleString()}\n` +
        `Subject: ${cleanSubj}\n` +
        `To: ${toLine}${ccLine}\n\n` +
        `${fullOriginalBody}`;

      let bodyHtml = '';
      if (!asAttachment && email.bodyHtml && typeof document !== 'undefined') {
        const template = document.createElement('template');
        template.innerHTML = email.bodyHtml;
        for (const image of template.content.querySelectorAll('img[src]')) {
          const source = image.getAttribute('src') || '';
          const cid = source.match(/^cid:(.+)$/i)?.[1]?.replace(/^<|>$/g, '').toLowerCase();
          const attachment = cid ? email.attachments?.find((item) => item.cid?.replace(/^<|>$/g, '').toLowerCase() === cid) : undefined;
          if (attachment) {
            const query = new URLSearchParams({ blobId: attachment.blobId, name: attachment.name, inline: '1' });
            image.setAttribute('src', `/api/mail/attachments?${query}`);
          } else if (!source.startsWith('data:image/')) {
            image.removeAttribute('src');
          }
        }
        const fullHtml = sanitizeEmailHtml(template.innerHTML, { preserveReadingStyles: true });
        const header = forwardedBlock.slice(0, forwardedBlock.length - fullOriginalBody.length).trim();
        bodyHtml = `<p><br></p><div style="white-space: pre-wrap">${escapeHtmlText(header)}</div><blockquote>${fullHtml}</blockquote>`;
      }

      const files: JmapAttachment[] = asAttachment && email.blobId
        ? [{ blobId: email.blobId, name: `${cleanSubj.replace(/[\u0000-\u001f/\\]/g, '_').slice(0, 184)}.eml`,
          type: 'message/rfc822', size: email.sizeBytes, disposition: 'attachment', sourceMessageId: email.id }]
        : email.attachments ? [...email.attachments] : [];

      setComposeState({
        composeId: crypto.randomUUID(),
        isOpen: true,
        draftId: null,
        fromIdentityId: matchedIdentity.id,
        to: [],
        cc: [],
        bcc: [],
        subject: fwdSubject,
        bodyText: asAttachment ? '' : forwardedBlock,
        bodyHtml,
        quotedText: '',
        replyToMessageId: undefined,
        replyThreadId: null,
        replyInReplyTo: [],
        replyReferences: [],
        attachments: files,
        autoMatchedAlias: !matchedIdentity.isPrimary ? matchedIdentity.email : null,
      });
    },
    [sortedJmapIdentities, loadFullThread]
  );

function splitBodyAndQuotedText(rawBody: string): { bodyText: string; quotedText: string } {
  if (!rawBody) return { bodyText: '', quotedText: '' };

  const patterns = [
    /(?:\r?\n\r?\n|\A)(On\s+[\s\S]+?\s+wrote:\r?\n>[\s\S]*)/i,
    /(?:\r?\n\r?\n|\A)(---+\s*On\s+[\s\S]+?\s*wrote:?\s*---+[\s\S]*)/i,
    /(?:\r?\n\r?\n|\A)(-----Original Message-----[\s\S]*)/i,
    /(?:\r?\n\r?\n|\A)(>[\s\S]+)/,
  ];

  for (const regex of patterns) {
    const match = rawBody.match(regex);
    if (match && typeof match.index === 'number') {
      const idx = match.index;
      const bodyPart = rawBody.slice(0, idx).trimEnd();
      const quotePart = (match[1] || match[0]).trimStart();
      return {
        bodyText: bodyPart,
        quotedText: quotePart.trim(),
      };
    }
  }

  return { bodyText: rawBody, quotedText: '' };
}

  const openComposeDraft = useCallback(
    (draftEmail: JmapEmail) => {
      if (draftEmail.folder !== 'drafts' || draftEmail.isSummaryOnly) return;
      const matchedIdentity =
        sortedJmapIdentities.find(
          (i) => i.email.toLowerCase() === draftEmail.from.email.toLowerCase()
        ) || sortedJmapIdentities[0];

      const rawDraftText =
        (draftEmail.bodyText || '').trim() ||
        (draftEmail.bodyHtml
          ? draftEmail.bodyHtml
              .replace(/<br\s*\/?>/gi, '\n')
              .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
              .replace(/<[^>]+>/g, '')
              .replace(/&nbsp;/gi, ' ')
              .trim()
          : '');

      const { bodyText, quotedText } = splitBodyAndQuotedText(rawDraftText);
      const inReplyTo = Array.isArray(draftEmail.headers?.inReplyTo)
        ? draftEmail.headers!.inReplyTo
        : [];
      const references = Array.isArray(draftEmail.headers?.references)
        ? draftEmail.headers!.references
        : [];

      setComposeState({
        composeId: crypto.randomUUID(),
        isOpen: true,
        draftId: draftEmail.id,
        fromIdentityId: matchedIdentity?.id,
        to: (draftEmail.to || []).map((t) => t.email),
        cc: (draftEmail.cc || []).map((c) => c.email),
        bcc: (draftEmail.bcc || []).map((b) => b.email),
        subject: draftEmail.subject === '(No Subject)' ? '' : draftEmail.subject,
        bodyText,
        bodyHtml: draftEmail.bodyHtml,
        quotedText,
        replyToMessageId: inReplyTo[0] || draftEmail.id,
        replyThreadId:
          draftEmail.threadId && !draftEmail.threadId.startsWith('thr-draft-')
            ? draftEmail.threadId
            : null,
        replyInReplyTo: inReplyTo,
        replyReferences: references,
        attachments: draftEmail.attachments ? [...draftEmail.attachments] : [],
        autoMatchedAlias: null,
      });
    },
    [sortedJmapIdentities]
  );

  const saveDraft = useCallback(
    async (draft: {
      draftId?: string | null;
      to: string[];
      cc?: string[];
      bcc?: string[];
      subject: string;
      bodyText: string;
      bodyHtml?: string;
      attachments?: JmapAttachment[];
      fromIdentityId?: string;
    }): Promise<{ ok: boolean; draftId?: string }> => {
      const selectedId =
        sortedJmapIdentities.find((id) => id.id === draft.fromIdentityId) ||
        sortedJmapIdentities[0];

      try {
        const res = await fetchMailbox('/api/mail/drafts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            draftId: draft.draftId,
            fromEmail: selectedId?.email,
            fromName: selectedId?.name,
            to: draft.to,
            cc: draft.cc || [],
            bcc: draft.bcc || [],
            subject: draft.subject,
            bodyText: draft.bodyText,
            bodyHtml: draft.bodyHtml,
            inReplyTo: composeState.replyInReplyTo,
            references: composeState.replyReferences,
            attachments: draft.attachments || [],
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (data.ok && data.draftId) {
          const newDraftId = data.draftId;
          const oldDraftId = draft.draftId;

          const updatedDraftEmail: JmapEmail = {
            id: newDraftId,
            threadId: `thr-draft-${newDraftId}`,
            mailboxId: activeMailbox?.id || 'mb-draft',
            orgId: activeOrg.id,
            folder: 'drafts',
            from: {
              name: selectedId?.name || currentUser?.email?.split('@')[0] || 'Me',
              email: selectedId?.email || currentUser?.email || '',
            },
            to: draft.to.map((addr) => ({ name: addr.split('@')[0], email: addr })),
            cc: (draft.cc || []).map((addr) => ({ name: addr.split('@')[0], email: addr })),
            bcc: (draft.bcc || []).map((addr) => ({ name: addr.split('@')[0], email: addr })),
            deliveredTo: draft.to[0] || '',
            aliasBadge: null,
            subject: draft.subject || '(No Subject)',
            snippet: draft.bodyText.slice(0, 140),
            bodyText: draft.bodyText,
            bodyHtml: draft.bodyHtml || `<div style="font-family: Inter, sans-serif; white-space: pre-wrap;">${draft.bodyText
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;')
              .replace(/'/g, '&#039;')}</div>`,
            receivedAt: new Date().toISOString(),
            isUnread: false,
            isFlagged: false,
            hasAttachment: Boolean(draft.attachments?.length),
            attachments: draft.attachments || [],
            sizeBytes: draft.bodyText.length + 500,
            headers: {
              messageId: `<draft-${newDraftId}@${currentUser?.email?.split('@')[1] || 'revlet.me'}>`,
            },
          };

          setEmails((prev) => {
            const exists = prev.some((e) => e.id === oldDraftId || e.id === newDraftId);
            if (exists) {
              return prev.map((e) =>
                e.id === oldDraftId || e.id === newDraftId ? updatedDraftEmail : e
              );
            }
            return [updatedDraftEmail, ...prev];
          });

          void clearCachedEmails();
          folderPageCursorRef.current.clear();
          loadedFoldersRef.current.clear();
          return { ok: true, draftId: newDraftId };
        }
        return { ok: false };
      } catch (err) {
        console.warn('[saveDraft] Error saving draft:', err);
        return { ok: false };
      }
    },
    [fetchMailbox, sortedJmapIdentities, activeMailbox, activeOrg.id, currentUser, composeState.replyInReplyTo, composeState.replyReferences]
  );

  const discardDraft = useCallback(
    async (draftId: string): Promise<{ ok: boolean }> => {
      try {
        const res = await fetchMailbox('/api/mail/drafts', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ draftId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          return { ok: false };
        }
        void clearCachedEmails();
        folderPageCursorRef.current.clear();
        loadedFoldersRef.current.clear();
        setEmails((prev) => prev.filter((e) => e.id !== draftId));
        fetchLiveEmails();
        return { ok: true };
      } catch {
        return { ok: false };
      }
    },
    [fetchMailbox, fetchLiveEmails]
  );

  const closeCompose = useCallback(() => {
    setComposeState((prev) => ({ ...prev, isOpen: false, retrySubmissionId: undefined }));
  }, []);

  const updateComposeState = useCallback((updates: Partial<ComposePrefill>) => {
    setComposeState((prev) => ({ ...prev, ...updates }));
  }, []);

  // Nightly 21-Day Ephemeral Storage Purge Engine (PRD Section 4.3)
  const triggerEphemeralPurgeNow = useCallback(
    (preserveStarred = true): PurgeExecutionReport => {
      const { remainingEmails, report } = EphemeralPurgeEngine.executeNightlyPurge(
        organizations,
        mailboxes,
        emails,
        preserveStarred
      );

      setEmails(remainingEmails);
      setPurgeReports((prev) => [report, ...prev.slice(0, 19)]);

      if (report.bytes_reclaimed_r2 > 0) {
        setOrganizations((prev) =>
          prev.map((o) =>
            o.retention_policy === 'EPHEMERAL_21D'
              ? {
                  ...o,
                  storage_used_bytes: Math.max(
                    0,
                    o.storage_used_bytes - report.bytes_reclaimed_r2
                  ),
                }
              : o
          )
        );
      }

      appendStalwartLog({
        id: `sync-purge-${Date.now()}`,
        org_id: activeOrg.id,
        timestamp: new Date().toISOString(),
        method: 'JMAP',
        endpoint: '/jmap (Email/query + Email/set #destroy)',
        principal_name: 'ephemeral-retention-worker',
        payload: EphemeralPurgeEngine.buildJmapPurgePayload(
          activeMailbox.id,
          report.cutoff_iso,
          preserveStarred
        ),
        status_code: 200,
        summary: `21-Day Ephemeral Purge destroyed ${report.messages_purged} unstarred message(s) older than ${report.cutoff_iso.slice(0, 10)} (${report.starred_preserved} starred preserved)`,
      });

      return report;
    },
    [organizations, mailboxes, emails, activeOrg.id, activeMailbox.id, appendStalwartLog]
  );

  const simulateSesBounceWebhook = useCallback(
    (bounceRatePercent: number) => {
      const evaluation = AwsSesDnsService.evaluateBounceProtection(
        activeOrg,
        bounceRatePercent
      );
      setOrganizations((prev) =>
        prev.map((o) => (o.id === activeOrg.id ? evaluation.updatedOrg : o))
      );
      return {
        autoPaused: evaluation.autoPaused,
        reason: evaluation.reason,
      };
    },
    [activeOrg]
  );

  const resetDemoState = useCallback(() => {
    void clearAllPrivateClientStorage();
    setOrganizations(INITIAL_ORGANIZATIONS);
    setActiveOrgIdState(INITIAL_ORGANIZATIONS[0].id);
    setDomains(INITIAL_DOMAINS);
    setMailboxes(INITIAL_MAILBOXES);
    setActiveMailboxIdState(INITIAL_MAILBOXES[0].id);
    setEmailAliases(INITIAL_EMAIL_ALIASES);
    setGroupAliases(INITIAL_GROUP_ALIASES);
    setEmails([]);
    setStalwartSyncLogs(INITIAL_STALWART_SYNC_LOGS);
    setDeliveryLogs(INITIAL_DELIVERY_LOGS);
    setPurgeReports(INITIAL_PURGE_REPORTS);
  }, []);

  const value = useMemo<RevletMailContextValue>(
    () => ({
      currentUser,
      isAuthLoading,
      logout,
      organizations,
      activeOrg,
      setActiveOrgId,
      updateOrgPolicy,
      domains,
      orgDomains,
      addDomain,
      verifyDomainDns,
      setDomainCatchAll,
      mailboxes,
      orgMailboxes,
      activeMailbox,
      setActiveMailboxId,
      createMailbox,
      toggleMailboxActive,
      bulkImportCsvMailboxes,
      emailAliases,
      orgEmailAliases,
      activeMailboxAliases,
      sortedJmapIdentities,
      addEmailAlias,
      toggleAliasSendAs,
      deleteEmailAlias,
      updateIdentityProfile,
      groupAliases,
      orgGroupAliases,
      activeMailboxGroups,
      sharedMailboxes,
      createGroupAlias,
      updateGroupMembers,
      deleteGroupAlias,
      emails,
      activeMailboxEmails,
      isEmailsLoading,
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
      refreshMailbox,
      isUnifiedInbox,
      setIsUnifiedInbox,
      toggleEmailStar,
      toggleEmailRead,
      moveEmailToFolder,
      snoozeEmail,
      batchSnoozeEmails,
      unsnoozeEmails,
      batchActionEmails,
      undoLastAction,
      dismissUndo,
      permanentlyDeleteEmails,
      sendOutboundEmail,
      simulateInboundEmail,
      composeState,
      openComposeNew,
      openSmartReply,
      openSmartForward,
      openComposeDraft,
      saveDraft,
      discardDraft,
      closeCompose,
      updateComposeState,
      stalwartSyncLogs,
      deliveryLogs,
      purgeReports,
      triggerEphemeralPurgeNow,
      simulateSesBounceWebhook,
      resetDemoState,
    }),
    [
      currentUser,
      isAuthLoading,
      logout,
      organizations,
      activeOrg,
      setActiveOrgId,
      updateOrgPolicy,
      domains,
      orgDomains,
      addDomain,
      verifyDomainDns,
      setDomainCatchAll,
      mailboxes,
      orgMailboxes,
      activeMailbox,
      setActiveMailboxId,
      createMailbox,
      toggleMailboxActive,
      bulkImportCsvMailboxes,
      emailAliases,
      orgEmailAliases,
      activeMailboxAliases,
      sortedJmapIdentities,
      addEmailAlias,
      toggleAliasSendAs,
      deleteEmailAlias,
      updateIdentityProfile,
      groupAliases,
      orgGroupAliases,
      activeMailboxGroups,
      sharedMailboxes,
      createGroupAlias,
      updateGroupMembers,
      deleteGroupAlias,
      emails,
      activeMailboxEmails,
      isEmailsLoading,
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
      refreshMailbox,
      isUnifiedInbox,
      setIsUnifiedInbox,
      toggleEmailStar,
      toggleEmailRead,
      moveEmailToFolder,
      snoozeEmail,
      batchSnoozeEmails,
      unsnoozeEmails,
      batchActionEmails,
      undoLastAction,
      dismissUndo,
      permanentlyDeleteEmails,
      sendOutboundEmail,
      simulateInboundEmail,
      composeState,
      openComposeNew,
      openSmartReply,
      openSmartForward,
      openComposeDraft,
      saveDraft,
      discardDraft,
      closeCompose,
      updateComposeState,
      stalwartSyncLogs,
      deliveryLogs,
      purgeReports,
      triggerEphemeralPurgeNow,
      simulateSesBounceWebhook,
      resetDemoState,
    ]
  );

  return (
    <RevletMailContext.Provider value={value}>
      {children}
    </RevletMailContext.Provider>
  );
}

export function useRevletMail() {
  const ctx = useContext(RevletMailContext);
  if (!ctx) {
    throw new Error('useRevletMail must be used within a RevletMailProvider');
  }
  return ctx;
}
