"use client";

import { mailSessionEndReason, normalizeAddresses, sharedMailboxAddresses, sharedMailboxGrantIndex, type MailSessionEndReason } from '@/lib/mail-address-access';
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
  EmailAlias,
  GroupAlias,
  JmapAttachment,
  JmapEmail,
  JmapFolderRole,
  JmapIdentity,
  Mailbox,
  UserMailSettings,
  OrgImapPopPolicy,
} from '@/types/schema';
import { StalwartAdminService } from '@/services/mail-directory-service';
import { MailUserSession, SharedMailboxAccess } from '@/lib/session';

type DirectoryRecipient = { name: string; email: string; aliases: string[] };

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
  authUnavailable: boolean;
  retrySession: () => Promise<void>;
  logout: () => Promise<void>;

  // Organizations & Active Selection
  activeOrg: { id: string; name: string };
  // Domains & DNS
  accountDomains: string[];
  directoryRecipients: DirectoryRecipient[];
  sessionEndReason: MailSessionEndReason | null;
  // Mailboxes & Active Webmail Account
  mailboxes: Mailbox[];
  orgMailboxes: Mailbox[];
  activeMailbox: Mailbox;
  // 1-to-1 Email Aliases & JMAP Identities
  orgEmailAliases: EmailAlias[];
  activeMailboxAliases: EmailAlias[];
  sortedJmapIdentities: JmapIdentity[];
  updateIdentityProfile: (input: {
    identityId: string;
    email?: string;
    isPrimary: boolean;
    aliasId?: string;
    displayName: string;
    signatureHtml: string;
  }) => Promise<void> | void;

  // 1-to-Many Group Aliases (Distribution Lists)
  orgGroupAliases: GroupAlias[];
  activeMailboxGroups: GroupAlias[];
  sharedMailboxes: Array<{
    id: string;
    displayName: string;
    email: string;
    aliases?: string[];
    accessLevel: 'FULL_ACCESS' | 'SEND_AS' | 'READ_ONLY';
  }>;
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
  ) => Promise<JmapEmail[] | null>;
  loadFullThread: (
    threadId: string,
    emailId?: string,
    options?: { byMessageId?: boolean; signal?: AbortSignal; prefetch?: boolean }
  ) => Promise<JmapEmail[]>;
  loadMoreEmails: () => Promise<boolean>;
  serverSearchEmails: (query: string, append?: boolean, sharedMailbox?: string, deliveryAddress?: string, background?: boolean) => Promise<boolean>;
  searchPage: { query: string; hasMore: boolean; ids: string[] } | null;
  userSettings: UserMailSettings;
  orgImapPopPolicy: OrgImapPopPolicy;
  updateUserSettings: (updates: Partial<UserMailSettings>, persistServer?: boolean) => Promise<boolean>;
  refreshMailbox: () => Promise<void>;
  toggleEmailStar: (emailId: string, forceStarred?: boolean) => Promise<boolean>;
  toggleEmailRead: (emailId: string, forceRead?: boolean) => void;
  moveEmailToFolder: (emailId: string, folder: JmapFolderRole) => Promise<boolean>;
  batchSnoozeEmails: (emailIds: string[], until: Date | string) => Promise<boolean>;
  unsnoozeEmails: (emailIds: string[]) => Promise<boolean>;
  batchActionEmails: (
    emailIds: string[],
    action: 'archive' | 'delete' | 'read' | 'unread' | 'star' | 'unstar' | 'spam' | 'inbox' | 'destroy'
  ) => Promise<boolean>;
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
    submissionUnconfirmed?: boolean;
    deliveryState?: 'delivered' | 'queued' | 'partial' | 'failed';
    failedRecipients?: Array<{ email: string; smtpReply?: string }>;
  }>;
  // Compose Modal State (including Smart Reply-From Matching & Drafts)
  composeState: ComposePrefill;
  openComposeNew: (defaultFromIdentityId?: string, prefillTo?: string) => void;
  openSmartReply: (email: JmapEmail, mode?: 'reply' | 'reply_all', initialBodyText?: string) => void;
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

}

const RevletMailContext = createContext<RevletMailContextValue | null>(null);

const EMPTY_MAILBOX: Mailbox = {
  id: '', org_id: '', domain_id: '', primary_email: '', display_name: '',
  role: 'MEMBER', department_group: '/', quota_bytes: 0, used_bytes: 0,
  is_active: false, created_at: '',
};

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
    imapPop: {
      popStatus: 'disabled',
      popDeleteBehavior: 'keep',
      imapEnabled: true,
      imapAutoExpunge: true,
      imapExpungeAction: 'archive',
      imapFolderSizeLimit: 'unlimited',
    },
  };

const DEFAULT_ORG_IMAP_POP_POLICY: OrgImapPopPolicy = {
  externalClientsEnabled: true,
  allowUserOverride: true,
  enforcedSettings: null,
};

