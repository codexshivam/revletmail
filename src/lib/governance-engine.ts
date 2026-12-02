import { escapeHtmlText } from '@/lib/html-sanitizer';
import sanitizeHtml from 'sanitize-html';
import { Worker } from 'node:worker_threads';
import crypto from 'crypto';

export interface GovernancePolicyBundle {
  legalHolds: Array<{
    id: string;
    matterName: string;
    custodianEmails: string[];
    holdAllMailboxes: boolean;
    status: string;
  }>;
  dlpRules: Array<{
    id: string;
    name: string;
    patternType: 'ssn' | 'credit_card' | 'api_key' | 'keyword' | 'regex';
    patternValue: string;
    action: 'quarantine' | 'block' | 'warn_audit';
    enabled: boolean;
  }>;
  transportRules: Array<{
    id: string;
    name: string;
    ruleType: 'append_disclaimer' | 'moderate_external' | 'sandbox_urls' | 'block_attachment_ext';
    configValue: string;
    enabled: boolean;
  }>;
  fetchedAt: number;
}

export interface SiemAuditEvent {
  id: string;
  orgId: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  target: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

const policyCache = new Map<string, GovernancePolicyBundle>();
const POLICY_TTL_MS = 5_000;
const siemRingBuffer: SiemAuditEvent[] = [];
const MAX_SIEM_BUFFER = 500;

function getControlPlaneAuth() {
  const controlPlaneUrl = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  return { controlPlaneUrl, internalSecret };
}

export async function fetchOrgGovernancePolicy(orgId: string, options: { fresh?: boolean } = {}): Promise<GovernancePolicyBundle | null> {
  const cached = policyCache.get(orgId);
  if (!options.fresh && cached && Date.now() - cached.fetchedAt < POLICY_TTL_MS) {
    return cached;
  }

  const { controlPlaneUrl, internalSecret } = getControlPlaneAuth();
  if (!internalSecret || !orgId) return null;

  try {
    const res = await fetch(
      `${controlPlaneUrl}/api/mail/v1/governance?orgId=${encodeURIComponent(orgId)}`,
      {
        headers: { Authorization: `Bearer ${internalSecret}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    if (!data?.ok || data.orgId !== orgId ||
        !Array.isArray(data.legalHolds) || !Array.isArray(data.dlpRules) ||
        !Array.isArray(data.transportRules)) return null;

    const bundle: GovernancePolicyBundle = {
      legalHolds: data.legalHolds,
      dlpRules: data.dlpRules,
      transportRules: data.transportRules,
      fetchedAt: Date.now(),
    };
    if (policyCache.size >= 2048) policyCache.clear();
    policyCache.set(orgId, bundle);
    return bundle;
  } catch {
    return null;
  }
}

export async function emitSiemAuditEvent(params: Omit<SiemAuditEvent, 'id' | 'createdAt'>): Promise<void> {
  const event: SiemAuditEvent = {
    id: crypto.randomUUID(),
    ...params,
    createdAt: new Date().toISOString(),
  };

  siemRingBuffer.unshift(event);
  if (siemRingBuffer.length > MAX_SIEM_BUFFER) {
    siemRingBuffer.length = MAX_SIEM_BUFFER;
  }

  const { controlPlaneUrl, internalSecret } = getControlPlaneAuth();
  if (!internalSecret || !params.orgId) return;

  try {
    const response = await fetch(`${controlPlaneUrl}/api/mail/v1/governance`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internalSecret}`,
      },
      body: JSON.stringify({
        type: 'audit',
        ...params,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) console.warn('[Mail audit] Control plane rejected event.', response.status);
  } catch {
    console.warn('[Mail audit] Control plane unavailable.');
  }
}

export function getRecentSiemEvents(orgId: string): SiemAuditEvent[] {
  return siemRingBuffer.filter((e) => e.orgId === orgId);
}

export async function getPersistedSiemEvents(orgId: string): Promise<SiemAuditEvent[]> {
  const localEvents = getRecentSiemEvents(orgId);
  const { controlPlaneUrl, internalSecret } = getControlPlaneAuth();
  if (!internalSecret || !orgId) throw new Error('Audit storage unavailable.');

  try {
    const qs = new URLSearchParams({ orgId, auditLogs: '1' });
    const res = await fetch(`${controlPlaneUrl}/api/mail/v1/governance?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${internalSecret}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error('Audit storage unavailable.');
    const data = await res.json();
    const remoteEvents: SiemAuditEvent[] = Array.isArray(data.auditLogs) ? data.auditLogs : [];

    const seen = new Set<string>();
    const merged: SiemAuditEvent[] = [];
    for (const ev of [...localEvents, ...remoteEvents]) {
      const key = `${ev.id || ''}|${ev.action}|${ev.createdAt}|${ev.target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(ev);
    }
    merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return merged;
  } catch {
    throw new Error('Audit storage unavailable.');
  }
}

async function reportQuarantinedMessage(params: {
  orgId: string;
  sender: string;
  recipients: string[];
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  snippet: string;
  bodyText?: string;
  bodyHtml?: string;
  attachments?: Array<{ name: string; filenameVerified?: boolean }>;
  reason: 'SPAM' | 'DLP' | 'PHISHING' | 'ATTACHMENT_POLICY';
  matchedRule: string;
  score?: number;
}) {
  const { controlPlaneUrl, internalSecret } = getControlPlaneAuth();
  if (!internalSecret || !params.orgId) throw new Error('Quarantine storage unavailable.');
  try {
    const response = await fetch(`${controlPlaneUrl}/api/mail/v1/governance`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internalSecret}`,
      },
      body: JSON.stringify({ type: 'quarantine', ...params }),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('Quarantine storage unavailable.');
  } catch {
    throw new Error('Quarantine storage unavailable.');
  }
}

async function matchesDlpRule(
  rule: GovernancePolicyBundle['dlpRules'][number],
  combinedText: string
): Promise<boolean | null> {
  if (rule.patternType === 'ssn') {
    return /\b\d{3}-\d{2}-\d{4}\b/.test(combinedText);
  }
  if (rule.patternType === 'credit_card') {
    return /\b(?:\d[ -]*?){13,16}\b/.test(combinedText);
  }
  if (rule.patternType === 'api_key') {
    return /\b(AKIA[0-9A-Z]{16}|sk_live_[0-9a-zA-Z]{16,}|AIza[0-9A-Za-z\-_]{35})\b/.test(combinedText);
  }
  if (rule.patternType === 'keyword' && rule.patternValue) {
    return combinedText.toLowerCase().includes(rule.patternValue.toLowerCase());
  }
  if (rule.patternType === 'regex' && rule.patternValue) {
    return new Promise<boolean | null>(resolve => {
      const worker = new Worker(
        `const { parentPort, workerData } = require('node:worker_threads');
         try { parentPort.postMessage(new RegExp(workerData.pattern, 'i').test(workerData.text)); }
         catch { parentPort.postMessage(null); }`,
        { eval: true, workerData: { pattern: rule.patternValue, text: combinedText }, resourceLimits: { maxOldGenerationSizeMb: 32 } }
      );
      const timer = setTimeout(() => finish(null), 1500);
      function finish(matched: boolean | null) {
        clearTimeout(timer);
        void worker.terminate();
        resolve(matched);
      }
      worker.once('message', finish);
      worker.once('error', () => finish(null));
      worker.once('exit', () => finish(null));
    });
  }
  return false;
}

export async function evaluateOutboundGovernance(input: {
  orgId: string;
  actorUid: string;
  senderEmail: string;
  recipients: string[];
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  bodyText: string;
  bodyHtml: string;
  attachments?: Array<{ name: string; filenameVerified?: boolean }>;
}): Promise<{
  allowed: boolean;
  quarantined?: boolean;
  policyUnavailable?: boolean;
  blockReason?: string;
  bodyText: string;
  bodyHtml: string;
}> {
  const policy = await fetchOrgGovernancePolicy(input.orgId);
  if (!policy) {
    return {
      allowed: false,
      policyUnavailable: true,
      blockReason: 'Organization mail policy could not be verified. Try sending again shortly.',
      bodyText: input.bodyText,
      bodyHtml: input.bodyHtml,
    };
  }
  const normalizedHtml = sanitizeHtml(input.bodyHtml, { allowedTags: [], allowedAttributes: {} });
  const decodedHtml = normalizedHtml.replace(/&(?:amp|lt|gt|quot|#(?:x[0-9a-f]+|\d+));/gi, entity => {
    if (entity.startsWith('&#')) {
      const value = entity.slice(2, -1);
      const code = value[0].toLowerCase() === 'x' ? parseInt(value.slice(1), 16) : Number(value);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
    }
    return ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' })[entity.toLowerCase()] ?? entity;
  });
  const combined = `${input.subject}\n${input.bodyText}\n${decodedHtml}`;

  const quarantineUnavailable = {
    allowed: false, policyUnavailable: true,
    blockReason: 'Quarantine storage is temporarily unavailable. Please try again.',
    bodyText: input.bodyText, bodyHtml: input.bodyHtml,
  };

  // 1. Transport: Attachment extension blocking & External recipient moderation
  const senderDomain = (input.senderEmail.split('@')[1] || '').toLowerCase().trim();
  for (const tr of policy.transportRules) {
    if (!tr.enabled) continue;
    if (tr.ruleType === 'block_attachment_ext' && tr.configValue && input.attachments?.length) {
      const blockedExts = tr.configValue
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const hit = input.attachments.find((att) =>
        att.filenameVerified === false || blockedExts.some((ext) => att.name.normalize('NFKC').trim().replace(/[. ]+$/, '').toLowerCase().endsWith(ext))
      );
      if (hit) {
        const stored = await reportQuarantinedMessage({
          orgId: input.orgId,
          sender: input.senderEmail,
          recipients: input.recipients,
          to: input.to,
          cc: input.cc,
          bcc: input.bcc,
          subject: input.subject,
          snippet: input.bodyText.slice(0, 140),
          bodyText: input.bodyText,
          bodyHtml: input.bodyHtml,
          attachments: input.attachments,
          reason: 'ATTACHMENT_POLICY',
          matchedRule: `${tr.name} (${hit.name})`,
          score: 100,
        }).then(() => true, () => false);
        if (!stored) return quarantineUnavailable;
        return {
          allowed: false,
          quarantined: true,
          blockReason: `Blocked by Transport Rule "${tr.name}": attachment "${hit.name}" is prohibited.`,
          bodyText: input.bodyText,
          bodyHtml: input.bodyHtml,
        };
      }
    } else if (tr.ruleType === 'moderate_external' && senderDomain) {
      const allowedExternalDomains = tr.configValue
        ? tr.configValue
            .split(',')
            .map((s) => s.trim().toLowerCase().replace(/^@/, ''))
            .filter(Boolean)
        : [];
      const externalRecipients = input.recipients.filter((r) => {
        const rDom = (r.split('@')[1] || '').toLowerCase().trim();
        return rDom && rDom !== senderDomain && !allowedExternalDomains.includes(rDom);
      });
      if (externalRecipients.length > 0) {
        const stored = await reportQuarantinedMessage({
          orgId: input.orgId,
          sender: input.senderEmail,
          recipients: input.recipients,
          to: input.to,
          cc: input.cc,
          bcc: input.bcc,
          subject: input.subject,
          snippet: input.bodyText.slice(0, 140),
          bodyText: input.bodyText,
          bodyHtml: input.bodyHtml,
          attachments: input.attachments,
          reason: 'DLP',
          matchedRule: `${tr.name} (External Moderation)`,
          score: 90,
        }).then(() => true, () => false);
        if (!stored) return quarantineUnavailable;
        return {
          allowed: false,
          quarantined: true,
          blockReason: `Message held in quarantine for administrator moderation by rule "${tr.name}".`,
          bodyText: input.bodyText,
          bodyHtml: input.bodyHtml,
        };
      }
    }
  }

  // 2. DLP Inspection
  for (const dlp of policy.dlpRules) {
    if (!dlp.enabled) continue;
    const matched = await matchesDlpRule(dlp, combined).catch(() => null);
    if (matched === null) return { ...quarantineUnavailable, blockReason: 'DLP verification unavailable. Try again.' };
    if (matched) {
      if (dlp.action === 'block' || dlp.action === 'quarantine') {
        const stored = await reportQuarantinedMessage({
          orgId: input.orgId,
          sender: input.senderEmail,
          recipients: input.recipients,
          to: input.to,
          cc: input.cc,
          bcc: input.bcc,
          subject: input.subject,
          snippet: input.bodyText.slice(0, 140),
          bodyText: input.bodyText,
          bodyHtml: input.bodyHtml,
          attachments: input.attachments,
          reason: 'DLP',
          matchedRule: dlp.name,
          score: 98,
        }).then(() => true, () => false);
        if (!stored) return quarantineUnavailable;
        return {
          allowed: false,
          quarantined: dlp.action === 'quarantine',
          blockReason: `Message ${dlp.action === 'quarantine' ? 'quarantined' : 'blocked'} by DLP policy "${dlp.name}".`,
          bodyText: input.bodyText,
          bodyHtml: input.bodyHtml,
        };
      }
      await emitSiemAuditEvent({
        orgId: input.orgId,
        actorUid: input.actorUid,
        actorEmail: input.senderEmail,
        action: 'DLP_WARNING_TRIGGERED',
        target: dlp.name,
        metadata: { recipients: input.recipients, subject: input.subject },
      });
    }
  }

  // 3. Transport: Disclaimer & External Link Hardening (rel="noopener noreferrer")
  let nextText = input.bodyText;
  let nextHtml = input.bodyHtml;
  for (const tr of policy.transportRules) {
    if (!tr.enabled) continue;
    if (tr.ruleType === 'append_disclaimer' && tr.configValue) {
      nextText = `${nextText}\n\n---\n${tr.configValue}`;
      nextHtml = `${nextHtml}<hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0;"/><p style="font-size:11px;color:#64748b;">${escapeHtmlText(tr.configValue)}</p>`;
    } else if (tr.ruleType === 'sandbox_urls') {
      // Adds rel="noopener noreferrer" link hardening attributes to external anchors
      nextHtml = nextHtml.replace(
        /<a\s+([^>]*href=["']https?:\/\/[^"']+["'][^>]*)>/gi,
        '<a data-revlet-hardened-link="1" rel="noopener noreferrer" $1>'
      );
    }
  }

  return {
    allowed: true,
    bodyText: nextText,
    bodyHtml: nextHtml,
  };
}
