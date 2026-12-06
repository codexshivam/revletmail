import crypto from 'crypto';
import { getMailSubjectError } from '@/lib/mail-subject';
import {
  buildJmapBlobUrl,
  callStalwartJmap as callStalwartJmapRaw,
  getJmapSessionMetadata,
  getStalwartConfig,
  resolveStalwartAccountIdForSession,
  stalwartFetch,
} from '@/lib/mail-server-client';
import { evaluateOutboundGovernance, emitSiemAuditEvent } from '@/lib/governance-engine';

async function callStalwartJmap(methodCalls: [string, Record<string, unknown>, string][]): Promise<any[]> {
  const data = await callStalwartJmapRaw(methodCalls);
  return Array.isArray(data?.methodResponses) ? data.methodResponses : [];
}

export const MAX_SES_RECIPIENTS = 50;
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const MAX_COMBINED_ATTACHMENTS_BYTES = 18 * 1024 * 1024; // 18 MB combined per message

export function fitsOutboundMessageSize(
  text: string, html: string, subject: string, recipientCount: number, attachments: Array<{ size: number }>,
) {
  // Include transfer encoding, MIME headers, and line breaks in the transport budget.
  const bytes = Buffer.byteLength(text) * 3 + Buffer.byteLength(html) * 3 +
    Buffer.byteLength(subject) * 3 + recipientCount * 320 + 4096 +
    attachments.reduce((total, attachment) => {
      const encoded = Math.ceil(attachment.size / 3) * 4;
      return total + encoded + Math.ceil(encoded / 76) * 2 + 1024;
    }, 0);
  return bytes <= 25 * 1024 * 1024;
}

export interface VerifiedAttachmentInput {
  blobId: string;
  name: string;
  type: string;
  size?: number;
  cid?: string;
  disposition?: 'inline' | 'attachment';
  verificationToken?: string;
  sourceMessageId?: string;
}

export interface RecipientDeliveryOutcome {
  email: string;
  state: 'delivered' | 'queued' | 'failed';
  smtpReply?: string;
}

export interface OutboundSubmissionResult {
  ok: boolean;
  status: number;
  error?: string;
  retryable?: boolean;
  quarantined?: boolean;
  emailId?: string;
  threadId?: string;
  submissionId?: string;
  deliveryState?: 'delivered' | 'queued' | 'partial' | 'failed';
  smtpMessage?: string;
  recipientStatus?: RecipientDeliveryOutcome[];
  failedRecipients?: RecipientDeliveryOutcome[];
}

function getSigningSecret(): string {
  return (
    process.env.REVLET_MAIL_INTERNAL_SECRET ||
    process.env.REVLET_SESSION_SECRET ||
    ''
  ).trim();
}

