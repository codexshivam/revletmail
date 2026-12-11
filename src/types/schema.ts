// ============================================================================
// REVLET MAIL — CORE DATABASE & JMAP TYPES (PRD SECTION 3 & 4)
// Zero-Billing Architecture with Multi-Level Email Aliasing
// ============================================================================

export type RetentionPolicy = 'EPHEMERAL_21D' | 'PERMANENT';
export type OrgStatus = 'ACTIVE' | 'OUTBOUND_PAUSED' | 'SUSPENDED';
export type DomainStatus = 'PENDING_DNS' | 'ACTIVE' | 'FAILED';
export type MailboxRole = 'ORG_ADMIN' | 'TEACHER' | 'STUDENT' | 'STAFF' | 'MEMBER';

// 3.1 organizations
export interface Organization {
  id: string;
  name: string;
  code: string; // e.g. REV-APEX01 (Revlet Org Identifier)
  retention_policy: RetentionPolicy;
  monthly_outbound_limit: number; // default 1000
  daily_outbound_limit: number; // default 100
  monthly_sent_count: number;
  daily_sent_count: number; // mirrored from Redis org:{org_id}:daily_sent
  storage_quota_bytes: number; // default 2147483648 (2 GB)
  storage_used_bytes: number;
  ses_bounce_rate: number; // auto-pause > 5.0%
  ses_complaint_rate: number;
  status: OrgStatus;
  created_at: string;
}

// 3.2 domains
export interface SesDkimToken {
  token: string;
  name: string; // {token}._domainkey.{domain}
  value: string; // {token}.dkim.amazonses.com
  verified: boolean;
}

export interface Domain {
  id: string;
  org_id: string;
  domain_name: string;
  catch_all_mailbox_id: string | null;
  mx_verified: boolean;
  ses_dkim_tokens: SesDkimToken[];
  ses_verified: boolean;
  spf_verified: boolean;
  status: DomainStatus;
  created_at: string;
}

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

export interface StalwartPrincipalCreatePayload {
  type: 'individual' | 'list' | 'group';
  name: string;
  description: string;
  emails: string[]; // First item MUST be primary_email, subsequent items are 1-to-1 aliases (+ "@domain.com" if catch-all)
  members?: string[]; // Used when type === 'list' or 'group'
  quota?: number;
  secrets?: string[];
}

export interface StalwartPrincipalPatchOperation {
  action: 'set' | 'addItem' | 'removeItem';
  field: 'emails' | 'members' | 'description' | 'quota' | 'type';
  value: string[] | string | number;
}

export interface StalwartSyncLog {
  id: string;
  org_id: string;
  timestamp: string;
  method: 'POST' | 'PATCH' | 'DELETE' | 'JMAP';
  endpoint: string;
  principal_name: string;
  payload: unknown;
  status_code: number;
  summary: string;
}

// JMAP Identity (RFC 8621 Section 6: Identity/get & Identity/set)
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

export interface OutboundDeliveryLog {
  id: string;
  org_id: string;
  timestamp: string;
  mailbox_id: string;
  from_email: string;
  from_display_name: string;
  used_alias: boolean;
  to_emails: string[];
  subject: string;
  status: 'DELIVERED_SES' | 'SUBMITTED' | 'PARTIAL_DELIVERY' | 'DELIVERY_FAILED' | 'SUBMISSION_UNCONFIRMED' | 'REJECTED';
  smtp_response: string;
}

export interface PurgeExecutionReport {
  id: string;
  executed_at: string;
  cutoff_iso: string;
  organizations_scanned: number;
  mailboxes_scanned: number;
  messages_purged: number;
  bytes_reclaimed_r2: number;
  starred_preserved: number;
  jmap_batch_log: {
    org_name: string;
    mailbox_email: string;
    purged_ids: string[];
  }[];
}

// JSContact (JMAP for Contacts / CardDAV)
export interface StalwartContact {
  id: string;
  name: {
    full: string;
    given?: string;
    family?: string;
  };
  emails: Array<{
    type?: 'work' | 'personal' | 'other';
    value: string;
    isPrimary?: boolean;
  }>;
  phones?: Array<{
    type?: 'mobile' | 'work' | 'home';
    value: string;
  }>;
  company?: string;
  jobTitle?: string;
  avatarUrl?: string;
  notes?: string;
  socialLinks?: Array<{
    platform: 'linkedin' | 'x' | 'github' | 'website';
    url: string;
  }>;
  addressBook: 'personal' | 'collected' | 'directory';
  createdAt: string;
  updatedAt: string;
}

// JSCalendar (JMAP for Calendars / CalDAV)
export interface StalwartCalendar {
  id: string;
  name: string;
  color: string;
  isPrimary?: boolean;
  isVisible?: boolean;
  description?: string;
}

export interface StalwartCalendarEvent {
  id: string;
  uid: string;
  title: string;
  description?: string;
  start: string; // ISO string
  end: string;   // ISO string
  allDay?: boolean;
  location?: string;
  meetUrl?: string;
  color?: string;
  calendarId: string;
  organizer: {
    name: string;
    email: string;
  };
  participants: Array<{
    name: string;
    email: string;
    status: 'ACCEPTED' | 'DECLINED' | 'TENTATIVE' | 'NEEDS_ACTION';
    role?: 'chair' | 'req-participant' | 'opt-participant';
  }>;
  sourceEmailThreadId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicBookingSlot {
  start: string;
  end: string;
  available: boolean;
}

