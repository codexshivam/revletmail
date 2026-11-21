// ============================================================================
// REVLET MAIL — INITIAL SEED DATA (MULTI-TENANT ZERO-BILLING PLATFORM)
// Includes:
//   - 2 Organizations (`Apex Institute of Technology` [EPHEMERAL_21D] & `Vanguard Cloud Labs` [PERMANENT])
//   - Custom Domains (`apex.edu.np`, `vanguard.io`) with AWS SES DKIM tokens & Catch-All routing
//   - Primary Mailboxes across Roles (`ORG_ADMIN`, `TEACHER`, `STUDENT`, `STAFF`, `MEMBER`)
//   - 1-to-1 Email Aliases & JMAP Send-As Identities (`admissions@`, `director@`, `support@`, `exams@`)
//   - 1-to-Many Group Distribution Lists (`faculty@`, `teachers@`, `class10@`, `all-staff@`)
//   - Realistic JMAP Email Threads demonstrating Alias Badges, Smart Reply-From, Plus-Addressing,
//     Group Fan-Out, Catch-All Delivery, and >21-Day Ephemeral Purge Candidates
// ============================================================================

import { AwsSesDnsService } from '@/services/mail-dns-service';
import {
  Domain,
  EmailAlias,
  GroupAlias,
  JmapEmail,
  Mailbox,
  Organization,
  OutboundDeliveryLog,
  PurgeExecutionReport,
  StalwartSyncLog,
  StalwartContact,
  StalwartCalendar,
  StalwartCalendarEvent,
} from '@/types/schema';

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600 * 1000).toISOString();
const daysAgo = (d: number) => new Date(Date.now() - d * 24 * 3600 * 1000).toISOString();
const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600 * 1000).toISOString();
const daysFromNow = (d: number) => new Date(Date.now() + d * 24 * 3600 * 1000).toISOString();

export const INITIAL_ORGANIZATIONS: Organization[] = [
  {
    id: 'org-apex-01',
    name: 'Apex Institute of Technology',
    code: 'REV-APEX01',
    retention_policy: 'EPHEMERAL_21D',
    monthly_outbound_limit: 1000,
    daily_outbound_limit: 100,
    monthly_sent_count: 342,
    daily_sent_count: 18,
    storage_quota_bytes: 2147483648, // 2 GB pooled
    storage_used_bytes: 440401920, // ~420 MB used
    ses_bounce_rate: 0.84,
    ses_complaint_rate: 0.02,
    status: 'ACTIVE',
    created_at: daysAgo(90),
  },
  {
    id: 'org-vanguard-02',
    name: 'Vanguard Cloud Systems',
    code: 'REV-VANG02',
    retention_policy: 'PERMANENT',
    monthly_outbound_limit: 5000,
    daily_outbound_limit: 500,
    monthly_sent_count: 1280,
    daily_sent_count: 46,
    storage_quota_bytes: 10737418240, // 10 GB pooled
    storage_used_bytes: 1932735283, // ~1.8 GB used
    ses_bounce_rate: 0.31,
    ses_complaint_rate: 0.0,
    status: 'ACTIVE',
    created_at: daysAgo(120),
  },
];

export const INITIAL_DOMAINS: Domain[] = [
  {
    id: 'dom-apex-edu',
    org_id: 'org-apex-01',
    domain_name: 'apex.edu.np',
    catch_all_mailbox_id: 'mb-shivam-principal',
    mx_verified: true,
    ses_dkim_tokens: AwsSesDnsService.generateSesDkimTokens('apex.edu.np', true),
    ses_verified: true,
    spf_verified: true,
    status: 'ACTIVE',
    created_at: daysAgo(88),
  },
  {
    id: 'dom-apex-alumni',
    org_id: 'org-apex-01',
    domain_name: 'alumni.apex.edu.np',
    catch_all_mailbox_id: null,
    mx_verified: true,
    ses_dkim_tokens: AwsSesDnsService.generateSesDkimTokens('alumni.apex.edu.np', false),
    ses_verified: false,
    spf_verified: true,
    status: 'PENDING_DNS',
    created_at: daysAgo(5),
  },
  {
    id: 'dom-vanguard-io',
    org_id: 'org-vanguard-02',
    domain_name: 'vanguard.io',
    catch_all_mailbox_id: 'mb-vanguard-admin',
    mx_verified: true,
    ses_dkim_tokens: AwsSesDnsService.generateSesDkimTokens('vanguard.io', true),
    ses_verified: true,
    spf_verified: true,
    status: 'ACTIVE',
    created_at: daysAgo(118),
  },
];

