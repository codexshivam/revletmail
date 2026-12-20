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

export async function evaluateOutboundGovernance(input: {
  channel?: string;
  traceId?: string;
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
  attachments?: Array<{ name: string; type?: string; filenameVerified?: boolean;blobId?:string;size?:number;cid?:string;disposition?:string }>;
}): Promise<{
  allowed: boolean;
  quarantined?: boolean;
  policyUnavailable?: boolean;
  blockReason?: string;
  bodyText: string;
  bodyHtml: string;
}> {
  try {
    const { controlPlaneUrl, internalSecret } = getControlPlaneAuth();
    const res = await fetch(controlPlaneUrl + '/api/mail/v1/outbound-policy', {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + internalSecret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, attachments: input.attachments?.map(({ name, type, filenameVerified,blobId,size,cid,disposition }) => ({ name, type, filenameVerified,blobId,size,cid,disposition })) }),
    });
    const policy = await res.json();
    if (res.ok && typeof policy.allowed === 'boolean' && typeof policy.bodyText === 'string' && typeof policy.bodyHtml === 'string') return policy;
  } catch {}
  return { allowed: false, policyUnavailable: true, blockReason: 'Mail policy service unavailable. Try again.', bodyText: input.bodyText, bodyHtml: input.bodyHtml };
}

export async function sendSecurityEvent(session:{orgId:string;userId:string;email:string},
  details:{kind:'phishing'|'spam';messageId:string}|{kind:'login';device:string}) {
  const { controlPlaneUrl, internalSecret } = getControlPlaneAuth();
  if (!internalSecret) throw Error('Security reporting unavailable');
  const response = await fetch(controlPlaneUrl+'/api/mail/v1/governance',{
    method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+internalSecret},
    body:JSON.stringify({type:'security',orgId:session.orgId,actorUid:session.userId,actorEmail:session.email,...details}),
  });
  if (!response.ok) throw Error('Report unavailable');
  const result=await response.json();
  if (result.ok!==true || !['Open','Resolved','Dismissed','Recorded'].includes(result.status)) throw Error('No receipt');
  return result.status as string;
}