export function RevletMailProvider({ children }: { children: React.ReactNode }) {
  const [sessionEndReason, setSessionEndReason] = useState<MailSessionEndReason | null>(null);
  const [directory, setDirectory] = useState<{ orgId: string; userId: string; domains: string[]; recipients: DirectoryRecipient[] } | null>(null);
  const [currentUser, setCurrentUser] = useState<MailUserSession | null>(null);
  const currentUserRef = React.useRef<MailUserSession | null>(currentUser);
  currentUserRef.current = currentUser;
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [authUnavailable, setAuthUnavailable] = useState(false);

  const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
  const [emailAliases, setEmailAliases] = useState<EmailAlias[]>([]);
  const [groupAliases, setGroupAliases] = useState<GroupAlias[]>([]);
  const [emails, setEmails] = useState<JmapEmail[]>([]);
  const authGenerationRef = React.useRef(0);
  const verifiedAccountKeyRef = React.useRef<string>('');
  const directoryRequestRef = React.useRef(0);
  const jmapStateRef = React.useRef<string | null>(null);
  const activeFolderRef = React.useRef<JmapFolderRole | 'starred' | 'all'>('inbox');
  const loadedFoldersRef = React.useRef<Set<string>>(new Set());
  const folderPageCursorRef = React.useRef(new Map<string, {
    nextPosition: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
    collapseThreads: boolean;
    queryState: string | null;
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
  const lastLoadFailedRef = React.useRef(false);
  const [loadingThreadId, setLoadingThreadId] = useState<string | null>(null);
  const [isEmailsLoading, setIsEmailsLoading] = useState(true);
  const [emailTotal, setEmailTotal] = useState(0);
  const [hasMoreEmails, setHasMoreEmails] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [userSettings, setUserSettings] = useState<UserMailSettings>(DEFAULT_USER_SETTINGS);
  const [orgImapPopPolicy, setOrgImapPopPolicy] = useState<OrgImapPopPolicy>(DEFAULT_ORG_IMAP_POP_POLICY);
  const knownEmailIdsRef = React.useRef<Set<string>>(new Set());
  const hasInitializedEmailsRef = React.useRef(false);
  const settingsMutationRef = React.useRef(0);
  const [settingsRefresh, setSettingsRefresh] = useState(0);
  const userSettingsRef = React.useRef<UserMailSettings>(userSettings);
  useEffect(() => {
    userSettingsRef.current = userSettings;
  }, [userSettings]);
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

  const syncRequestRef = React.useRef<{ generation: number; pending: boolean; promise: Promise<void> } | null>(null);
  const folderAbortRef = React.useRef<AbortController | null>(null);
  const searchAbortRef = React.useRef<AbortController | null>(null);
  const lastSearchParamsRef = React.useRef<{ query: string; sharedMailbox?: string; deliveryAddress?: string } | null>(null);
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
          isInSent: nextFolder === 'sent' || (['inbox', 'archive', 'snoozed'].includes(nextFolder) && e.isInSent),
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
    const blocked = new Set((userSettingsRef.current.blockedSenders || []).map((s) => s.toLowerCase()));
    const newUnread = candidates.filter(
      (m) =>
        m.folder === 'inbox' &&
        m.isUnread &&
        !knownEmailIdsRef.current.has(m.id) &&
        !blocked.has((m.from.email || '').toLowerCase())
    );
    if (newUnread.length === 0) return;
    const first = newUnread[0];
    const senderLabel = first.from.name || first.from.email || 'New Email';
    const bodyText =
      newUnread.length > 1
        ? `${first.subject || '(No Subject)'} (+${newUnread.length - 1} more)`
        : first.subject || '(No Subject)';
    const targetUrl = `/mail/thread/${encodeURIComponent(first.threadId || first.id)}`;
    const notifOptions: NotificationOptions = {
      body: bodyText,
      tag: `revlet-mail-${first.id}`,
      icon: '/favicon-192x192.png',
      badge: '/favicon-48x48.png',
      data: { url: targetUrl },
    };
    const showFallback = () => {
      try {
        const notification = new Notification(senderLabel, notifOptions);
        notification.onclick = () => {
          try {
            window.focus();
            window.location.assign(targetUrl);
            notification.close();
          } catch {}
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
    let rejection = res;
    if (res.status === 403) {
      const me = await fetch('/api/auth/me', { cache: 'no-store' }).catch(() => null);
      if (me?.status !== 401 && me?.status !== 403) return res;
      rejection = me;
    }
    const status = await rejection.clone().json().catch(() => null);
    if (generation !== authGenerationRef.current) return res;
    setSessionEndReason(mailSessionEndReason(status?.reason));
    authGenerationRef.current++;
    verifiedAccountKeyRef.current = '';
    setCurrentUser(null);
    setEmails([]);
    folderPageCursorRef.current.clear();
    loadedFoldersRef.current.clear();
    await clearAllPrivateClientStorage();
    broadcastAuthClear(mailSessionEndReason(status?.reason));
    return res;
  }, []);

  const loadFolderEmails = useCallback(
    async (
      folder: JmapFolderRole | 'starred' | 'all' = activeFolderRef.current,
      options?: { force?: boolean }
    ): Promise<JmapEmail[] | null> => {
      const user = currentUserRef.current;
      if (!user || user.mfaPending || !user.orgId || !user.userId || !user.email) return null;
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
      if (!options?.force || !cachedPage) setIsEmailsLoading(true);
      setMailSyncError(null);
      try {
        const qs = new URLSearchParams({
          folder,
          limit: String(options?.force && cachedPage?.collapseThreads === collapseThreads && cachedPage.pageSize === pageSize
            ? Math.min(250, Math.max(pageSize, cachedPage.nextPosition))
            : pageSize),
          mode: 'summary',
          collapseThreads: collapseThreads ? 'true' : 'false',
        });
        const res = await fetchMailbox(`/api/mail/emails?${qs.toString()}`, {
          cache: 'no-store',
          signal: abortController.signal,
        });
        if (abortController.signal.aborted || authGenerationRef.current !== reqGen || activeFolderRef.current !== folder) return null;
        if (res.status === 401 || res.status === 403) return null;
        if (!res.ok) {
          lastLoadFailedRef.current = true;
          setMailSyncError('Could not load mail. Try again.');
          return null;
        }
        const data = await res.json();
        if (abortController.signal.aborted || authGenerationRef.current !== reqGen || activeFolderRef.current !== folder) return null;
        if (data.ok && Array.isArray(data.emails)) {
          lastLoadFailedRef.current = false;
          const mergedLive = applyPendingMutations(data.emails as JmapEmail[]);
          const checkpoint = typeof data.state === 'string' ? data.state : null;
          if (jmapStateRef.current !== checkpoint || checkpoint === null) {
            loadedFoldersRef.current.clear();
            folderPageCursorRef.current.clear();
          }
          jmapStateRef.current = checkpoint;
          if (data.folderCounts && typeof data.folderCounts === 'object') {
            setServerFolderCounts(data.folderCounts);
          }
          if (folder === 'all' || folder === 'starred') {
            loadedFoldersRef.current.clear();
            folderPageCursorRef.current.clear();
          } else {
            for (const key of ['all', 'starred'] as const) {
              loadedFoldersRef.current.delete(key);
              folderPageCursorRef.current.delete(key);
            }
          }
          loadedFoldersRef.current.add(folder);

          setEmails((prev) => {
            const byId = new Map<string, JmapEmail>();
            // Preserve emails from other folders and any full bodies already loaded
            for (const existing of prev) {
              const inFolder = folder === 'all' || (folder === 'starred' ? existing.isFlagged
                : existing.folder === folder || (folder === 'sent' && existing.isInSent));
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
                  isInSent: next.isInSent,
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
          folderPageCursorRef.current.set(folder, {
            nextPosition, pageSize, total, hasMore, collapseThreads,
            queryState: typeof data.queryState === 'string' ? data.queryState : null,
          });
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
        lastLoadFailedRef.current = true;
        setMailSyncError('Could not load mail. Try again.');
      } catch (err: any) {
        if (err?.name === 'AbortError' || abortController.signal.aborted) return null;
        if (authGenerationRef.current !== reqGen) return null;
        console.warn('[RevletMailContext] Failed to fetch live emails:', err);
        lastLoadFailedRef.current = true;
        setMailSyncError('Could not load mail. Try again.');
        const snapshot = await readCachedEmails<JmapEmail>(
          user.orgId,
          user.userId,
          user.email,
          folder
        ).catch(() => null);
        if (authGenerationRef.current === reqGen && !abortController.signal.aborted && activeFolderRef.current === folder && snapshot && snapshot.emails.length > 0) {
          setEmails((prev) => (prev.length === 0 ? snapshot.emails : prev));
          setEmailTotal((prev) => (prev === 0 ? snapshot.total : prev));
        }
        return null;
      } finally {
        if (folderAbortRef.current === abortController) {
          folderAbortRef.current = null;
          if (!abortController.signal.aborted) setIsEmailsLoading(false);
        }
      }
      return null;
    },
    [fetchMailbox, applyPendingMutations, notifyNewUnread]
  );

  const fetchLiveEmails = useCallback(async () => {
    await loadFolderEmails(activeFolderRef.current, { force: true });
  }, [loadFolderEmails]);

  // Deltas identify when to reload the query. A changed message can shift every
  // following page or replace the representative of a collapsed conversation.
  const syncEmailDeltas = useCallback((): Promise<void> => {
    const user = currentUserRef.current;
    if (!user || user.mfaPending || !user.orgId || !user.userId || !user.email) return Promise.resolve();
    const generation = authGenerationRef.current;
    const existing = syncRequestRef.current;
    if (existing?.generation === generation) {
      existing.pending = true;
      return existing.promise;
    }
    const request = { generation, pending: false, promise: Promise.resolve() };
    const isCurrent = () => authGenerationRef.current === generation;
    const reconcile = async () => {
      const sinceState = jmapStateRef.current;
      const reload = async () => {
        if (!isCurrent()) return;
        const folder = activeFolderRef.current;
        loadedFoldersRef.current.clear();
        for (const key of folderPageCursorRef.current.keys()) {
          if (key !== folder) folderPageCursorRef.current.delete(key);
        }
        prefetchBodyCacheRef.current.clear();
        void clearCachedEmails();
        if (!folderAbortRef.current) {
          jmapStateRef.current = null;
          await loadFolderEmails(folder, { force: true });
        }
      };
      if (!sinceState) {
        await reload();
        return;
      }

      try {
        const res = await fetchMailbox(
          `/api/mail/emails?sinceState=${encodeURIComponent(sinceState)}`,
          { cache: 'no-store' },
        );
        const data = res.ok ? await res.json() : null;
        if (!isCurrent() || jmapStateRef.current !== sinceState) return;
        if (!data?.ok || data.needsFullRefresh) {
          await reload();
          return;
        }
        if (data.folderCounts && typeof data.folderCounts === 'object') {
          setServerFolderCounts(data.folderCounts);
        }
        const created: JmapEmail[] = Array.isArray(data.created) ? data.created : [];
        if (created.length || data.updated?.length || data.destroyed?.length) {
          const newInboxCount = hasInitializedEmailsRef.current
            ? created.filter(message => message.folder === 'inbox' && message.isUnread
                && !knownEmailIdsRef.current.has(message.id)
                && !userSettingsRef.current.blockedSenders?.includes(message.from.email.toLowerCase())).length
            : 0;
          if (data.destroyed?.length) {
            const destroyed = new Set<string>(data.destroyed);
            setEmails(previous => previous.filter(item => !destroyed.has(item.id)));
          }
          await reload();
          if (!isCurrent()) return;
          notifyNewUnread(created);
          created.forEach(message => knownEmailIdsRef.current.add(message.id));
          window.dispatchEvent(new Event('revlet:mail-reconciled'));
          if (newInboxCount) window.dispatchEvent(new CustomEvent('revlet:mail-arrived', { detail: newInboxCount }));
        } else if (typeof data.state === 'string') {
          jmapStateRef.current = data.state;
        }
      } catch {
        // Keep cached emails and jmapStateRef intact on transient network errors; next reconcile retries.
      }
    };

    syncRequestRef.current = request;
    request.promise = (async () => {
      do {
        request.pending = false;
        await reconcile();
      } while (isCurrent() && request.pending);
    })().finally(() => {
      if (syncRequestRef.current === request) syncRequestRef.current = null;
    });
    return request.promise;
  }, [fetchMailbox, loadFolderEmails, notifyNewUnread]);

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
      if (cursor.queryState) qs.set('queryState', cursor.queryState);
      const res = await fetchMailbox(`/api/mail/emails?${qs.toString()}`, { cache: 'no-store' });
      if (!isCurrent()) return false;
      const data = await res.json();
      if (!isCurrent()) return false;
      if (res.status === 409 && data.needsFullRefresh) {
        await loadFolderEmails(folder, { force: true });
        return false;
      }
      if (!res.ok || !data.ok || !Array.isArray(data.emails)) throw new Error('Could not load the next page');

      const page = applyPendingMutations(data.emails as JmapEmail[]);
      setEmails((prev) => {
        const byId = new Map(prev.map((item) => [item.id, item]));
        for (const item of page) {
          const existing = byId.get(item.id);
          byId.set(item.id, existing && !existing.isSummaryOnly && item.isSummaryOnly
            ? { ...existing, folder: item.folder, isInSent: item.isInSent, isUnread: item.isUnread,
                isFlagged: item.isFlagged, snoozedUntil: item.snoozedUntil, threadMessageCount: item.threadMessageCount }
            : item);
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
  }, [fetchMailbox, applyPendingMutations, loadFolderEmails]);

  const serverSearchEmails = useCallback(async (query: string, append = false, sharedMailbox?: string, deliveryAddress?: string, background = false) => {
    const clean = query.trim();
    const address = sharedMailbox || deliveryAddress;
    const key = address ? JSON.stringify([address, clean]) : clean;
    const cursor = searchCursorRef.current;
    if (append && (cursor?.query !== key || !cursor.hasMore)) return false;
    if (background && (cursor?.query !== key || searchAbortRef.current)) return false;
    searchAbortRef.current?.abort();
    if (!append && !background) {
      searchCursorRef.current = null;
      setSearchPage(null);
      lastSearchParamsRef.current = key ? { query: clean, sharedMailbox, deliveryAddress } : null;
    }
    if (!key) return false;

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
    if (sharedMailbox) params.set('sharedMailbox', sharedMailbox);
    if (deliveryAddress) {
      const group = groupAliases.find(entry => entry.org_id === currentUser?.orgId &&
        normalizeAddresses([entry.group_email, ...(entry.aliases ?? [])]).includes(deliveryAddress));
      const addresses = group ? normalizeAddresses([group.group_email, ...(group.aliases ?? [])]) : [deliveryAddress];
      addresses.forEach(address => params.append('deliveryAddress', address));
    }
    if (!background) setMailSyncError(null);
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
          if (!background && res.status === 400 && typeof data.error === 'string') { setMailSyncError(data.error); return false; }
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
      searchCursorRef.current = { query: key, nextPosition, hasMore };
      const ids = (data.emails as JmapEmail[]).map(item => item.id);
      setSearchPage(previous => ({
        query: key, hasMore,
        ids: append && previous?.query === key ? [...new Set([...previous.ids, ...ids])] : ids,
      }));
      return nextPosition > position || data.emails.length > 0;
    } catch {
      if (!background && isCurrent()) setMailSyncError(append ? 'Could not load the next page. Try again.' : 'Could not load search results. Try again.');
      return false;
    } finally {
      if (searchAbortRef.current === abortController) searchAbortRef.current = null;
    }
  }, [fetchMailbox, groupAliases, currentUser?.orgId]);

  const updateUserSettings = useCallback(
    async (updates: Partial<UserMailSettings>, persistServer = true) => {
      const generation = authGenerationRef.current;
      const mutation = ++settingsMutationRef.current;
      const prev = userSettingsRef.current;
      let next: UserMailSettings = {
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
        if (generation !== authGenerationRef.current) return false;
        if (!response?.ok) {
          toast({ title: 'Mail settings could not be saved', description: 'Your changes can be retried.', variant: 'destructive' });
          return false;
        }
        const data = await response.json().catch(() => null);
        if (generation !== authGenerationRef.current) return false;
        if (mutation !== settingsMutationRef.current) {
          setSettingsRefresh(value => value + 1);
          return true;
        }
        if (data?.ok && data.settings) {
          next = { ...next, ...data.settings, pageSize: normalizeMailPageSize(data.settings.pageSize) };
        }
        ++settingsMutationRef.current;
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

  // Deferred organization directory load (groups & recipient suggestions) — never blocks home navigation
  const loadDeferredDirectory = useCallback(async (user: MailUserSession) => {
    const reqGen = authGenerationRef.current;
    const requestId = ++directoryRequestRef.current;
    const isCurrent = () => authGenerationRef.current === reqGen && directoryRequestRef.current === requestId;
    try {
      const res = await fetchMailbox('/api/mail/directory', { cache: 'no-store' });
      if (!isCurrent() || !res.ok) return;
      const data = await res.json();
      if (!isCurrent() || !data.ok) return;
      const recipients: DirectoryRecipient[] = [
        ...(Array.isArray(data.mailboxes) ? data.mailboxes.map((m: any) => ({
          name: m.displayName, email: m.primaryEmail, aliases: normalizeAddresses(m.aliases),
        })) : []),
        ...(Array.isArray(data.sharedMailboxes) ? data.sharedMailboxes.map((m: any) => ({
          name: m.displayName, email: m.email, aliases: normalizeAddresses(m.aliases),
        })) : []),
      ].filter(entry => typeof entry.email === 'string');
      setDirectory({ orgId: user.orgId, userId: user.userId, domains: normalizeAddresses(data.accountDomains), recipients });
      if (Array.isArray(data.groups)) {
        const domainId = `dom-${(user.email.split('@')[1] || 'revlet.me').replace(/[^a-zA-Z0-9]/g, '-')}`;
        const mappedGroups: GroupAlias[] = data.groups.map((g: any) => ({
          id: g.id,
          org_id: user.orgId,
          domain_id: domainId,
          group_email: g.groupEmail,
          aliases: normalizeAddresses(g.aliases),
          name: g.name,
          description: '',
          member_emails: [],
          memberCount: g.memberCount,
          isMember: g.isMember === true,
          created_at: '',
        }));
        setGroupAliases(previous => JSON.stringify(previous) === JSON.stringify(mappedGroups) ? previous : mappedGroups);
      }
    } catch {
      // Non-fatal
    }
  }, [fetchMailbox]);

  const sessionRequestRef = React.useRef(0);
  const syncAuthAndDirectory = useCallback(async () => {
    const request = ++sessionRequestRef.current;
    let generation = authGenerationRef.current;
    const isCurrent = () => request === sessionRequestRef.current && generation === authGenerationRef.current;
    const loadProfile = () => fetch('/api/auth/me', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    try {
      let res = await loadProfile();
      if (res.status === 503) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        if (!isCurrent()) return;
        res = await loadProfile();
      }
      if (!isCurrent()) return;
      if (res.status === 401 || res.status === 403) {
        setAuthUnavailable(false);
        const status = await res.json().catch(() => null);
        if (!isCurrent()) return;
        if (res.status === 401 && status?.reason) setSessionEndReason(mailSessionEndReason(status.reason));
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
        generation = authGenerationRef.current;
        await clearAllPrivateClientStorage();
        if (isCurrent()) broadcastAuthClear(mailSessionEndReason(status?.reason));
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (!isCurrent()) return;
        if (data.ok && data.user) {
          const user: MailUserSession = data.user;
          setAuthUnavailable(false);
          setSessionEndReason(null);
          if (user.mfaPending) {
            authGenerationRef.current += 1;
            verifiedAccountKeyRef.current = '';
            setCurrentUser(null);
            setEmails([]);
            return;
          }
          const currentIdentity = [user.orgId, user.userId, user.email.toLowerCase()];
          const accountPrefix = JSON.stringify(currentIdentity).slice(0, -1) + ',';
          const nextAccountKey = JSON.stringify([...currentIdentity, user.stalwartAccountId || null]);
          let previousAccount = verifiedAccountKeyRef.current;
          try { previousAccount ||= localStorage.getItem('revletmail_cache_owner') || ''; } catch {}
          if (previousAccount !== nextAccountKey) {
            // Account switched: reset in-memory state before hydrating new account
            generation = ++authGenerationRef.current;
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
            if (previousAccount && previousAccount !== currentIdentity.join('::') && !previousAccount.startsWith(accountPrefix)) {
              broadcastAuthClear('account_switch');
            }
            setGroupAliases([]);
            setDirectory(null);
            setUserSettings(DEFAULT_USER_SETTINGS);
            setOrgImapPopPolicy(DEFAULT_ORG_IMAP_POP_POLICY);
            userSettingsRef.current = DEFAULT_USER_SETTINGS;
            await clearAllPrivateClientStorage();
            if (!isCurrent()) return;
          }
          try { localStorage.setItem('revletmail_cache_owner', nextAccountKey); } catch {}
          verifiedAccountKeyRef.current = nextAccountKey;
          setCurrentUser((prev) =>
            prev && JSON.stringify(prev) === JSON.stringify(user) ? prev : user
          );

          const domainId = `dom-${(user.email.split('@')[1] || 'revlet.me').replace(/[^a-zA-Z0-9]/g, '-')}`;

          const userMailbox: Mailbox = {
            id: user.userId,
            org_id: user.orgId,
            domain_id: domainId,
            primary_email: user.email,
            display_name: (user.displayName && user.displayName.trim()) || user.email.split('@')[0],
            role: (user.role || 'MEMBER') as Mailbox['role'],
            department_group: user.orgUnitPath || '/',
            quota_bytes: 2147483648,
            used_bytes: 14500000,
            is_active: true,
            created_at: new Date().toISOString(),
          };

          const aliasAddresses = [...new Set((Array.isArray(user.aliases) ? user.aliases : [])
            .filter((address): address is string => typeof address === 'string')
            .map(address => address.trim().toLowerCase())
            .filter(address => address.includes('@') && address !== user.email.toLowerCase()))];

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
              (typeof window !== 'undefined'
                ? localStorage.getItem(`revlet_display_name_${user.email.toLowerCase()}`)
                : null) ||
              (user.displayName && user.displayName.trim()) ||
              existing?.display_name ||
              user.email.split('@')[0];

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

          // Update active aliases in real time
          setEmailAliases((prev) => {
            const previous = prev.filter(a => a.org_id === user.orgId && a.mailbox_id === user.userId);
            const aliases: EmailAlias[] = aliasAddresses.map(address => previous.find(a => a.alias_email === address) ?? {
              id: `alias-${user.orgId}-${user.userId}-${address}`,
              org_id: user.orgId,
              domain_id: domainId,
              mailbox_id: user.userId,
              alias_email: address,
              display_name: localStorage.getItem(`revlet_display_name_${address}`) || userMailbox.display_name,
              signature_html: localStorage.getItem(`revlet_signature_${address}`) || '',
              can_send_as: true,
              created_at: userMailbox.created_at,
            });
            const other = prev.filter(a => a.org_id !== user.orgId || a.mailbox_id !== user.userId);
            return [...aliases, ...other];
          });

          if (previousAccount === nextAccountKey) {
            void loadDeferredDirectory(user);
            setSettingsRefresh(value => value + 1);
          }
          return;
        }
      }
      setAuthUnavailable(true);
    } catch (err) {
      if (isCurrent()) setAuthUnavailable(true);
      console.warn('[RevletMailContext] Failed to sync session & directory:', err);
    }
  }, [loadDeferredDirectory]);

  const refreshMailbox = useCallback(async () => {
    lastLoadFailedRef.current = false;
    if (mailSyncError && !folderAbortRef.current) {
      await fetchLiveEmails();
    } else {
      await syncEmailDeltas();
    }
    if (lastLoadFailedRef.current) {
      throw new Error('Could not refresh mail');
    }
    await syncAuthAndDirectory();
  }, [mailSyncError, syncEmailDeltas, fetchLiveEmails, syncAuthAndDirectory]);

  const hasCurrentUser = Boolean(currentUser);
  // Refresh address assignments while the mailbox is open and when the user returns.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let lastSync = Date.now();
    const refreshDirectory = (event?: Event) => {
      const minimumInterval = event?.type === 'online' ? 0 : 60_000;
      if (document.hidden || !navigator.onLine || Date.now() - lastSync < minimumInterval) return;
      lastSync = Date.now();
      void syncAuthAndDirectory();
    };
    if (!hasCurrentUser) return;
    const timer = setInterval(() => refreshDirectory(), 300_000);
    document.addEventListener('visibilitychange', refreshDirectory);
    window.addEventListener('focus', refreshDirectory);
    window.addEventListener('online', refreshDirectory);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshDirectory);
      window.removeEventListener('focus', refreshDirectory);
      window.removeEventListener('online', refreshDirectory);
    };
  }, [hasCurrentUser, syncAuthAndDirectory]);

  useEffect(() => {
    if (!currentUser || currentUser.mfaPending) return;
    const reqGen = authGenerationRef.current;
    const mutation = settingsMutationRef.current;
    const controller = new AbortController();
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

    fetchMailbox('/api/mail/settings', { cache: 'no-store', signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (controller.signal.aborted || authGenerationRef.current !== reqGen) return;
        if (data?.ok && data.orgImapPopPolicy) {
          setOrgImapPopPolicy({
            externalClientsEnabled: data.orgImapPopPolicy.externalClientsEnabled !== false,
            allowUserOverride: data.orgImapPopPolicy.allowUserOverride !== false,
            enforcedSettings: data.orgImapPopPolicy.enforcedSettings || null,
          });
        }
        if (data?.ok && data.settings && settingsMutationRef.current === mutation) {
          const baseSettings = data.settings;
          const mergedTrusted = normalizeAddresses(baseSettings.trustedSenders);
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

    return () => controller.abort();
  }, [currentUser, fetchMailbox, settingsRefresh]);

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
    // 2. Defer org directory lookup so home never waits on org-wide reads
    const dirTimer = setTimeout(() => {
      if (authGenerationRef.current === reqGen) {
        void loadDeferredDirectory(currentUser);
      }
    }, 1500);

    // 4. Single SSE connection per signed-in account across tabs via Web Locks + BroadcastChannel
    let isUnmounted = false;
    let isLeader = false;
    let isSseConnected = false;
    let sseFailures = 0;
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

    const closeSse = () => {
      isSseConnected = false;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
    };

    const startLeaderSse = () => {
      if (isUnmounted || typeof EventSource === 'undefined' || document.hidden || !navigator.onLine || sseFailures >= 3) return;
      if (eventSource) eventSource.close();
      eventSource = new EventSource('/api/mail/events');
      eventSource.addEventListener('connected', () => {
        isSseConnected = true;
        sseFailures = 0;
        void syncEmailDeltas();
      });
      eventSource.addEventListener('mail-update', () => {
        isSseConnected = true;
        sseFailures = 0;
        void syncEmailDeltas().then(() => {
          const activeSearch = lastSearchParamsRef.current;
          if (activeSearch) {
            setTimeout(() => {
              const latest = lastSearchParamsRef.current;
              if (!isUnmounted && latest && latest.query === activeSearch.query &&
                  latest.sharedMailbox === activeSearch.sharedMailbox && latest.deliveryAddress === activeSearch.deliveryAddress) {
                void serverSearchEmails(latest.query, false, latest.sharedMailbox, latest.deliveryAddress, true);
              }
            }, 1500);
          }
        });
        try {
          syncChannel?.postMessage({ type: 'MAIL_UPDATE', ts: Date.now() });
        } catch {}
      });
      eventSource.addEventListener('stream-end', () => {
        isSseConnected = false;
        sseFailures = 0;
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }
        if (!isUnmounted && !document.hidden && navigator.onLine && !reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            startLeaderSse();
          }, 5_000);
        }
      });
      eventSource.onerror = () => {
        isSseConnected = false;
        sseFailures += 1;
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }
        if (!isUnmounted && !document.hidden && navigator.onLine && !reconnectTimer && sseFailures < 3) {
          const delayMs = sseFailures === 1 ? 15_000 : 45_000;
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            startLeaderSse();
          }, delayMs);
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
            isLeader = true;
            releaseLock = resolve;
            startLeaderSse();
          })
      );
    } else {
      isLeader = true;
      startLeaderSse();
    }

    // Reconcile deltas on network reconnect and pause/resume SSE when tab visibility changes
    let lastVisibilitySync = 0;
    const handleVisibilityOrOnline = () => {
      if (isUnmounted) return;
      if (document.hidden || !navigator.onLine) {
        closeSse();
        return;
      }
      if (isLeader && !eventSource) {
        startLeaderSse();
      }
      const now = Date.now();
      if (now - lastVisibilitySync < 10_000) return;
      lastVisibilitySync = now;
      void syncEmailDeltas();
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!isUnmounted && event.persisted) {
        void syncAuthAndDirectory();
        void syncEmailDeltas();
      }
    };
    // Fallback reconcile only when SSE is not connected.
    const reconcileTimer = setInterval(() => {
      if (!document.hidden && navigator.onLine && !isSseConnected) void syncEmailDeltas();
    }, 60_000);
    window.addEventListener('focus', handleVisibilityOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);
    window.addEventListener('offline', handleVisibilityOrOnline);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      isUnmounted = true;
      isLeader = false;
      clearTimeout(dirTimer);
      closeSse();
      if (releaseLock) releaseLock();
      if (syncChannel) {
        try {
          syncChannel.close();
        } catch {}
      }
      clearInterval(reconcileTimer);
      window.removeEventListener('focus', handleVisibilityOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
      window.removeEventListener('offline', handleVisibilityOrOnline);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [fetchMailbox, currentUser, loadDeferredDirectory, serverSearchEmails, syncEmailDeltas, syncAuthAndDirectory]);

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
    pendingMutationsRef.current.clear();
    dismissUndo();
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
  }, [dismissUndo]);

  // Purge legacy origin-wide localStorage snapshot on upgrade & listen for cross-tab auth invalidation
  useEffect(() => {
    purgeLegacyLocalStorageSnapshot();
    return subscribeAuthClear(reason => {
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
          const ended = reason === 'logout' || reason === 'account_switch' ? '' : `?sessionEnded=${mailSessionEndReason(reason)}`;
          window.location.href = `/login${ended}`;
        }
      });
    });
  }, []);

  const activeOrg = useMemo(() => ({
    id: currentUser?.orgId || '',
    name: currentUser?.orgName || '',
  }), [currentUser?.orgId, currentUser?.orgName]);
  const orgMailboxes = useMemo(() =>
    mailboxes.filter(mailbox => mailbox.org_id === activeOrg.id), [mailboxes, activeOrg.id]);
  const activeMailbox = orgMailboxes.find(mailbox => mailbox.id === currentUser?.userId) ?? EMPTY_MAILBOX;

  const orgEmailAliases = useMemo(
    () => emailAliases.filter((a) => a.org_id === activeOrg.id),
    [emailAliases, activeOrg.id]
  );

  const activeMailboxAliases = useMemo(
    () => orgEmailAliases.filter((a) => a.mailbox_id === activeMailbox?.id),
    [orgEmailAliases, activeMailbox?.id]
  );

  const activeDirectory = directory && directory.orgId === currentUser?.orgId &&
    directory.userId === currentUser?.userId ? directory : null;
  const accountDomains = useMemo(() => normalizeAddresses(
    currentUser?.accountDomains ?? activeDirectory?.domains ?? [currentUser?.orgDomain || currentUser?.email.split('@')[1]]
  ), [currentUser, activeDirectory]);
  const availableDomains = useMemo(() => new Set(accountDomains), [accountDomains]);
  const directoryRecipients = useMemo(() => (activeDirectory?.recipients ?? []).flatMap(recipient => {
    if (!availableDomains.has(recipient.email.split('@')[1]?.toLowerCase())) return [];
    return [{ ...recipient, aliases: recipient.aliases.filter(alias => availableDomains.has(alias.split('@')[1]?.toLowerCase())) }];
  }), [activeDirectory, availableDomains]);

  const orgGroupAliases = useMemo(
    () => groupAliases.flatMap(group => {
      if (group.org_id !== activeOrg.id || !availableDomains.has(group.group_email.split('@')[1]?.toLowerCase())) return [];
      return [{ ...group, aliases: (group.aliases ?? []).filter(alias => availableDomains.has(alias.split('@')[1]?.toLowerCase())) }];
    }),
    [groupAliases, activeOrg.id, availableDomains]
  );

  const activeMailboxGroups = useMemo(() => {
    if (!activeMailbox.id) return [];
    const addresses = new Set([activeMailbox.primary_email, ...activeMailboxAliases.map(alias => alias.alias_email)]
      .map(address => address.trim().toLowerCase()));
    return orgGroupAliases.filter((g) =>
      g.isMember ?? g.member_emails.some(m => typeof m === 'string' && addresses.has(m.trim().toLowerCase()))
    );
  }, [orgGroupAliases, activeMailbox, activeMailboxAliases]);

  const sharedMailboxes = useMemo<SharedMailboxAccess[]>(() => (currentUser?.sharedMailboxes || [])
    .filter(grant => typeof grant.email === 'string' &&
      ['FULL_ACCESS', 'READ_ONLY', 'SEND_AS'].includes(grant.accessLevel)), [currentUser?.sharedMailboxes]);

  // Sorted JMAP Identities (PRD 4.1.2: Primary email ALWAYS first, aliases + send-as shared mailboxes below)
  const sortedJmapIdentities = useMemo(() => {
    if (!activeMailbox.id) return [];
    const base = StalwartAdminService.resolveSortedJmapIdentities(
      activeMailbox,
      activeMailboxAliases
    );
    const existingEmails = new Set(base.map((i) => i.email.toLowerCase()));
    const grants = sharedMailboxGrantIndex(sharedMailboxes);
    const sharedIds: JmapIdentity[] = sharedMailboxes.flatMap(mailbox => {
      if (mailbox.accessLevel !== 'FULL_ACCESS' && mailbox.accessLevel !== 'SEND_AS') return [];
      return sharedMailboxAddresses(mailbox).flatMap((email, index) => {
        if (existingEmails.has(email) || grants.get(email)?.id !== mailbox.id) return [];
        existingEmails.add(email);
        return [{
          id: index === 0 ? `shared-${mailbox.id}` : `shared-${mailbox.id}-alias-${email}`,
          name: mailbox.displayName, email, isPrimary: false, mayDelete: false, htmlSignature: '', textSignature: '',
        }];
      });
    });
    return [...base, ...sharedIds];
  }, [activeMailbox, activeMailboxAliases, sharedMailboxes]);

  const activeMailboxEmails = useMemo(() => {
    if (!activeMailbox.id) return [];
    const primaryLower = activeMailbox.primary_email.toLowerCase();
    const aliasSet = new Set(
      activeMailboxAliases.map((a) => a.alias_email.toLowerCase())
    );
    const groupSet = new Set([
      ...activeMailboxGroups.flatMap(g => normalizeAddresses([g.group_email, ...(g.aliases ?? [])])),
      ...sharedMailboxes.filter(grant => grant.accessLevel !== 'SEND_AS').flatMap(sharedMailboxAddresses),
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
  }, [emails, activeMailbox, activeMailboxAliases, activeMailboxGroups, sharedMailboxes]);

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

    },
    [fetchMailbox, activeMailbox, currentUser, emailAliases]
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
    requestedIds: string[],
    action: 'move' | 'destroy' | 'star' | 'unstar' | 'read' | 'unread',
    folder?: JmapFolderRole,
    until?: string,
  ) => {
    const ids = [...new Set(requestedIds)];
    if (!ids.length) return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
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
        ...(folder ? {
          folder,
          isInSent: folder === 'sent' || (['inbox', 'archive', 'snoozed'].includes(folder) && item.isInSent),
          snoozedUntil: until || null,
        } : {}),
        ...(action === 'star' || action === 'unstar' ? { isFlagged: action === 'star' } : {}),
        ...(action === 'read' || action === 'unread' ? { isUnread: action === 'unread' } : {}),
      }];
    }));

    const updated = new Set<string>();
    let uncertain = false;
    let rejectionMessage: string | undefined;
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
        if (!res.ok && typeof data.error === 'string') rejectionMessage ??= data.error;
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
        for (const [id, email] of rejected) {
          const current = byId.get(id);
          if (action === 'destroy') {
            if (!current) byId.set(id, email);
          } else if (current) {
            byId.set(id, {
              ...current,
              ...(action === 'move' && current.folder === folder && current.snoozedUntil === (until || null)
                ? { folder: email.folder, isInSent: email.isInSent, snoozedUntil: email.snoozedUntil } : {}),
              ...((action === 'star' || action === 'unstar') && current.isFlagged === (action === 'star')
                ? { isFlagged: email.isFlagged } : {}),
              ...((action === 'read' || action === 'unread') && current.isUnread === (action === 'unread')
                ? { isUnread: email.isUnread } : {}),
            });
          }
        }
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
        description: rejectionMessage || 'Try again.',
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
      submissionUnconfirmed?: boolean;
      deliveryState?: 'delivered' | 'queued' | 'partial' | 'failed';
      failedRecipients?: Array<{ email: string; smtpReply?: string }>;
    }> => {
      if (!currentUser || currentUser.mfaPending) {
        return { ok: false, smtpMessage: 'Sign in again to send mail.' };
      }
      const selectedIdentity = sortedJmapIdentities.find(identity => identity.id === input.fromIdentityId);
      if (!selectedIdentity) {
        return { ok: false, smtpMessage: 'The selected sender is unavailable. Choose a different sender.' };
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { ok: false, smtpMessage: 'You are offline. Reconnect to send your message.' };
      }
      const generation = authGenerationRef.current;
      const { bodyText: fullPlainText, bodyHtml: composedBodyHtml } = buildOutboundMessageBody({
        bodyText: input.bodyText, bodyHtml: input.bodyHtml, quotedText: input.quotedText,
        signatureHtml: selectedIdentity.htmlSignature,
      });
      const cleanBodyText = input.bodyText.trimEnd();

      const targetDraftId = input.draftId === undefined ? composeState.draftId : input.draftId;
      let data;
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
        data = await res.json();
        if (!res.ok || !data.ok) {
          const smtpMessage = sanitizeUserError(data.error, 'Unable to send message right now.');

          return { ok: false, smtpMessage, submissionUnconfirmed: data.submissionUnconfirmed === true ||
            res.status >= 500 && data.submissionUnconfirmed !== false,
            deliveryState: data.deliveryState, failedRecipients: data.failedRecipients };
        }
      } catch {
        const smtpMessage = 'Could not confirm submission. Check Sent before trying again.';

        return { ok: false, smtpMessage, submissionUnconfirmed: true };
      }

      const smtpMessage = sanitizeUserError(data.smtpMessage, 'Submitted for delivery.');

      const result = {
        ok: true, smtpMessage,
        deliveryState: data.deliveryState as 'delivered' | 'queued' | 'partial' | 'failed' | undefined,
        failedRecipients: data.failedRecipients,
      };
      if (generation !== authGenerationRef.current) return result;

      if (targetDraftId) {
        setEmails(previous => previous.filter(email => email.id !== targetDraftId));
        setComposeState(previous => previous.draftId === targetDraftId ? { ...previous, draftId: null } : previous);
      }
      void clearCachedEmails();
      folderPageCursorRef.current.clear();
      loadedFoldersRef.current.clear();
      void fetchLiveEmails();
      const serverEmailId = typeof data.emailId === 'string' ? data.emailId : null;
      if (!serverEmailId) return result;

      const newSentMessage: JmapEmail = {
        id: serverEmailId,
        threadId: data.threadId || serverEmailId,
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
        isSummaryOnly: true,
      };

      setEmails((prev) => {
        const filtered = prev.filter((e) => e.id !== newSentMessage.id);
        return [newSentMessage, ...filtered];
      });

      return result;
    },
    [fetchMailbox, composeState.draftId, sortedJmapIdentities, currentUser, activeOrg, activeMailbox, fetchLiveEmails]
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
    (email: JmapEmail, mode?: 'reply' | 'reply_all', initialBodyText?: string) => {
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

      const replyToTargets = Array.isArray(email.replyTo) && email.replyTo.length > 0
        ? email.replyTo.map((r) => r.email.trim()).filter(Boolean)
        : [email.from.email];
      const targetToSet = new Set(replyToTargets.map((e) => e.toLowerCase()));
      const ownedEmails = new Set(sortedJmapIdentities.map((id) => id.email.trim().toLowerCase()));
      ownedEmails.add(matchedIdentity.email.toLowerCase());

      const replyCc: string[] = [];
      const seenCc = new Set<string>();
      if (isReplyAll) {
        const pushUniqueCc = (addrEmail: string) => {
          const eLow = (addrEmail || '').trim().toLowerCase();
          if (
            eLow &&
            !ownedEmails.has(eLow) &&
            !targetToSet.has(eLow) &&
            !seenCc.has(eLow)
          ) {
            seenCc.add(eLow);
            replyCc.push(addrEmail.trim());
          }
        };
        if (email.replyTo?.length) pushUniqueCc(email.from.email);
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
        to: replyToTargets,
        cc: replyCc,
        bcc: [],
        subject: reSubject,
        bodyText: initialBodyText || '',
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
      if (email.isSummaryOnly || email.bodyTruncated || (asAttachment && !email.blobId)) {
        const messages = await loadFullThread('', email.id, { byMessageId: true });
        const full = messages.find((message) => message.id === email.id && !message.isSummaryOnly);
        if (!full) {
          toast({ title: 'Could not load the full message to forward', variant: 'destructive' });
          return;
        }
        if (full.bodyTruncated && !asAttachment) {
          toast({ title: 'Message body is large; forwarding truncated inline preview (use Forward as attachment for full .eml)' });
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
            const query = new URLSearchParams({ messageId: email.id, blobId: attachment.blobId, name: attachment.name, inline: '1' });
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
        );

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
        fromIdentityId: matchedIdentity?.id || `unavailable:${draftEmail.from.email.toLowerCase()}`,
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
      const selectedId = draft.fromIdentityId
        ? sortedJmapIdentities.find(identity => identity.id === draft.fromIdentityId) : sortedJmapIdentities[0];
      if (!selectedId) return { ok: false };

      try {
        const generation = authGenerationRef.current;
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
        if (generation !== authGenerationRef.current) return { ok: false };
        if (res.ok && data.ok && data.draftId) {
          const newDraftId = data.draftId;
          const oldDraftId = data.previousDraftRetained ? null : draft.draftId;

          const updatedDraftEmail: JmapEmail = {
            id: newDraftId,
            threadId: `thr-draft-${newDraftId}`,
            mailboxId: activeMailbox?.id || 'mb-draft',
            orgId: activeOrg.id,
            folder: 'drafts',
            from: {
              name: selectedId?.name || currentUser?.displayName || currentUser?.email?.split('@')[0] || 'Me',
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
            return [updatedDraftEmail, ...prev.filter(email => email.id !== oldDraftId && email.id !== newDraftId)];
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

  const value = useMemo<RevletMailContextValue>(
    () => ({
      currentUser,
      isAuthLoading,
      authUnavailable,
      retrySession: syncAuthAndDirectory,
      logout,
      activeOrg,
      accountDomains,
      directoryRecipients,
      sessionEndReason,
      mailboxes,
      orgMailboxes,
      activeMailbox,
      orgEmailAliases,
      activeMailboxAliases,
      sortedJmapIdentities,
      updateIdentityProfile,
      orgGroupAliases,
      activeMailboxGroups,
      sharedMailboxes,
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
      orgImapPopPolicy,
      updateUserSettings,
      refreshMailbox,
      toggleEmailStar,
      toggleEmailRead,
      moveEmailToFolder,
      batchSnoozeEmails,
      unsnoozeEmails,
      batchActionEmails,
      permanentlyDeleteEmails,
      sendOutboundEmail,
      composeState,
      openComposeNew,
      openSmartReply,
      openSmartForward,
      openComposeDraft,
      saveDraft,
      discardDraft,
      closeCompose,
      updateComposeState,
    }),
    [
      currentUser,
      isAuthLoading,
      authUnavailable,
      syncAuthAndDirectory,
      logout,
      activeOrg,
      accountDomains,
      directoryRecipients,
      sessionEndReason,
      mailboxes,
      orgMailboxes,
      activeMailbox,
      orgEmailAliases,
      activeMailboxAliases,
      sortedJmapIdentities,
      updateIdentityProfile,
      orgGroupAliases,
      activeMailboxGroups,
      sharedMailboxes,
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
      orgImapPopPolicy,
      updateUserSettings,
      refreshMailbox,
      toggleEmailStar,
      toggleEmailRead,
      moveEmailToFolder,
      batchSnoozeEmails,
      unsnoozeEmails,
      batchActionEmails,
      permanentlyDeleteEmails,
      sendOutboundEmail,
      composeState,
      openComposeNew,
      openSmartReply,
      openSmartForward,
      openComposeDraft,
      saveDraft,
      discardDraft,
      closeCompose,
      updateComposeState,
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