export const INITIAL_MAILBOXES: Mailbox[] = [
  {
    id: 'mb-shivam-principal',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    primary_email: 'shivam@apex.edu.np',
    display_name: 'Shivam Yadav',
    role: 'ORG_ADMIN',
    department_group: 'Administration',
    quota_bytes: 1073741824, // 1 GB
    used_bytes: 230686720, // 220 MB
    is_active: true,
    signature_html:
      '<div style="font-family: Inter, sans-serif; font-size: 13px; color: #0F172A;"><strong>Shivam Yadav</strong><br/><span style="color: #64748B;">Principal & Chief Systems Architect · Apex Institute of Technology</span></div>',
    created_at: daysAgo(88),
  },
  {
    id: 'mb-rahul-teacher',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    primary_email: 'rahul@apex.edu.np',
    display_name: 'Dr. Rahul Sharma',
    role: 'TEACHER',
    department_group: 'Computer Science',
    quota_bytes: 536870912, // 512 MB
    used_bytes: 98566144, // 94 MB
    is_active: true,
    signature_html:
      '<div style="font-family: Inter, sans-serif; font-size: 13px; color: #0F172A;"><strong>Dr. Rahul Sharma</strong><br/><span style="color: #64748B;">Head of Computer Science · Apex Institute</span></div>',
    created_at: daysAgo(80),
  },
  {
    id: 'mb-ananya-staff',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    primary_email: 'ananya@apex.edu.np',
    display_name: 'Ananya Verma',
    role: 'STAFF',
    department_group: 'Registrar & Finance',
    quota_bytes: 536870912,
    used_bytes: 67108864, // 64 MB
    is_active: true,
    signature_html:
      '<div style="font-family: Inter, sans-serif; font-size: 13px; color: #0F172A;"><strong>Ananya Verma</strong><br/><span style="color: #64748B;">Office of the Registrar · Apex Institute</span></div>',
    created_at: daysAgo(75),
  },
  {
    id: 'mb-aayush-student',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    primary_email: 'aayush.kc@apex.edu.np',
    display_name: 'Aayush K.C.',
    role: 'STUDENT',
    department_group: 'Grade 12 - Section A',
    quota_bytes: 268435456, // 256 MB
    used_bytes: 44040192, // 42 MB
    is_active: true,
    created_at: daysAgo(60),
  },
  {
    id: 'mb-priya-teacher',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    primary_email: 'priya.nair@apex.edu.np',
    display_name: 'Prof. Priya Nair',
    role: 'TEACHER',
    department_group: 'Mathematics',
    quota_bytes: 536870912,
    used_bytes: 51380224,
    is_active: true,
    created_at: daysAgo(58),
  },
  {
    id: 'mb-vanguard-admin',
    org_id: 'org-vanguard-02',
    domain_id: 'dom-vanguard-io',
    primary_email: 'ops@vanguard.io',
    display_name: 'Vanguard Infrastructure Ops',
    role: 'ORG_ADMIN',
    department_group: 'Platform SRE',
    quota_bytes: 2147483648,
    used_bytes: 640000000,
    is_active: true,
    created_at: daysAgo(118),
  },
];

// 3.4 email_aliases (1-to-1 User Aliases & JMAP Send-As Identities)
export const INITIAL_EMAIL_ALIASES: EmailAlias[] = [
  {
    id: 'alias-principal',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    mailbox_id: 'mb-shivam-principal',
    alias_email: 'principal@apex.edu.np',
    display_name: 'Office of the Principal',
    can_send_as: true,
    signature_html:
      '<div style="font-family: Inter, sans-serif; font-size: 13px; color: #0F172A;"><strong>Office of the Principal</strong><br/><span style="color: #64748B;">Apex Institute of Technology · Kathmandu, Nepal</span></div>',
    created_at: daysAgo(85),
  },
  {
    id: 'alias-admissions',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    mailbox_id: 'mb-shivam-principal',
    alias_email: 'admissions@apex.edu.np',
    display_name: 'Apex Admissions Desk',
    can_send_as: true,
    signature_html:
      '<div style="font-family: Inter, sans-serif; font-size: 13px; color: #0F172A;"><strong>Admissions & Enrollment Office</strong><br/><span style="color: #64748B;">Apex Institute · admissions@apex.edu.np</span></div>',
    created_at: daysAgo(84),
  },
  {
    id: 'alias-support',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    mailbox_id: 'mb-shivam-principal',
    alias_email: 'support@apex.edu.np',
    display_name: 'Apex IT Support Desk',
    can_send_as: true,
    signature_html:
      '<div style="font-family: Inter, sans-serif; font-size: 13px; color: #0F172A;"><strong>Revlet Institutional IT Support</strong><br/><span style="color: #64748B;">SLA Priority Tier 1 · support@apex.edu.np</span></div>',
    created_at: daysAgo(82),
  },
  {
    id: 'alias-exams',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    mailbox_id: 'mb-rahul-teacher',
    alias_email: 'exams@apex.edu.np',
    display_name: 'Controller of Examinations',
    can_send_as: true,
    created_at: daysAgo(70),
  },
  {
    id: 'alias-cs-hod',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    mailbox_id: 'mb-rahul-teacher',
    alias_email: 'hod.cs@apex.edu.np',
    display_name: 'Chair, Dept. of Computer Science',
    can_send_as: true,
    created_at: daysAgo(68),
  },
  {
    id: 'alias-registrar',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    mailbox_id: 'mb-ananya-staff',
    alias_email: 'registrar@apex.edu.np',
    display_name: 'Academic Registrar Office',
    can_send_as: true,
    created_at: daysAgo(65),
  },
  {
    id: 'alias-security-vanguard',
    org_id: 'org-vanguard-02',
    domain_id: 'dom-vanguard-io',
    mailbox_id: 'mb-vanguard-admin',
    alias_email: 'security@vanguard.io',
    display_name: 'Vanguard CERT & Security Response',
    can_send_as: true,
    created_at: daysAgo(110),
  },
];

// 3.5 group_aliases (1-to-Many Department / Mailing Lists)
export const INITIAL_GROUP_ALIASES: GroupAlias[] = [
  {
    id: 'grp-faculty',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    group_email: 'faculty@apex.edu.np',
    name: 'All Academic Faculty & Deans',
    description: '1-to-Many distribution list for faculty announcements and senate briefs',
    member_emails: [
      'shivam@apex.edu.np',
      'rahul@apex.edu.np',
      'priya.nair@apex.edu.np',
    ],
    created_at: daysAgo(78),
  },
  {
    id: 'grp-teachers',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    group_email: 'teachers@apex.edu.np',
    name: 'Teaching Staff Directory',
    description: 'Active classroom instructors and lab coordinators',
    member_emails: ['rahul@apex.edu.np', 'priya.nair@apex.edu.np'],
    created_at: daysAgo(76),
  },
  {
    id: 'grp-all-staff',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    group_email: 'all-staff@apex.edu.np',
    name: 'All Institutional Staff & Administration',
    description: 'Organization-wide broadcast list',
    member_emails: [
      'shivam@apex.edu.np',
      'rahul@apex.edu.np',
      'ananya@apex.edu.np',
      'priya.nair@apex.edu.np',
    ],
    created_at: daysAgo(74),
  },
  {
    id: 'grp-class12',
    org_id: 'org-apex-01',
    domain_id: 'dom-apex-edu',
    group_email: 'grade12@apex.edu.np',
    name: 'Grade 12 Cohort (2026)',
    description: 'Senior cohort mailing list',
    member_emails: ['aayush.kc@apex.edu.np', 'rahul@apex.edu.np'],
    created_at: daysAgo(50),
  },
];

