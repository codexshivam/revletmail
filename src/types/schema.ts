export type MailboxRole = 'ORG_ADMIN' | 'TEACHER' | 'STUDENT' | 'STAFF' | 'MEMBER';

// 3.3 mailboxes (Primary Accounts)
export interface Mailbox {
  id: string;
  org_id: string;
  domain_id: string;
  primary_email: string;
  display_name: string;
  role: MailboxRole;
  department_group: string;
  quota_bytes: number;
  used_bytes: number;
  is_active: boolean;
  signature_html?: string;
  created_at: string;
}

// 3.4 email_aliases (1-to-1 User Aliases & Send-As Identities)
export interface EmailAlias {
  id: string;
  org_id: string;
  domain_id: string;
  mailbox_id: string;
  alias_email: string;
  display_name: string;
  can_send_as: boolean;
  signature_html?: string;
  created_at: string;
}

// 3.5 group_aliases (1-to-Many Department / Mailing Lists)
export interface GroupAlias {
  aliases?: string[];
  id: string;
  org_id: string;
  domain_id: string;
  group_email: string;
  name: string;
  description?: string;
  member_emails: string[];
  memberCount?: number;
  isMember?: boolean;
  created_at: string;
}

// ============================================================================
// STALWART PRINCIPAL DIRECTORY & JMAP PROTOCOL TYPES (PRD SECTION 4)
// ============================================================================

export interface JmapIdentity {
  id: string;
  name: string; // Sender Display Name (e.g. "Office of the Principal")
  email: string; // Sender Address (e.g. "principal@apex.edu.np")
  replyTo?: { name?: string; email: string }[] | null;
  bcc?: { name?: string; email: string }[] | null;
  textSignature: string;
  htmlSignature: string;
  mayDelete: boolean;
  isPrimary: boolean; // Computed client/server flag ensuring primary_email is default
  aliasId?: string; // Links back to email_aliases.id if alias
}

export type JmapFolderRole =
  | 'inbox'
  | 'starred'
  | 'sent'
  | 'drafts'
  | 'spam'
  | 'trash'
  | 'archive'
  | 'snoozed';

export interface JmapEmailAddress {
  name: string;
  email: string;
  avatar?: string;
}

export interface JmapAttachment {
  blobId: string;
  name: string;
  type: string;
  size: number; // bytes
  cid?: string;
  disposition?: 'attachment' | 'inline';
  r2Sha256?: string; // Content-addressable SHA-256 hash in Cloudflare R2
  verificationToken?: string;
  sourceMessageId?: string;
}

export interface CalendarInviteData {
  uid: string;
  summary: string;
  start: string; // ISO string
  end: string; // ISO string
  location?: string;
  organizer?: string;
  status: 'ACCEPTED' | 'DECLINED' | 'TENTATIVE' | 'NEEDS_ACTION';
}

export interface EmailSecurityDetails {
  spf: 'PASS' | 'FAIL' | 'NEUTRAL' | 'NONE';
  dkim: 'PASS' | 'FAIL' | 'NONE';
  dmarc: 'PASS' | 'FAIL' | 'NONE';
  tlsVersion: string;
  cipher: string;
  authenticatedAs?: string;
  clientIp?: string;
}

export interface SnippetTemplate {
  id: string;
  title: string;
  shortcut: string;
  subjectPrefix?: string;
  body: string;
}

export interface VisualSieveRule {
  id: string;
  name: string;
  conditionField: 'from' | 'subject' | 'to' | 'body';
  conditionOperator: 'contains' | 'is' | 'starts_with';
  conditionValue: string;
  action: 'apply_folder' | 'mark_read' | 'star' | 'forward';
  actionTarget?: JmapFolderRole | string;
  is_active: boolean;
}

export interface ImapPopSettings {
  popStatus: 'disabled' | 'all' | 'from_now';
  popDeleteBehavior: 'keep' | 'mark_read' | 'archive' | 'delete';
  imapEnabled: boolean;
  imapAutoExpunge: boolean;
  imapExpungeAction: 'archive' | 'trash' | 'delete_forever';
  imapFolderSizeLimit: 'unlimited' | 1000 | 2000 | 5000 | 10000;
}

export interface OrgImapPopPolicy {
  externalClientsEnabled: boolean;
  allowUserOverride: boolean;
  enforcedSettings?: ImapPopSettings | null;
}

export interface UserMailSettings {
  pageSize: number;
  undoSendSeconds: number;
  defaultReplyMode: 'reply' | 'reply_all';
  keyboardShortcuts: boolean;
  conversationView: boolean;
  newestOnTop: boolean;
  readingPaneLayout: 'right' | 'bottom' | 'off';
  theme: 'light' | 'dark';
  desktopNotifications: boolean;
  trustedSenders: string[];
  blockedSenders: string[];
  imapPop?: ImapPopSettings;
}

// JMAP Email Message Object
export interface JmapEmail {
  id: string;
  blobId?: string;
  threadId: string;
  mailboxId: string; // Owner mailbox ID
  orgId: string;
  folder: JmapFolderRole;
  isInSent?: boolean;
  category?: 'primary' | 'updates' | 'promotions';
  listUnsubscribe?: string;
  dispositionNotificationTo?: string;
  readReceiptSent?: boolean;
  from: JmapEmailAddress;
  replyTo?: JmapEmailAddress[];
  to: JmapEmailAddress[];
  cc?: JmapEmailAddress[];
  bcc?: JmapEmailAddress[];
  deliveredTo: string; // Exact recipient address (could be primary, 1-to-1 alias, +tag subaddress, group list, or catch-all)
  aliasBadge?: {
    type: 'ALIAS_1TO1' | 'GROUP_LIST' | 'PLUS_TAG' | 'CATCH_ALL';
    address: string;
    label: string; // e.g. "to: admissions@apex.edu.np" or "list: faculty@apex.edu.np"
  } | null;
  subject: string;
  snippet: string;
  bodyText: string;
  bodyHtml: string;
  bodyTruncated?: boolean;
  receivedAt: string; // ISO timestamp
  snoozedUntil?: string | null;
  scheduledSendAt?: string | null;
  isUnread: boolean;
  isFlagged: boolean; // Starred — preserved during 21-day ephemeral purge!
  hasAttachment: boolean;
  attachments: JmapAttachment[];
  sizeBytes: number;
  isSummaryOnly?: boolean;
  threadMessageCount?: number;
  calendarInvite?: CalendarInviteData | null;
  securityDetails?: EmailSecurityDetails;
  headers?: {
    messageId: string;
    inReplyTo?: string[];
    references?: string[];
    sesConfigurationSet?: string;
    revletSubmissionId?: string;
    dkimResult?: 'PASS' | 'NONE';
    spfResult?: 'PASS' | 'SOFTFAIL';
  };
}