export function signAttachmentMeta(meta: {
  blobId: string;
  accountId: string;
  ownerEmail: string;
  name: string;
  type: string;
  size: number;
}): string | null {
  const secret = getSigningSecret();
  if (!secret) return null;
  const payload = Buffer.from(
    JSON.stringify({
      b: meta.blobId,
      a: meta.accountId,
      o: meta.ownerEmail.toLowerCase(),
      n: meta.name,
      t: meta.type,
      s: meta.size,
      i: Date.now(),
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAttachmentMeta(
  token: string | undefined,
  expectedOwnerEmail: string
): { blobId: string; accountId: string; name: string; type: string; size: number } | null {
  if (!token || typeof token !== 'string') return null;
  const secret = getSigningSecret();
  if (!secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  try {
    const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (String(parsed.o || '').toLowerCase() !== expectedOwnerEmail.toLowerCase()) return null;
    if (!parsed.b || !Number.isSafeInteger(parsed.s) || parsed.s < 0) return null;
    return {
      blobId: String(parsed.b),
      accountId: String(parsed.a || ''),
      name: String(parsed.n || 'attachment'),
      type: String(parsed.t || 'application/octet-stream'),
      size: parsed.s,
    };
  } catch {
    return null;
  }
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function rewriteInlineImagesToCid(
  html: string,
  attachments: Array<{ blobId: string; cid?: string; disposition?: string }>
): string {
  if (!html) return html;
  let next = html;
  for (const att of attachments) {
    if (att.disposition !== 'inline' || !att.cid) continue;
    const cleanCid = att.cid.replace(/^<|>$/g, '');
    if (!/^[a-zA-Z0-9._@+-]{1,256}$/.test(cleanCid)) continue;
    const encodedBlob = encodeURIComponent(att.blobId);
    // Replace any img src pointing to /api/mail/attachments?blobId=<blobId>... with cid:<cid>
    const escapedBlob = encodedBlob.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const srcPattern = new RegExp(
      `src=(["'])(?:https?:\\/\\/[^"'\\s]+)?\\/api\\/mail\\/attachments\\?[^"']*blobId=${escapedBlob}[^"']*\\1`,
      'gi'
    );
    next = next.replace(srcPattern, `src="cid:${cleanCid}"`);
  }
  // Also rewrite any img tag carrying data-cid="<cid>" whose src still points to /api/mail/attachments
  next = next.replace(
    /<img\b([^>]*?)\bdata-cid=(["'])([^"']+)\2([^>]*?)>/gi,
    (full, before, _q, cidVal, after) => {
      const cid = String(cidVal).replace(/^<|>$/g, '');
      if (!/^[a-zA-Z0-9._@+-]{1,256}$/.test(cid) ||
          !attachments.some(att => att.disposition === 'inline' && att.cid === cid)) return full;
      const attrs = `${before} ${after}`.replace(
        /\bsrc=(["'])[^"']*\1/i,
        `src="cid:${cid}"`
      );
      return `<img${attrs}>`;
    }
  );
  return next;
}

export async function verifyLiveSenderAuthorization(params: {
  orgId: string;
  userId?: string;
  ownerEmail: string;
  requestedFromEmail: string;
}): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  displayName?: string;
  stalwartAccountId?: string;
}> {
  const controlPlaneUrl = (
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  ).replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  if (!internalSecret) {
    return { ok: false, status: 500, error: 'Control plane configuration missing.' };
  }

  const query = new URLSearchParams({
    orgId: params.orgId,
    email: params.ownerEmail.toLowerCase(),
  });
  if (params.userId) query.set('userId', params.userId);

  try {
    const res = await fetch(`${controlPlaneUrl}/api/mail/v1/session?${query.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${internalSecret}` },
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 403 || res.status === 404 || (res.ok && data.ok === true && data.active === false)) {
      return { ok: false, status: 403, error: 'Mailbox or organization email service is no longer active.' };
    }
    if (!res.ok || data.ok !== true || data.active !== true || !data.mailbox?.primaryEmail) {
      return { ok: false, status: 503, error: 'Could not verify live sender permissions. Please try again.' };
    }

    const mb = data.mailbox || {};
    const primary = String(mb.primaryEmail || params.ownerEmail).toLowerCase().trim();
    const aliases: string[] = Array.isArray(mb.aliases)
      ? mb.aliases.map((a: string) => String(a).toLowerCase().trim())
      : [];
    const shared: string[] = Array.isArray(data.mailbox?.sharedMailboxes)
      ? data.mailbox?.sharedMailboxes
          .filter((sm: any) => sm?.accessLevel === 'FULL_ACCESS' || sm?.accessLevel === 'SEND_AS')
          .map((sm: any) => String(sm.email || '').toLowerCase().trim())
      : [];

    const allowed = new Set([primary, ...aliases, ...shared]);
    const requested = params.requestedFromEmail.toLowerCase().trim();
    if (!allowed.has(requested)) {
      return {
        ok: false,
        status: 403,
        error:
          'Selected sender address is no longer authorized for this account. Choose an available sender.',
      };
    }

    return {
      ok: true,
      status: 200,
      displayName: String(mb.displayName || '').trim() || undefined,
      stalwartAccountId: typeof mb.stalwartAccountId === 'string' ? mb.stalwartAccountId : undefined,
    };
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Could not verify live sender permissions. Please try again.',
    };
  }
}

export interface ResolvedAttachment {
  blobId: string;
  name: string;
  type: string;
  size: number;
  cid?: string;
  disposition: 'inline' | 'attachment';
  verificationToken?: string;
  filenameVerified: boolean;
}

/**
 * Resolves attachment ownership, size, and content type strictly from either:
 * 1. An HMAC-signed server verificationToken bound to (accountId, ownerEmail, blobId), OR
 * 2. A direct server-side probe against Stalwart's JMAP blob store scoped to the sender's accountId.
 * Never trusts client-supplied size, type, or blob ownership for unsigned attachments.
 */
export async function resolveAuthoritativeAttachments(params: {
  attachments?: VerifiedAttachmentInput[];
  accountId: string;
  ownerEmail: string;
}): Promise<
  | { ok: true; attachments: ResolvedAttachment[] }
  | { ok: false; status: number; error: string }
> {
  const inputList = (params.attachments || []).filter(
    (a) => a && typeof a.blobId === 'string' && a.blobId.trim()
  );
  if (inputList.length === 0) {
    return { ok: true, attachments: [] };
  }

  let downloadTemplate: string | undefined;
  let fetchedSession = false;
  const { authHeader } = getStalwartConfig();

  const resolved: ResolvedAttachment[] = [];
  let combinedBytes = 0;

  for (const rawAtt of inputList) {
    const rawBlobId = rawAtt.blobId.trim();
    const rawName = String(rawAtt.name || 'attachment').replace(/[\x00-\x1f\x7f/\\]/g, '_').trim().slice(0, 200) || 'attachment';
    if (!/^[a-zA-Z0-9._:-]{1,256}$/.test(rawBlobId) || rawBlobId === '.' || rawBlobId === '..')
      return { ok: false, status: 400, error: 'Invalid attachment identifier.' };
    const verified = verifyAttachmentMeta(rawAtt.verificationToken, params.ownerEmail);

    let blobId: string;
    let name = rawName;
    let type: string;
    let size: number;
    let tokenToKeep: string | undefined;

    if (rawAtt.verificationToken) {
      if (!verified || (verified.accountId && verified.accountId !== params.accountId)) {
        return {
          ok: false,
          status: 403,
          error: `Attachment "${rawName}" failed ownership verification. Please re-upload it.`,
        };
      }
      blobId = verified.blobId;
      name = verified.name;
      type = verified.type;
      size = verified.size;
      tokenToKeep = rawAtt.verificationToken;
    } else {
      // Unsigned attachment (e.g., carried from an existing draft/forward): verify directly on Stalwart
      if (!fetchedSession) {
        fetchedSession = true;
        try {
          const meta = await getJmapSessionMetadata();
          downloadTemplate = meta?.downloadUrl;
        } catch {
          // Use default Stalwart download path
        }
      }

      const probeUrl = buildJmapBlobUrl(
        downloadTemplate,
        `/jmap/download/${encodeURIComponent(params.accountId)}/${encodeURIComponent(rawBlobId)}/${encodeURIComponent(rawName)}`,
        {
          accountId: params.accountId,
          blobId: rawBlobId,
          name: rawName,
          type: 'application/octet-stream',
        }
      );

      try {
        const verifyMessage = typeof rawAtt.sourceMessageId === 'string' && rawAtt.sourceMessageId.length <= 256;
        if (verifyMessage) {
          const messages = await callStalwartJmap([
            ['Email/get', { accountId: params.accountId, ids: [rawAtt.sourceMessageId],
              properties: ['id', 'blobId', 'size', 'attachments'] }, 'original'],
          ]);
          const message = messages.find(([method, , call]) => method === 'Email/get' && call === 'original')?.[1]?.list?.[0];
          const original = message?.blobId === rawBlobId;
          const part = original ? message : message?.attachments?.find((part: any) => part.blobId === rawBlobId);
          if (!part || !Number.isSafeInteger(part.size) || part.size < 0) {
            return { ok: false, status: 403, error: 'The source email attachment could not be verified.' };
          }
          size = part.size;
          name = original ? (rawName.toLowerCase().endsWith('.eml') ? rawName : `${rawName}.eml`) : String(part.name || 'attachment').slice(0, 200);
          type = original ? 'message/rfc822' : String(part.type || 'application/octet-stream');
        } else {
          const probe = await stalwartFetch(probeUrl, { method: 'HEAD', headers: { Authorization: authHeader } });
          const header = (response: typeof probe, key: string) => {
            const value = response.headers[key];
            return Array.isArray(value) ? value[0] : value;
          };
          const rawLength = header(probe, 'content-length');
          const knownLength = probe.ok && typeof rawLength === 'string' && /^\d+$/.test(rawLength)
            ? Number(rawLength) : undefined;
          if (typeof knownLength === 'number' && Number.isSafeInteger(knownLength) && knownLength > 0) {
            size = knownLength;
            type = (header(probe, 'content-type') || '').split(';')[0].trim() || 'application/octet-stream';
          } else {
            const download = await stalwartFetch(probeUrl, { method: 'GET', headers: { Authorization: authHeader }, timeoutMs: 20000 });
            if (!download.ok || !download.body) {
              return { ok: false, status: 403, error: `Attachment "${rawName}" could not be verified on this mailbox.` };
            }
            const reader = download.body.getReader();
            const deadline = setTimeout(() => { void reader.cancel().catch(() => {}); }, 15000);
            const started = Date.now();
            size = 0;
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                size += value.byteLength;
                if (size > MAX_ATTACHMENT_BYTES) {
                  return { ok: false, status: 413, error: `Attachment "${rawName}" exceeds the per-file limit.` };
                }
              }
              if (Date.now() - started >= 15000) throw new Error('Attachment verification timed out');
            } finally {
              clearTimeout(deadline);
              await reader.cancel().catch(() => {});
            }
            type = (header(download, 'content-type') || '').split(';')[0].trim() || 'application/octet-stream';
          }
        }
        blobId = rawBlobId;
        tokenToKeep =
          signAttachmentMeta({
            blobId,
            accountId: params.accountId,
            ownerEmail: params.ownerEmail,
            name,
            type,
            size,
          }) || undefined;
      } catch {
        return {
          ok: false,
          status: 503,
          error: `Could not verify attachment "${rawName}" with mail server. Please retry.`,
        };
      }
    }

    if (size > MAX_ATTACHMENT_BYTES) {
      return {
        ok: false,
        status: 413,
        error: `Attachment "${name}" exceeds the 15 MB per-file limit.`,
      };
    }
    combinedBytes += size;
    if (combinedBytes > MAX_COMBINED_ATTACHMENTS_BYTES) {
      return {
        ok: false,
        status: 413,
        error: 'Combined attachment size exceeds the 18 MB message limit.',
      };
    }

    const cid = typeof rawAtt.cid === 'string' ? rawAtt.cid.replace(/^<|>$/g, '') : '';
    if (rawAtt.cid !== undefined && !/^[a-zA-Z0-9._@+-]{1,256}$/.test(cid)) {
      return { ok: false, status: 400, error: 'Invalid attachment content ID.' };
    }
    resolved.push({
      blobId,
      name,
      type,
      size,
      ...(cid ? { cid } : {}),
      filenameVerified: Boolean(verified || rawAtt.sourceMessageId),
      disposition: rawAtt.disposition === 'inline' ? 'inline' : 'attachment',
      ...(tokenToKeep ? { verificationToken: tokenToKeep } : {}),
    });
  }

  return { ok: true, attachments: resolved };
}

export async function submitOutboundMail(params: {
  orgId: string;
  actorUid: string;
  ownerEmail: string;
  accountId?: string | null;
  fromEmail: string;
  fromName?: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  inReplyTo?: string[];
  references?: string[];
  attachments?: VerifiedAttachmentInput[];
  requestReadReceipt?: boolean;
  submissionId?: string;
  draftId?: string | null;
}): Promise<OutboundSubmissionResult> {
  const address = /^[^\s<>@,;]+@[^\s<>@,;]+$/;
  const recipientLists = [params.to, params.cc ?? [], params.bcc ?? []];
  if ([params.inReplyTo, params.references].some(list => list !== undefined && (!Array.isArray(list) || list.length > 100))) {
    return { ok: false, status: 400, error: 'Invalid message references.' };
  }
  const headerValues = [params.fromName ?? '', params.subject, ...(params.inReplyTo ?? []), ...(params.references ?? [])];
  if (recipientLists.some(list => !Array.isArray(list) || list.some(value => typeof value !== 'string' || !address.test(value.trim()))) ||
      !address.test(params.fromEmail) || headerValues.some(value => typeof value !== 'string' || /[\r\n\0]/.test(value))) {
    return { ok: false, status: 400, error: 'Invalid message address or header.' };
  }
  const cleanTo = Array.from(new Set(params.to.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'))));
  const cleanCc = Array.from(new Set((params.cc || []).map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'))));
  const cleanBcc = Array.from(new Set((params.bcc || []).map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'))));
  const allRecipients = Array.from(new Set([...cleanTo, ...cleanCc, ...cleanBcc]));

  if (allRecipients.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'At least one valid recipient email address (To, Cc, or Bcc) is required.',
    };
  }

  const subjectError = getMailSubjectError(params.subject);
  if (subjectError) {
    return { ok: false, status: 400, error: subjectError };
  }

  if (allRecipients.length > MAX_SES_RECIPIENTS) {
    return { ok: false, status: 400, error: `Use no more than ${MAX_SES_RECIPIENTS} recipients per message.` };
  }
  const senderEmail = params.fromEmail.trim().toLowerCase();

  // 1. Live sender & mailbox permission verification against Revlet Control Plane
  const liveAuth = await verifyLiveSenderAuthorization({
    orgId: params.orgId,
    userId: params.actorUid,
    ownerEmail: params.ownerEmail,
    requestedFromEmail: senderEmail,
  });
  if (!liveAuth.ok) {
    return {
      ok: false,
      status: liveAuth.status,
      retryable: liveAuth.status === 503,
      error: liveAuth.error,
    };
  }

  const senderName =
    (params.fromName && params.fromName.trim()) ||
    liveAuth.displayName ||
    senderEmail.split('@')[0];

  // 2. Resolve Stalwart account first so all attachments are strictly bound to this mailbox
  const accountId = await resolveStalwartAccountIdForSession({
    orgId: params.orgId, userId: params.actorUid, email: params.ownerEmail, stalwartAccountId: liveAuth.stalwartAccountId,
  }).catch(() => null);
  if (!accountId || params.accountId && params.accountId !== accountId) {
    return {
      ok: false,
      status: 503,
      retryable: true,
      error: 'Could not verify the mailbox on the mail server.',
    };
  }

  // 3. Resolve & verify attachments from signed tokens or directly from Stalwart blob store
  const attResult = await resolveAuthoritativeAttachments({
    attachments: params.attachments,
    accountId,
    ownerEmail: params.ownerEmail,
  });
  if (!attResult.ok) {
    return {
      ok: false,
      status: attResult.status,
      retryable: attResult.status === 503,
      error: attResult.error,
    };
  }
  const resolvedAttachments = attResult.attachments;

  const finalSubject = params.subject.trim() || '(No Subject)';
  const rawText = params.bodyText || '';
  const rawHtmlBase =
    params.bodyHtml && params.bodyHtml.trim()
      ? params.bodyHtml
      : `<div style="font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; line-height: 1.6; color: #0f172a; white-space: pre-wrap;">${escapeHtml(
          rawText
        )}</div>`;
  const cidRewrittenHtml = rewriteInlineImagesToCid(rawHtmlBase, resolvedAttachments);

  // 4. Enforce organization DLP & transport governance using server-verified attachment metadata
  const gov = await evaluateOutboundGovernance({
    orgId: params.orgId,
    actorUid: params.actorUid,
    senderEmail,
    recipients: allRecipients,
    to: cleanTo,
    cc: cleanCc,
    bcc: cleanBcc,
    subject: finalSubject,
    bodyText: rawText,
    bodyHtml: cidRewrittenHtml,
    attachments: resolvedAttachments,
  });
  if (!gov.allowed) {
    return {
      ok: false,
      status: gov.policyUnavailable ? 503 : 403,
      retryable: Boolean(gov.policyUnavailable),
      quarantined: Boolean(gov.quarantined),
      error: gov.blockReason || 'Message blocked by organization DLP/Transport policy.',
    };
  }

  const finalText = gov.bodyText;
  const finalHtml = gov.bodyHtml;

  const metaResponses = await callStalwartJmap([
    ['Mailbox/get', { accountId, ids: null }, 'mb'],
    ['Identity/get', { accountId, ids: null }, 'id'],
  ]).catch(() => null);
  if (!metaResponses) return { ok: false, status: 503, retryable: true, error: 'Mail server metadata is unavailable.' };
  const mbList: any[] =
    metaResponses.find((r: any) => r[0] === 'Mailbox/get' && r[2] === 'mb')?.[1]?.list || [];
  const idList: any[] =
    metaResponses.find((r: any) => r[0] === 'Identity/get' && r[2] === 'id')?.[1]?.list || [];

  const sentMb =
    mbList.find((m) => (m.role || '').toLowerCase() === 'sent') ||
    mbList.find((m) => (m.name || '').toLowerCase().includes('sent')) ||
    mbList.find((m) => (m.role || '').toLowerCase() === 'inbox') ||
    mbList[0];
  const sentMailboxId = sentMb?.id || 'e';

  let matchedIdentity = idList.find((i) => (i.email || '').toLowerCase() === senderEmail);
  if (!matchedIdentity && senderEmail) {
    try {
      const createIdRes = await callStalwartJmap([
        [
          'Identity/set',
          {
            accountId,
            create: { newId: { name: senderName, email: senderEmail } },
          },
          'cid',
        ],
      ]);
      const createdIdObj = createIdRes.find(
        (r: any) => r[0] === 'Identity/set' && r[2] === 'cid'
      )?.[1]?.created?.newId;
      if (createdIdObj?.id) {
        matchedIdentity = { id: createdIdObj.id, email: senderEmail, name: senderName };
      }
    } catch {
      // Fall back to primary identity
    }
  }
  const identityId = matchedIdentity?.id || idList[0]?.id || 'b';

  if (!fitsOutboundMessageSize(finalText, finalHtml, finalSubject, allRecipients.length, resolvedAttachments)) {
    return { ok: false, status: 413, error: 'This message is too large once encoded. Reduce attachments or the message body.' };
  }

  // 5. Idempotent Outbound Quota check (deduplicated via stable submissionId)
  const controlPlaneUrl = (
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  ).replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  if (!internalSecret) {
    return { ok: false, status: 500, error: 'Outbound quota service configuration missing.' };
  }

  const stableSubmissionId =
    (params.submissionId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.submissionId) ? params.submissionId : '') ||
    `sub-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}`;

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(params.orgId)) {
    return { ok: false, status: 400, error: 'Invalid organization identifier.' };
  }
  const markerPayload = `v2.${params.orgId}.${stableSubmissionId}`;
  const submissionMarker = `${markerPayload}.${crypto.createHmac('sha256', internalSecret).update(`ses:${markerPayload}`).digest('hex')}`;
  const legacyMarker = `${stableSubmissionId}.${crypto.createHmac('sha256', internalSecret).update(`ses:${params.orgId}:${stableSubmissionId}`).digest('hex')}`;
  async function recoverAcceptedSubmission() {
    const filter = { operator: 'OR', conditions: [submissionMarker, legacyMarker]
      .map(marker => ({ header: ['X-Revlet-Submission', marker] })) };
    const results = await callStalwartJmap([
      ['Email/query', { accountId, filter, limit: 2 }, 'recoveryQuery'],
      ['Email/get', { accountId, '#ids': { resultOf: 'recoveryQuery', name: 'Email/query', path: '/ids' },
        properties: ['id', 'threadId', 'header:X-Revlet-Submission:asText'] }, 'recoveryEmails'],
    ]);
    const matches = results.find(([name, , tag]) => name === 'Email/get' && tag === 'recoveryEmails')?.[1]?.list;
    const email = Array.isArray(matches) && matches.find(item =>
      [submissionMarker, legacyMarker].includes(item['header:X-Revlet-Submission:asText']));
    if (!email?.id) return null;
    const submissions = await callStalwartJmap([
      ['EmailSubmission/query', { accountId, filter: { emailIds: [email.id] }, limit: 2 }, 'recoverySubmission'],
    ]);
    const ids = submissions.find(([name, , tag]) => name === 'EmailSubmission/query' && tag === 'recoverySubmission')?.[1]?.ids;
    if (!Array.isArray(ids) || ids.length !== 1) return null;
    return { emailId: email.id, threadId: email.threadId, jmapSubmissionId: ids[0] };
  }

  try {
    const quotaRes = await fetch(`${controlPlaneUrl}/api/mail/v1/quota`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internalSecret}`,
      },
      body: JSON.stringify({
        orgId: params.orgId,
        fromEmail: senderEmail,
        recipientCount: allRecipients.length,
        submissionId: stableSubmissionId,
        actorUid: params.actorUid,
        ownerEmail: params.ownerEmail,
        recipients: allRecipients,
        webmailReservation: true,
      }),
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    const quotaData = await quotaRes.json().catch(() => ({}));
    if (!quotaRes.ok || quotaData.ok !== true) {
      return {
        ok: false,
        status: quotaRes.status >= 400 && quotaRes.status < 600 ? quotaRes.status : 503,
        error:
          quotaData.smtpMessage ||
          quotaData.error ||
          'Outbound email quota exceeded or email service paused.',
        retryable: quotaRes.ok || quotaRes.status >= 500 || quotaRes.status === 429 && quotaData.smtpCode === 451,
      };
    }

    // Reconcile idempotent replays BEFORE touching Stalwart so retries never send duplicates
    if (quotaData.idempotentReplay === true) {
      const rec = quotaData.submissionRecord || {};
      if (rec.submissionStatus === 'submitted') {
        return {
          ok: true,
          status: 200,
          emailId: rec.emailId || undefined,
          threadId: rec.threadId || rec.emailId || undefined,
          submissionId: rec.jmapSubmissionId || stableSubmissionId,
          deliveryState: rec.deliveryState || 'queued',
          smtpMessage: rec.smtpMessage || `Queued for delivery (${allRecipients.join(', ')})`,
          ...(Array.isArray(rec.recipientStatus) ? { recipientStatus: rec.recipientStatus } : {}),
          ...(Array.isArray(rec.failedRecipients) && rec.failedRecipients.length > 0
            ? { failedRecipients: rec.failedRecipients }
            : {}),
        };
      }
      if (rec.submissionStatus === 'failed') {
        return { ok: false, status: 422, error: rec.error || 'This submission was rejected.' };
      }
      if (!rec.canStartDispatch) {
        const recovered = await recoverAcceptedSubmission().catch(() => null);
        if (recovered) {
          await fetch(`${controlPlaneUrl}/api/mail/v1/quota`, {
            method: 'PATCH', signal: AbortSignal.timeout(4000),
            headers: { Authorization: `Bearer ${internalSecret}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ orgId: params.orgId, submissionId: stableSubmissionId,
              submissionStatus: 'submitted', deliveryState: 'queued', ...recovered }),
          }).catch(() => null);
          return { ok: true, status: 200, emailId: recovered.emailId, threadId: recovered.threadId,
            submissionId: recovered.jmapSubmissionId, deliveryState: 'queued' };
        }
        return {
          ok: false,
          status: 409,
          retryable: true,
          error:
            'This message submission is already in progress or awaiting confirmation. Check your Sent folder before retrying.',
        };
      }
    }
  } catch {
    return {
      ok: false,
      status: 503,
      retryable: true,
      error: 'Outbound quota verification unavailable. Please try again.',
    };
  }

  const dispatchClaim = crypto.randomUUID();
  const updateDispatch = (action: 'beginDispatch' | 'releaseDispatch') => fetch(`${controlPlaneUrl}/api/mail/v1/quota`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${internalSecret}` },
    body: JSON.stringify({ orgId: params.orgId, submissionId: stableSubmissionId, action, dispatchClaim }),
    signal: AbortSignal.timeout(4000),
  });
  const dispatch = await updateDispatch('beginDispatch').catch(() => null);
  if (!dispatch?.ok) {
    // No Stalwart request has been started, including when the claim response was lost.
    if (dispatch?.status !== 409) await updateDispatch('releaseDispatch').catch(() => null);
    return {
      ok: false, status: dispatch?.status === 409 ? 409 : 503, retryable: true,
      error: 'Could not confirm permission to submit this message. Retry to check its status.',
    };
  }

  const persistSubmissionOutcome = async (outcome: {
    submissionStatus: 'submitted' | 'failed';
    emailId?: string;
    threadId?: string;
    jmapSubmissionId?: string;
    deliveryState?: string;
    smtpMessage?: string;
    recipientStatus?: RecipientDeliveryOutcome[];
    failedRecipients?: RecipientDeliveryOutcome[];
    error?: string;
  }) => {
    await fetch(`${controlPlaneUrl}/api/mail/v1/quota`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internalSecret}`,
      },
      body: JSON.stringify({
        orgId: params.orgId,
        submissionId: stableSubmissionId,
        dispatchClaim,
        ...outcome,
      }),
      signal: AbortSignal.timeout(4000),
    }).catch(() => {});
  };

  // 6. Create message in Sent Items & submit via RFC 8621 JMAP (textBody + htmlBody + attachments)
  const toObjs = cleanTo.map((email) => ({ name: email.split('@')[0], email }));
  const ccObjs = cleanCc.length > 0 ? cleanCc.map((email) => ({ name: email.split('@')[0], email })) : undefined;
  const bccObjs = cleanBcc.length > 0 ? cleanBcc.map((email) => ({ name: email.split('@')[0], email })) : undefined;
  const inReplyTo = (params.inReplyTo || []).map((v) => v.trim().replace(/^<|>$/g, '')).filter(Boolean);
  const references = (params.references || []).map((v) => v.trim().replace(/^<|>$/g, '')).filter(Boolean);

  const jmapAttachments = resolvedAttachments.map((a) => ({
    blobId: a.blobId,
    type: a.type,
    name: a.name,
    ...(a.cid ? { cid: a.cid } : {}),
    disposition: a.disposition,
  }));

  let dispatchReleased = false;
  const submitResponses = await callStalwartJmap([
    [
      'Email/set',
      {
        accountId,
        create: {
          msg1: {
            mailboxIds: { [sentMailboxId]: true },
            keywords: { $seen: true },
            from: [{ name: senderName, email: senderEmail }],
            ...(senderEmail !== params.ownerEmail.toLowerCase()
              ? { replyTo: [{ name: senderName, email: senderEmail }] }
              : {}),
            ...(toObjs.length > 0 ? { to: toObjs } : {}),
            ...(ccObjs ? { cc: ccObjs } : {}),
            ...(bccObjs ? { bcc: bccObjs } : {}),
            ...(inReplyTo.length > 0 ? { inReplyTo } : {}),
            ...(references.length > 0 ? { references } : {}),
            ...(params.requestReadReceipt ? { 'header:Disposition-Notification-To': senderEmail } : {}),
            subject: finalSubject,
            'header:X-Revlet-Submission': submissionMarker,
            bodyValues: {
              text: { value: finalText },
              html: { value: finalHtml },
            },
            textBody: [{ partId: 'text', type: 'text/plain' }],
            htmlBody: [{ partId: 'html', type: 'text/html' }],
            ...(jmapAttachments.length > 0 ? { attachments: jmapAttachments } : {}),
          },
        },
      },
      'c1',
    ],
    [
      'EmailSubmission/set',
      {
        accountId,
        create: {
          sub1: {
            identityId,
            emailId: '#msg1',
            envelope: {
              mailFrom: { email: senderEmail },
              rcptTo: allRecipients.map((email) => ({ email })),
            },
          },
        },
      },
      's1',
    ],
  ]).catch(async (error: unknown) => {
    const cause = (error as { cause?: { code?: string } } | null)?.cause?.code;
    if (cause && ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT'].includes(cause)) {
      const released = await updateDispatch('releaseDispatch').catch(() => null);
      dispatchReleased = released?.ok === true;
    }
    return null;
  });
  if (!submitResponses) return { ok: false, status: dispatchReleased ? 503 : 409, retryable: true,
    error: dispatchReleased ? 'Could not connect to the mail server. Retry to send this message.'
      : 'Delivery is awaiting confirmation. Retry this submission to check its status.' };

  const emailSetData = submitResponses.find((r: any) => r[0] === 'Email/set' && r[2] === 'c1')?.[1];
  const subSetData = submitResponses.find((r: any) => r[0] === 'EmailSubmission/set' && r[2] === 's1')?.[1];

  const createdMsg = emailSetData?.created?.msg1;
  let createdSub = subSetData?.created?.sub1;

  if (!createdMsg?.id) {
    const errDesc =
      emailSetData?.notCreated?.msg1?.description ||
      emailSetData?.notCreated?.msg1?.type ||
      'Mail server rejected message creation.';
    await persistSubmissionOutcome({ submissionStatus: 'failed', error: String(errDesc) });
    return { ok: false, status: 502, error: String(errDesc) };
  }

  if (!createdSub?.id && subSetData?.notCreated?.sub1 && senderEmail !== params.ownerEmail.toLowerCase()) {
    // Shared Mailbox fallback: submit with authenticated delegate envelope on the same domain
    const fbRes = await callStalwartJmap([
      [
        'EmailSubmission/set',
        {
          accountId,
          create: {
            subFallback: {
              emailId: createdMsg.id,
              identityId: idList[0]?.id || identityId,
              envelope: {
                mailFrom: { email: params.ownerEmail.toLowerCase() },
                rcptTo: allRecipients.map((email) => ({ email })),
              },
            },
          },
        },
        'sFallback',
      ],
    ]).catch(() => null);
    if (!fbRes) return { ok: false, status: 409, retryable: true,
      error: 'Delivery is awaiting confirmation. Retry this submission to check its status.' };
    createdSub = fbRes.find((r: any) => r[2] === 'sFallback')?.[1]?.created?.subFallback;
  }

  if (!createdSub?.id && !subSetData?.notCreated?.sub1) {
    return { ok: false, status: 409, retryable: true, error: 'The mail server has not confirmed delivery.' };
  }
  if (!createdSub?.id) {
    // Submission itself was rejected before queueing — clean up the unsent Sent copy
    await callStalwartJmap([['Email/set', { accountId, destroy: [createdMsg.id] }, 'delUnsent']]).catch(() => {});
    const errDesc =
      subSetData?.notCreated?.sub1?.description ||
      subSetData?.notCreated?.sub1?.type ||
      'Mail server rejected outbound submission.';
    await persistSubmissionOutcome({ submissionStatus: 'failed', error: String(errDesc) });
    return { ok: false, status: 502, error: String(errDesc) };
  }

  // Emit MAIL_SENT SIEM audit event ONLY AFTER submission is accepted by Stalwart
  emitSiemAuditEvent({
    orgId: params.orgId,
    actorUid: params.actorUid,
    actorEmail: senderEmail,
    action: 'MAIL_SENT',
    target: allRecipients.join(', '),
    metadata: {
      subject: finalSubject,
      attachmentCount: resolvedAttachments.length,
      submissionId: stableSubmissionId,
    },
  }).catch(() => {});

  // 7. Poll EmailSubmission/get briefly for per-recipient delivery states (RFC 8621 §7.1)
  let recipientStatus: RecipientDeliveryOutcome[] = allRecipients.map((email) => ({
    email,
    state: 'queued',
  }));
  let deliveryState: 'delivered' | 'queued' | 'partial' | 'failed' = 'queued';
  let smtpMessage = `Queued for delivery (${allRecipients.join(', ')})`;

  for (let attempt = 0; attempt < 3; attempt++) {
    await new Promise((r) => setTimeout(r, 900));
    try {
      const statusRes = await callStalwartJmap([
        ['EmailSubmission/get', { accountId, ids: [createdSub.id] }, 'sg'],
      ]);
      const subObj = statusRes.find(
        (r: any) => r[0] === 'EmailSubmission/get' && r[2] === 'sg'
      )?.[1]?.list?.[0];
      const ds = subObj?.deliveryStatus;
      if (ds && typeof ds === 'object') {
        const entries = Object.entries(ds) as [string, { delivered?: string; smtpReply?: string }][];
        if (entries.length > 0) {
          const outcomes = new Map(entries.map(([email, info]) => [email.toLowerCase(), info]));
          recipientStatus = allRecipients.map((email) => {
            const info = outcomes.get(email);
            const reply = info?.smtpReply || '';
            const rejected = info?.delivered === 'no' || /^[5]\d{2}(?:[ -]|$)/.test(reply.trim());
            return { email, state: rejected ? 'failed' : 'queued',
              ...(reply ? { smtpReply: reply } : {}),
            };
          });

          const failed = recipientStatus.filter((r) => r.state === 'failed');
          if (failed.length === recipientStatus.length) {
            deliveryState = 'failed';
            break;
          }
          if (failed.length > 0) {
            deliveryState = 'partial';
            smtpMessage = `Submission failed for ${failed.length} of ${recipientStatus.length} recipients. The rest remain queued.`;
            break;
          }
          deliveryState = 'queued';
          smtpMessage = `Queued for delivery (${allRecipients.join(', ')})`;
        }
      }
    } catch {
      // Non-fatal status check error — keep 'queued'
    }
  }

  const failedRecipients = recipientStatus.filter((r) => r.state === 'failed');

  // ONLY destroy Sent copy if ALL recipients failed — preserve Sent history on queued/partial/delivered!
  if (deliveryState === 'failed') {
    await callStalwartJmap([['Email/set', { accountId, destroy: [createdMsg.id] }, 'delAllFailed']]).catch(() => {});
    const firstFail = failedRecipients[0];
    let errorMsg = `Delivery to ${firstFail?.email || allRecipients[0]} failed: ${
      firstFail?.smtpReply || 'Rejected by outbound relay'
    }`;
    if (
      firstFail?.smtpReply?.includes('554') &&
      firstFail.smtpReply.toLowerCase().includes('not verified')
    ) {
      const domain = senderEmail.split('@')[1] || 'domain';
      errorMsg = `Sending failed: ${domain} domain identity DKIM records are still propagating with AWS SES.`;
    }
    await persistSubmissionOutcome({
      submissionStatus: 'failed',
      deliveryState: 'failed',
      recipientStatus,
      failedRecipients,
      error: errorMsg,
    });
    return {
      ok: false,
      status: 502,
      error: errorMsg,
      deliveryState: 'failed',
      recipientStatus,
      failedRecipients,
    };
  }

  await persistSubmissionOutcome({
    submissionStatus: 'submitted',
    emailId: createdMsg.id,
    threadId: createdMsg.threadId || createdMsg.id,
    jmapSubmissionId: createdSub.id,
    deliveryState,
    smtpMessage,
    recipientStatus,
    ...(failedRecipients.length > 0 ? { failedRecipients } : {}),
  });

  // 8. Clean up draft ONLY if it is verified to still be a draft
  if (params.draftId && params.draftId.trim()) {
    const targetDraftId = params.draftId.trim();
    try {
      const checkRes = await callStalwartJmap([
        ['Email/get', { accountId, ids: [targetDraftId], properties: ['id', 'keywords'] }, 'dChk'],
      ]);
      const msg = checkRes.find((r: any) => r[2] === 'dChk')?.[1]?.list?.[0];
      if (msg?.keywords?.['$draft'] === true) {
        await callStalwartJmap([['Email/set', { accountId, destroy: [targetDraftId] }, 'delDraft']]);
      }
    } catch {
      // Non-fatal draft cleanup error
    }
  }

  return {
    ok: true,
    status: 200,
    emailId: createdMsg.id,
    threadId: createdMsg.threadId || createdMsg.id,
    submissionId: createdSub.id,
    deliveryState,
    smtpMessage,
    recipientStatus,
    ...(failedRecipients.length > 0 ? { failedRecipients } : {}),
  };
}