// Realistic JMAP Emails showcasing:
// - 1-to-1 Alias routing (`to: admissions@apex.edu.np`, `to: principal@apex.edu.np`, `to: support@apex.edu.np`)
// - 1-to-Many Group List fan-out (`list: faculty@apex.edu.np`)
// - Plus-addressing (`to: shivam+board@apex.edu.np`)
// - Domain Catch-All (`catch-all: press-office@apex.edu.np`)
// - >21-Day Ephemeral Purge Candidates (unstarred 26d/29d old vs starred 28d old)
export const INITIAL_JMAP_EMAILS: JmapEmail[] = [
  {
    id: 'msg-101',
    threadId: 'thr-101',
    mailboxId: 'mb-shivam-principal',
    orgId: 'org-apex-01',
    folder: 'inbox',
    from: {
      name: 'Nabil Gurung (Prospective Applicant)',
      email: 'nabil.gurung@gmail.com',
    },
    to: [{ name: 'Apex Admissions Desk', email: 'admissions@apex.edu.np' }],
    deliveredTo: 'admissions@apex.edu.np',
    aliasBadge: {
      type: 'ALIAS_1TO1',
      address: 'admissions@apex.edu.np',
      label: 'to: admissions@',
    },
    subject: 'B.Sc. CSIT Fall 2026 Scholarship & Transfer Credit Inquiry',
    snippet:
      'Dear Admissions Office, I have attached my official Cambridge A-Level transcripts and would like to confirm if my transfer credits qualify for the Merit Fellowship...',
    bodyText: `Dear Admissions Office,\n\nI have attached my official Cambridge A-Level transcripts and would like to confirm if my transfer credits qualify for the Fall 2026 Merit Fellowship at Apex Institute of Technology.\n\nNotice how clicking "Reply" on this thread automatically selects "Apex Admissions Desk <admissions@apex.edu.np>" as your From identity via Smart Reply-From Matching.\n\nWarm regards,\nNabil Gurung\nApplicant ID: APX-2026-8841`,
    bodyHtml: `<p>Dear Admissions Office,</p><p>I have attached my official Cambridge A-Level transcripts and would like to confirm if my transfer credits qualify for the <strong>Fall 2026 Merit Fellowship</strong> at Apex Institute of Technology.</p><p><em>Tip: Clicking <strong>Reply</strong> on this message automatically pre-selects <code>Apex Admissions Desk &lt;admissions@apex.edu.np&gt;</code> in the Compose "From:" switcher.</em></p><p>Warm regards,<br/><strong>Nabil Gurung</strong><br/>Applicant ID: APX-2026-8841</p>`,
    receivedAt: hoursAgo(1.5),
    isUnread: true,
    isFlagged: true,
    hasAttachment: true,
    attachments: [
      {
        blobId: 'blob-r2-98fa21',
        name: 'Cambridge_ALevel_Transcript_NabilGurung.pdf',
        type: 'application/pdf',
        size: 1482900,
        r2Sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      },
    ],
    sizeBytes: 1512000,
    headers: {
      messageId: '<202611110615.nabil@gmail.com>',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
  {
    id: 'msg-102',
    threadId: 'thr-102',
    mailboxId: 'mb-shivam-principal',
    orgId: 'org-apex-01',
    folder: 'inbox',
    from: {
      name: 'Ministry of Education Accreditation Board',
      email: 'accreditation@moe.gov.np',
    },
    to: [{ name: 'Office of the Principal', email: 'principal@apex.edu.np' }],
    deliveredTo: 'principal@apex.edu.np',
    aliasBadge: {
      type: 'ALIAS_1TO1',
      address: 'principal@apex.edu.np',
      label: 'to: principal@',
    },
    subject: 'Annual Institutional Quality Assurance Audit Schedule — Q4 2026',
    snippet:
      'Official notice to the Office of the Principal regarding the upcoming digital infrastructure and curriculum accreditation review scheduled for November 24...',
    bodyText: `To the Office of the Principal,\n\nPlease find enclosed the final schedule for the Q4 2026 Institutional Quality Assurance Audit. Our panel will review laboratory facilities, digital governance, and faculty rosters on November 24, 2026.\n\nKindly reply from your official Office of the Principal identity confirming receipt.\n\nSincerely,\nSecretariat, Higher Education Accreditation Board`,
    bodyHtml: `<p>To the Office of the Principal,</p><p>Please find enclosed the final schedule for the <strong>Q4 2026 Institutional Quality Assurance Audit</strong>. Our panel will review laboratory facilities, digital governance, and faculty rosters on November 24, 2026.</p><p>Kindly reply from your official <code>principal@apex.edu.np</code> identity confirming receipt.</p><p>Sincerely,<br/><strong>Secretariat, Higher Education Accreditation Board</strong></p>`,
    receivedAt: hoursAgo(4),
    isUnread: true,
    isFlagged: false,
    hasAttachment: true,
    attachments: [
      {
        blobId: 'blob-r2-77ac12',
        name: 'MoE_Q4_Audit_Protocol_2026.pdf',
        type: 'application/pdf',
        size: 842100,
        r2Sha256: '8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4',
      },
    ],
    sizeBytes: 865000,
    headers: {
      messageId: '<202611110310.audit@moe.gov.np>',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
  {
    id: 'msg-103',
    threadId: 'thr-103',
    mailboxId: 'mb-shivam-principal',
    orgId: 'org-apex-01',
    folder: 'inbox',
    from: {
      name: 'Dr. Rahul Sharma',
      email: 'rahul@apex.edu.np',
    },
    to: [{ name: 'All Academic Faculty & Deans', email: 'faculty@apex.edu.np' }],
    deliveredTo: 'faculty@apex.edu.np',
    aliasBadge: {
      type: 'GROUP_LIST',
      address: 'faculty@apex.edu.np',
      label: 'list: faculty@',
    },
    subject: '[Faculty List] Finalized AI & Distributed Systems Syllabus for Semester VII',
    snippet:
      'Sent via the 1-to-Many faculty@apex.edu.np distribution list. All teaching members in Computer Science and Mathematics have received a fan-out copy...',
    bodyText: `Colleagues,\n\nI have uploaded the revised Semester VII Distributed Systems and Rust Systems Programming lab curriculum. Because this email was addressed to faculty@apex.edu.np (Stalwart "type": "list" principal), Stalwart automatically fanned out copies to every member mailbox in the faculty group.\n\nBest,\nDr. Rahul Sharma\nHead of Computer Science`,
    bodyHtml: `<p>Colleagues,</p><p>I have uploaded the revised Semester VII <strong>Distributed Systems &amp; Rust Systems Programming</strong> lab curriculum.</p><p>Because this email was addressed to <code>faculty@apex.edu.np</code> (a Stalwart <code>"type": "list"</code> principal), Stalwart automatically fanned out copies to every member mailbox in the group.</p><p>Best,<br/><strong>Dr. Rahul Sharma</strong><br/>Head of Computer Science</p>`,
    receivedAt: hoursAgo(9),
    isUnread: false,
    isFlagged: true,
    hasAttachment: false,
    attachments: [],
    sizeBytes: 48200,
    headers: {
      messageId: '<202611102200.rahul@apex.edu.np>',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
  {
    id: 'msg-104',
    threadId: 'thr-104',
    mailboxId: 'mb-shivam-principal',
    orgId: 'org-apex-01',
    folder: 'inbox',
    from: {
      name: 'Ananya Verma (Registrar)',
      email: 'registrar@apex.edu.np',
    },
    to: [{ name: 'Apex IT Support Desk', email: 'support@apex.edu.np' }],
    deliveredTo: 'support@apex.edu.np',
    aliasBadge: {
      type: 'ALIAS_1TO1',
      address: 'support@apex.edu.np',
      label: 'to: support@',
    },
    subject: 'Batch Provisioning Request: 45 Incoming Winter Transfer Students',
    snippet:
      'Hi IT Support, can we run the CSV Bulk Importer in the Org Admin Portal for the new winter transfer students and attach their department aliases?',
    bodyText: `Hi IT Support Desk,\n\nWe have 45 incoming winter transfer students ready for mailbox creation. Could we run the Bulk CSV Importer in the Org Admin Portal and attach role/department tags?\n\nThanks,\nAnanya Verma\nAcademic Registrar Office`,
    bodyHtml: `<p>Hi IT Support Desk,</p><p>We have 45 incoming winter transfer students ready for mailbox creation. Could we run the <strong>Bulk CSV Importer</strong> in the Org Admin Portal and attach role/department tags?</p><p>Thanks,<br/><strong>Ananya Verma</strong><br/>Academic Registrar Office</p>`,
    receivedAt: hoursAgo(19),
    isUnread: false,
    isFlagged: false,
    hasAttachment: false,
    attachments: [],
    sizeBytes: 32400,
    headers: {
      messageId: '<202611101400.registrar@apex.edu.np>',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
  {
    id: 'msg-105',
    threadId: 'thr-105',
    mailboxId: 'mb-shivam-principal',
    orgId: 'org-apex-01',
    folder: 'inbox',
    from: {
      name: 'Cloudflare R2 & Stalwart Telemetry',
      email: 'telemetry@revlet.me',
    },
    to: [{ name: 'Shivam Yadav (Board Tag)', email: 'shivam+board2026@apex.edu.np' }],
    deliveredTo: 'shivam+board2026@apex.edu.np',
    aliasBadge: {
      type: 'PLUS_TAG',
      address: 'shivam+board2026@apex.edu.np',
      label: 'to: shivam+board2026@',
    },
    subject: 'Subaddressing Verification: Native Plus-Addressing (+board2026) Active',
    snippet:
      'Delivered via Stalwart subaddressing (shivam+board2026@apex.edu.np -> shivam@apex.edu.np). Cloudflare R2 SHA-256 content deduplication ratio at 99.4%...',
    bodyText: `Revlet Mail Telemetry Report:\n\nThis message was addressed to shivam+board2026@apex.edu.np and routed automatically to shivam@apex.edu.np via Stalwart's native RFC 5233 subaddressing engine.\n\n• RocksDB Local NVMe FTS Index: Healthy (0.4ms query latency)\n• Cloudflare R2 Blob Storage: LZ4 compression + SHA-256 deduplication active\n• AWS SES v2 Outbound Relay: DKIM 2048-bit PASS`,
    bodyHtml: `<p><strong>Revlet Mail Telemetry Report:</strong></p><p>This message was addressed to <code>shivam+board2026@apex.edu.np</code> and routed automatically to <code>shivam@apex.edu.np</code> via Stalwart's native RFC 5233 subaddressing engine.</p><ul><li><strong>RocksDB Local NVMe FTS Index:</strong> Healthy (0.4ms query latency)</li><li><strong>Cloudflare R2 Blob Storage:</strong> LZ4 compression + SHA-256 deduplication active</li><li><strong>AWS SES v2 Outbound Relay:</strong> DKIM 2048-bit PASS</li></ul>`,
    receivedAt: daysAgo(2),
    isUnread: false,
    isFlagged: false,
    hasAttachment: false,
    attachments: [],
    sizeBytes: 28900,
    headers: {
      messageId: '<202611090800.telemetry@revlet.me>',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
  {
    id: 'msg-106',
    threadId: 'thr-106',
    mailboxId: 'mb-shivam-principal',
    orgId: 'org-apex-01',
    folder: 'inbox',
    from: {
      name: 'Himalayan Times Education Desk',
      email: 'editor@thehimalayantimes.com',
    },
    to: [{ name: 'Press Inquiries', email: 'press-enquiries@apex.edu.np' }],
    deliveredTo: 'press-enquiries@apex.edu.np',
    aliasBadge: {
      type: 'CATCH_ALL',
      address: 'press-enquiries@apex.edu.np',
      label: 'catch-all: press-enquiries@',
    },
    subject: 'Media Interview Request: National Robotics Olympiad Champions',
    snippet:
      'Routed via @apex.edu.np Catch-All rule to fallback mailbox shivam@apex.edu.np. We would love to feature your robotics team in our Sunday supplement...',
    bodyText: `Hello Apex Team,\n\nWe sent this email to press-enquiries@apex.edu.np (which does not exist as a standalone mailbox or explicit alias), and Stalwart's "@apex.edu.np" Catch-All principal rule routed it safely to your designated fallback mailbox!\n\nWe would love to feature your National Robotics Olympiad winners in this Sunday's edition.\n\nBest regards,\nEducation Desk`,
    bodyHtml: `<p>Hello Apex Team,</p><p>We sent this email to <code>press-enquiries@apex.edu.np</code> (an unmatched address on <code>@apex.edu.np</code>), and Stalwart's <strong>Domain Catch-All</strong> rule routed it safely to your designated fallback mailbox (<code>shivam@apex.edu.np</code>).</p><p>We would love to feature your National Robotics Olympiad winners in this Sunday's edition.</p><p>Best regards,<br/><strong>Education Desk</strong></p>`,
    receivedAt: daysAgo(4),
    isUnread: false,
    isFlagged: false,
    hasAttachment: false,
    attachments: [],
    sizeBytes: 35100,
    headers: {
      messageId: '<202611071120.press@himalayantimes.com>',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
  // > 21 Days Old — STARRED (Will be PRESERVED by the 21-Day Ephemeral Purge Worker!)
  {
    id: 'msg-107-starred-old',
    threadId: 'thr-107',
    mailboxId: 'mb-shivam-principal',
    orgId: 'org-apex-01',
    folder: 'inbox',
    from: {
      name: 'University Grants Commission',
      email: 'grants@ugcnepal.edu.np',
    },
    to: [{ name: 'Office of the Principal', email: 'principal@apex.edu.np' }],
    deliveredTo: 'principal@apex.edu.np',
    aliasBadge: {
      type: 'ALIAS_1TO1',
      address: 'principal@apex.edu.np',
      label: 'to: principal@',
    },
    subject: '[Permanent Charter] 2026–2030 Institutional Research Grant Award Letter',
    snippet:
      'STARRED 28 DAYS AGO — Protected from the 21-Day Ephemeral Storage Purge because isFlagged=true ($flagged keyword set in Stalwart JMAP)...',
    bodyText: `Official Charter Document (Received 28 days ago):\n\nBecause this email is Starred (isFlagged: true), the nightly 02:00 UTC 21-Day Ephemeral Storage Purge Worker automatically preserves this thread while purging unstarred messages older than 21 days.`,
    bodyHtml: `<p><strong>Official Charter Document (Received 28 days ago):</strong></p><p>Because this email is <strong>Starred (<code>isFlagged: true</code>)</strong>, the nightly <code>02:00 UTC</code> 21-Day Ephemeral Storage Purge Worker automatically preserves this thread while purging unstarred messages older than 21 days.</p>`,
    receivedAt: daysAgo(28),
    isUnread: false,
    isFlagged: true,
    hasAttachment: true,
    attachments: [
      {
        blobId: 'blob-r2-ugc2026',
        name: 'UGC_Research_Grant_Charter_2026.pdf',
        type: 'application/pdf',
        size: 2150400,
      },
    ],
    sizeBytes: 2180000,
    headers: {
      messageId: '<202610140900.grants@ugcnepal.edu.np>',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
  // > 21 Days Old — UNSTARRED #1 (Will be PURGED when the 21-Day Ephemeral Purge Worker runs!)
  {
    id: 'msg-108-expired-unstarred',
    threadId: 'thr-108',
    mailboxId: 'mb-shivam-principal',
    orgId: 'org-apex-01',
    folder: 'inbox',
    from: {
      name: 'Automated Library Digest',
      email: 'no-reply@library-vendor.com',
    },
    to: [{ name: 'Shivam Yadav', email: 'shivam@apex.edu.np' }],
    deliveredTo: 'shivam@apex.edu.np',
    aliasBadge: null,
    subject: '[Expired >21d Unstarred] Weekly Periodical Catalog Sync — October Batch',
    snippet:
      'Received 25 days ago and unstarred. Eligible for immediate destruction by the 21-Day Ephemeral Storage Engine (JMAP Email/query + Email/set #destroy)...',
    bodyText: `Routine automated catalog sync digest received 25 days ago.\n\nThis message is unstarred and older than 21 days under the EPHEMERAL_21D retention policy. Triggering the 21-Day Ephemeral Purge Worker in the Org Admin Portal will destroy this message and reclaim Cloudflare R2 blob space.`,
    bodyHtml: `<p>Routine automated catalog sync digest received <strong>25 days ago</strong>.</p><p>This message is <strong>unstarred</strong> and older than 21 days under the <code>EPHEMERAL_21D</code> retention policy. Triggering the 21-Day Ephemeral Purge Worker will destroy this message via JMAP <code>Email/set #destroy</code> and reclaim Cloudflare R2 blob storage.</p>`,
    receivedAt: daysAgo(25),
    isUnread: false,
    isFlagged: false,
    hasAttachment: false,
    attachments: [],
    sizeBytes: 412000,
    headers: {
      messageId: '<202610170400.digest@library-vendor.com>',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
  // > 21 Days Old — UNSTARRED #2 (Will be PURGED when the 21-Day Ephemeral Purge Worker runs!)
  {
    id: 'msg-109-expired-unstarred',
    threadId: 'thr-109',
    mailboxId: 'mb-shivam-principal',
    orgId: 'org-apex-01',
    folder: 'inbox',
    from: {
      name: 'Campus Cafeteria Vendor',
      email: 'billing@catering-partner.com.np',
    },
    to: [{ name: 'Apex Admissions Desk', email: 'admissions@apex.edu.np' }],
    deliveredTo: 'admissions@apex.edu.np',
    aliasBadge: {
      type: 'ALIAS_1TO1',
      address: 'admissions@apex.edu.np',
      label: 'to: admissions@',
    },
    subject: '[Expired >21d Unstarred] Orientation Refreshments Menu — Early October',
    snippet:
      'Received 31 days ago and unstarred. Queued for nightly JMAP Ephemeral 21-Day Purge...',
    bodyText: `Orientation refreshments menu from 31 days ago (unstarred). Eligible for nightly JMAP 21-Day Ephemeral Purge.`,
    bodyHtml: `<p>Orientation refreshments menu from <strong>31 days ago</strong> (unstarred). Eligible for nightly JMAP 21-Day Ephemeral Purge.</p>`,
    receivedAt: daysAgo(31),
    isUnread: false,
    isFlagged: false,
    hasAttachment: false,
    attachments: [],
    sizeBytes: 628000,
    headers: {
      messageId: '<202610111100.menu@catering-partner.com.np>',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
  // Sent item example showing Send-As alias usage
  {
    id: 'msg-110-sent',
    threadId: 'thr-110',
    mailboxId: 'mb-shivam-principal',
    orgId: 'org-apex-01',
    folder: 'sent',
    from: {
      name: 'Office of the Principal',
      email: 'principal@apex.edu.np',
    },
    to: [{ name: 'All Academic Faculty & Deans', email: 'faculty@apex.edu.np' }],
    deliveredTo: 'faculty@apex.edu.np',
    aliasBadge: {
      type: 'ALIAS_1TO1',
      address: 'principal@apex.edu.np',
      label: 'sent-as: principal@',
    },
    subject: 'Welcome to the Autumn 2026 Academic Session',
    snippet:
      'Dispatched via JMAP Identity/set using Send-As alias principal@apex.edu.np through AWS SES v2 outbound relay...',
    bodyText: `Dear Faculty,\n\nWelcome to the Autumn 2026 session. This message was dispatched from my "Office of the Principal <principal@apex.edu.np>" JMAP Identity.\n\nWarm regards,\nOffice of the Principal`,
    bodyHtml: `<p>Dear Faculty,</p><p>Welcome to the Autumn 2026 session. This message was dispatched from the <code>Office of the Principal &lt;principal@apex.edu.np&gt;</code> JMAP Send-As Identity.</p><p>Warm regards,<br/><strong>Office of the Principal</strong></p>`,
    receivedAt: daysAgo(1),
    isUnread: false,
    isFlagged: false,
    hasAttachment: false,
    attachments: [],
    sizeBytes: 24500,
    headers: {
      messageId: '<202611100900.principal@apex.edu.np>',
      sesConfigurationSet: 'revlet-ses-cfg-rev-apex01',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
  // Secondary mailbox (Dr. Rahul Sharma) inbox item so switching mailboxes in UI works seamlessly
  {
    id: 'msg-201-rahul',
    threadId: 'thr-201',
    mailboxId: 'mb-rahul-teacher',
    orgId: 'org-apex-01',
    folder: 'inbox',
    from: {
      name: 'Aayush K.C.',
      email: 'aayush.kc@apex.edu.np',
    },
    to: [{ name: 'Controller of Examinations', email: 'exams@apex.edu.np' }],
    deliveredTo: 'exams@apex.edu.np',
    aliasBadge: {
      type: 'ALIAS_1TO1',
      address: 'exams@apex.edu.np',
      label: 'to: exams@',
    },
    subject: 'Practical Exam Lab Slot Allocation — Grade 12 Computer Science',
    snippet:
      'Dear Controller of Examinations, requesting confirmation of Lab 3 slot timings for Section A...',
    bodyText: `Dear Controller of Examinations,\n\nCould you confirm the Lab 3 slot timings for Grade 12 Section A?\n\nRespectfully,\nAayush K.C.`,
    bodyHtml: `<p>Dear Controller of Examinations,</p><p>Could you confirm the Lab 3 slot timings for Grade 12 Section A?</p><p>Respectfully,<br/><strong>Aayush K.C.</strong></p>`,
    receivedAt: hoursAgo(3),
    isUnread: true,
    isFlagged: false,
    hasAttachment: false,
    attachments: [],
    sizeBytes: 19400,
    headers: {
      messageId: '<202611110400.aayush@apex.edu.np>',
      dkimResult: 'PASS',
      spfResult: 'PASS',
    },
  },
];

export const INITIAL_STALWART_SYNC_LOGS: StalwartSyncLog[] = [
  {
    id: 'sync-init-1',
    org_id: 'org-apex-01',
    timestamp: hoursAgo(2),
    method: 'PATCH',
    endpoint: '/api/principal/shivam%40apex.edu.np',
    principal_name: 'shivam@apex.edu.np',
    payload: [
      {
        action: 'set',
        field: 'emails',
        value: [
          'shivam@apex.edu.np',
          'principal@apex.edu.np',
          'admissions@apex.edu.np',
          'support@apex.edu.np',
          '@apex.edu.np',
        ],
      },
    ],
    status_code: 200,
    summary:
      'Synced principal emails [shivam@apex.edu.np, principal@apex.edu.np, admissions@apex.edu.np, support@apex.edu.np, @apex.edu.np]',
  },
  {
    id: 'sync-init-2',
    org_id: 'org-apex-01',
    timestamp: hoursAgo(5),
    method: 'POST',
    endpoint: '/api/principal',
    principal_name: 'faculty@apex.edu.np',
    payload: {
      type: 'list',
      name: 'faculty@apex.edu.np',
      description: 'All Academic Faculty & Deans',
      emails: ['faculty@apex.edu.np'],
      members: ['shivam@apex.edu.np', 'rahul@apex.edu.np', 'priya.nair@apex.edu.np'],
    },
    status_code: 200,
    summary: 'Provisioned 1-to-Many group list faculty@apex.edu.np (3 members)',
  },
];

export const INITIAL_DELIVERY_LOGS: OutboundDeliveryLog[] = [
  {
    id: 'dlv-init-1',
    org_id: 'org-apex-01',
    timestamp: hoursAgo(1),
    mailbox_id: 'mb-shivam-principal',
    from_email: 'principal@apex.edu.np',
    from_display_name: 'Office of the Principal',
    used_alias: true,
    to_emails: ['faculty@apex.edu.np'],
    subject: 'Welcome to the Autumn 2026 Academic Session',
    status: 'DELIVERED_SES',
    smtp_response:
      '250 2.0.0 OK <01020193-88fa120c-ses-ap-south-1.amazonaws.com> [X-SES-CONFIGURATION-SET: revlet-ses-cfg-rev-apex01]',
    ses_message_id: '01020193-88fa120c-ses-ap-south-1.amazonaws.com',
    ses_configuration_set: 'revlet-ses-cfg-rev-apex01',
  },
  {
    id: 'dlv-init-2',
    org_id: 'org-apex-01',
    timestamp: hoursAgo(3),
    mailbox_id: 'mb-shivam-principal',
    from_email: 'admissions@apex.edu.np',
    from_display_name: 'Apex Admissions Desk',
    used_alias: true,
    to_emails: ['applicant.ravi@gmail.com'],
    subject: 'Conditional Offer of Admission — Fall 2026 Cohort',
    status: 'DELIVERED_SES',
    smtp_response:
      '250 2.0.0 OK <01020193-41bc902e-ses-ap-south-1.amazonaws.com> [X-SES-CONFIGURATION-SET: revlet-ses-cfg-rev-apex01]',
    ses_message_id: '01020193-41bc902e-ses-ap-south-1.amazonaws.com',
    ses_configuration_set: 'revlet-ses-cfg-rev-apex01',
  },
  {
    id: 'dlv-init-3',
    org_id: 'org-apex-01',
    timestamp: hoursAgo(6),
    mailbox_id: 'mb-rahul-teacher',
    from_email: 'exams@apex.edu.np',
    from_display_name: 'Controller of Examinations',
    used_alias: true,
    to_emails: ['grade12@apex.edu.np'],
    subject: 'Midterm Assessment Seating Arrangement',
    status: 'DELIVERED_SES',
    smtp_response:
      '250 2.0.0 OK <01020193-19de551a-ses-ap-south-1.amazonaws.com> [X-SES-CONFIGURATION-SET: revlet-ses-cfg-rev-apex01]',
    ses_message_id: '01020193-19de551a-ses-ap-south-1.amazonaws.com',
    ses_configuration_set: 'revlet-ses-cfg-rev-apex01',
  },
];

export const INITIAL_PURGE_REPORTS: PurgeExecutionReport[] = [
  {
    id: 'purge-prev-night',
    executed_at: hoursAgo(10),
    cutoff_iso: daysAgo(21),
    organizations_scanned: 1,
    mailboxes_scanned: 5,
    messages_purged: 14,
    bytes_reclaimed_r2: 4820400,
    starred_preserved: 1,
    jmap_batch_log: [
      {
        org_name: 'Apex Institute of Technology',
        mailbox_email: 'shivam@apex.edu.np',
        purged_ids: ['msg-old-01', 'msg-old-02', 'msg-old-03'],
      },
    ],
  },
];

export const INITIAL_CONTACTS: StalwartContact[] = [
  {
    id: 'cnt-1',
    name: {
      full: 'Shivam Yadav',
      given: 'Shivam',
      family: 'Yadav',
    },
    emails: [
      { type: 'work', value: 'shivam@revlet.me', isPrimary: true },
      { type: 'personal', value: 'shivam.yadav@gmail.com' },
    ],
    phones: [{ type: 'mobile', value: '+977 9801234567' }],
    company: 'Revlet Mail',
    jobTitle: 'Founder & Lead Architect',
    notes: 'Handles core mail infra, Stalwart JMAP integration, and AWS SES DNS routing.',
    socialLinks: [
      { platform: 'github', url: 'https://github.com/codexshivam' },
      { platform: 'website', url: 'https://revlet.me/' },
    ],
    addressBook: 'directory',
    createdAt: daysAgo(30),
    updatedAt: daysAgo(2),
  },
  {
    id: 'cnt-2',
    name: {
      full: 'Priya Sharma',
      given: 'Priya',
      family: 'Sharma',
    },
    emails: [
      { type: 'work', value: 'admissions@apex.edu.np', isPrimary: true },
      { type: 'personal', value: 'priya.sharma99@gmail.com' },
    ],
    phones: [{ type: 'work', value: '+977 1 4481234' }],
    company: 'Apex Institute of Technology',
    jobTitle: 'Dean of Admissions & Student Affairs',
    notes: 'Primary coordinator for academic intake batches and entrance assessments.',
    socialLinks: [
      { platform: 'linkedin', url: 'https://linkedin.com/in/priya-sharma' },
    ],
    addressBook: 'personal',
    createdAt: daysAgo(25),
    updatedAt: daysAgo(5),
  },
  {
    id: 'cnt-3',
    name: {
      full: 'Michael Chen',
      given: 'Michael',
      family: 'Chen',
    },
    emails: [
      { type: 'work', value: 'm.chen@vanguard.io', isPrimary: true },
    ],
    phones: [{ type: 'mobile', value: '+1 (415) 890-1294' }],
    company: 'Vanguard Cloud Labs',
    jobTitle: 'VP Cloud Infrastructure',
    notes: 'Partner lead on multi-region Stalwart node replication and RocksDB tuning.',
    socialLinks: [
      { platform: 'x', url: 'https://x.com/mchen_cloud' },
      { platform: 'linkedin', url: 'https://linkedin.com/in/michael-chen-cloud' },
    ],
    addressBook: 'personal',
    createdAt: daysAgo(20),
    updatedAt: daysAgo(1),
  },
  {
    id: 'cnt-4',
    name: {
      full: 'Sarah Jenkins',
      given: 'Sarah',
      family: 'Jenkins',
    },
    emails: [
      { type: 'work', value: 'sarah.jenkins@acme-corp.com', isPrimary: true },
    ],
    company: 'Acme Enterprise Solutions',
    jobTitle: 'Lead Solutions Architect',
    notes: 'Evaluating Revlet Mail for client white-label deployments.',
    addressBook: 'personal',
    createdAt: daysAgo(14),
    updatedAt: daysAgo(3),
  },
  {
    id: 'cnt-5',
    name: {
      full: 'David Miller',
      given: 'David',
      family: 'Miller',
    },
    emails: [
      { type: 'work', value: 'david@strata-design.co', isPrimary: true },
    ],
    company: 'Strata Studio',
    jobTitle: 'Principal Product Designer',
    notes: 'Collaborated on the Superhuman-grade keyboard-first UX guidelines.',
    addressBook: 'personal',
    createdAt: daysAgo(12),
    updatedAt: daysAgo(4),
  },
  {
    id: 'cnt-6',
    name: {
      full: 'Ravi Verma (Applicant)',
      given: 'Ravi',
      family: 'Verma',
    },
    emails: [
      { type: 'personal', value: 'applicant.ravi@gmail.com', isPrimary: true },
    ],
    company: 'Applicant Cohort 2026',
    jobTitle: 'Prospective CS Student',
    notes: 'Auto-collected from outbound admission correspondence.',
    addressBook: 'collected',
    createdAt: hoursAgo(3),
    updatedAt: hoursAgo(3),
  },
];

export const INITIAL_CALENDARS: StalwartCalendar[] = [
  {
    id: 'cal-primary',
    name: 'Work',
    color: '#2563EB', // Blue
    isPrimary: true,
    isVisible: true,
    description: 'Default calendar for meetings, engineering syncs, and tasks.',
  },
  {
    id: 'cal-clients',
    name: 'Client Consultations',
    color: '#7C3AED', // Purple
    isVisible: true,
    description: 'Booking page scheduling slots and client demo calls.',
  },
  {
    id: 'cal-personal',
    name: 'Personal',
    color: '#059669', // Emerald
    isVisible: true,
    description: 'Private blocks and personal appointments.',
  },
];

export const INITIAL_CALENDAR_EVENTS: StalwartCalendarEvent[] = [
  {
    id: 'evt-1',
    uid: 'evt-stalwart-sync-01',
    title: 'Stalwart Architecture & JMAP Sync',
    description: 'Reviewing JSContact and JSCalendar schema endpoints, and AWS SES relay queue throughput.',
    start: hoursFromNow(2),
    end: hoursFromNow(3),
    calendarId: 'cal-primary',
    location: 'Google Meet',
    meetUrl: 'https://meet.google.com/rvl-mail-arch',
    color: '#2563EB',
    organizer: {
      name: 'Shivam Yadav',
      email: 'shivam@revlet.me',
    },
    participants: [
      { name: 'Shivam Yadav', email: 'shivam@revlet.me', status: 'ACCEPTED', role: 'chair' },
      { name: 'Michael Chen', email: 'm.chen@vanguard.io', status: 'ACCEPTED', role: 'req-participant' },
    ],
    createdAt: daysAgo(2),
    updatedAt: daysAgo(1),
  },
  {
    id: 'evt-2',
    uid: 'evt-client-onboarding-02',
    title: 'Acme Enterprise Onboarding',
    description: 'Custom domain DNS verification, SPF/DKIM validation, and CardDAV/CalDAV setup demo.',
    start: hoursFromNow(5),
    end: hoursFromNow(6),
    calendarId: 'cal-clients',
    location: 'Zoom / Online Meeting',
    meetUrl: 'https://zoom.us/j/912837482',
    color: '#7C3AED',
    organizer: {
      name: 'Shivam Yadav',
      email: 'shivam@revlet.me',
    },
    participants: [
      { name: 'Shivam Yadav', email: 'shivam@revlet.me', status: 'ACCEPTED', role: 'chair' },
      { name: 'Sarah Jenkins', email: 'sarah.jenkins@acme-corp.com', status: 'ACCEPTED', role: 'req-participant' },
    ],
    createdAt: daysAgo(1),
    updatedAt: hoursAgo(5),
  },
  {
    id: 'evt-3',
    uid: 'evt-design-walkthrough-03',
    title: 'Webmail Parity & Design Polish',
    description: 'Reviewing Superhuman keyboard interactions, theme contrasts, and drag-drop attachments.',
    start: daysFromNow(1),
    end: new Date(new Date(daysFromNow(1)).getTime() + 3600 * 1000).toISOString(),
    calendarId: 'cal-primary',
    location: 'Huddle Room / Online',
    meetUrl: 'https://meet.google.com/rvl-des-polish',
    color: '#2563EB',
    organizer: {
      name: 'Shivam Yadav',
      email: 'shivam@revlet.me',
    },
    participants: [
      { name: 'Shivam Yadav', email: 'shivam@revlet.me', status: 'ACCEPTED', role: 'chair' },
      { name: 'David Miller', email: 'david@strata-design.co', status: 'ACCEPTED', role: 'req-participant' },
    ],
    createdAt: daysAgo(3),
    updatedAt: daysAgo(1),
  },
  {
    id: 'evt-4',
    uid: 'evt-admissions-review-04',
    title: 'Fall 2026 Admissions Committee Review',
    description: 'Final review of international applicant portfolios and conditional offers.',
    start: daysFromNow(2),
    end: new Date(new Date(daysFromNow(2)).getTime() + 5400 * 1000).toISOString(),
    calendarId: 'cal-primary',
    location: 'Conference Room 201',
    color: '#059669',
    organizer: {
      name: 'Priya Sharma',
      email: 'admissions@apex.edu.np',
    },
    participants: [
      { name: 'Priya Sharma', email: 'admissions@apex.edu.np', status: 'ACCEPTED', role: 'chair' },
      { name: 'Shivam Yadav', email: 'shivam@revlet.me', status: 'ACCEPTED', role: 'req-participant' },
    ],
    createdAt: daysAgo(4),
    updatedAt: daysAgo(2),
  },
];

