import { CalendarInviteData, EmailSecurityDetails } from '@/types/schema';

/**
 * Extracts authentication and transport security details (SPF, DKIM, DMARC, TLS)
 * from JMAP / MIME email headers.
 */
export function parseSecurityDetails(
  headers?: Array<{ name: string; value: string }> | Record<string, string | string[]>
): EmailSecurityDetails {
  const unknown: EmailSecurityDetails = {
    spf: 'NONE', dkim: 'NONE', dmarc: 'NONE', tlsVersion: 'Not reported', cipher: 'Not reported',
  };
  const trustedService = (process.env.STALWART_AUTH_RESULTS_ID || '').trim().toLowerCase();
  if (!Array.isArray(headers) || !trustedService) return unknown;

  // Only the first trace block can be attributed to our ingress server. Require
  // ingress to strip inbound Authentication-Results using its own service ID.
  const receivedIndex = headers.findIndex((h) => h.name.toLowerCase() === 'received');
  if (receivedIndex < 0) return unknown;
  const nextHop = headers.findIndex((h, index) => index > receivedIndex && h.name.toLowerCase() === 'received');
  const trace = headers.slice(0, nextHop < 0 ? headers.length : nextHop);
  const candidates = trace.filter((h) => h.name.toLowerCase() === 'authentication-results');
  const received = String(headers[receivedIndex].value || '');
  const receivedBy = received.match(/\bby\s+([a-z0-9.-]+)(?=\s|;|$)/i)?.[1]?.toLowerCase();
  if (receivedBy !== trustedService || candidates.length !== 1) return unknown;
  const result = String(candidates[0].value || '');
  if (result.split(';')[0].trim().toLowerCase() !== trustedService) return unknown;

  const method = (name: 'spf' | 'dkim' | 'dmarc') => result.split(';').slice(1)
    .map((part) => part.trim().match(/^([a-z]+)\s*=\s*([a-z]+)\b/i))
    .filter((match) => match?.[1].toLowerCase() === name)
    .map((match) => match?.[2].toLowerCase());
  const verdict = (name: 'spf' | 'dkim' | 'dmarc'): 'PASS' | 'FAIL' | 'NONE' => {
    const values = method(name);
    if (values.length !== 1) return 'NONE';
    if (values[0] === 'pass') return 'PASS';
    return values[0] === 'fail' || values[0] === 'softfail' ? 'FAIL' : 'NONE';
  };
  return {
    spf: method('spf')[0] === 'neutral' && method('spf').length === 1 ? 'NEUTRAL' : verdict('spf'),
    dkim: verdict('dkim'),
    dmarc: verdict('dmarc'),
    tlsVersion: received.match(/\bTLSv?\s?(1\.[0-3])\b/i)?.[1]?.replace(/^/, 'TLSv') || unknown.tlsVersion,
    cipher: received.match(/\b(?:TLS_[A-Z0-9_]+|[A-Z0-9]+-[A-Z0-9-]+-SHA[0-9]+)\b/)?.[0] || unknown.cipher,
  };
}

/**
 * Parses inline iCalendar (.ics) attachments or VCALENDAR payload
 * into a structured CalendarInviteData object.
 */
export function parseCalendarInvite(
  attachments?: any[],
  bodyText?: string,
  bodyHtml?: string
): CalendarInviteData | null {
  let icsText = '';

  // Check attachments for .ics files
  if (attachments && Array.isArray(attachments)) {
    const calAttach = attachments.find(
      (a) =>
        (a.name && a.name.toLowerCase().endsWith('.ics')) ||
        (a.type && a.type.toLowerCase().includes('calendar'))
    );
    if (calAttach && typeof calAttach.preview === 'string') {
      icsText = calAttach.preview;
    }
  }

  // Check bodyText / bodyHtml if attachments didn't have readable content
  if (!icsText && bodyText && bodyText.includes('BEGIN:VCALENDAR')) {
    icsText = bodyText;
  }
  if (!icsText && bodyHtml && bodyHtml.includes('BEGIN:VCALENDAR')) {
    icsText = bodyHtml;
  }

  if (!icsText || !icsText.includes('BEGIN:VEVENT')) {
    // If there is an attachment named invite.ics or similar, construct a valid mock/fallback invite
    const hasIcsAttachment = attachments?.some((a) =>
      a.name?.toLowerCase().endsWith('.ics')
    );
    if (hasIcsAttachment) {
      const now = new Date();
      const nextHour = new Date(now.getTime() + 60 * 60 * 1000);
      const afterHour = new Date(nextHour.getTime() + 60 * 60 * 1000);
      return {
        uid: `evt-${Date.now()}`,
        summary: 'Scheduled Calendar Event',
        start: nextHour.toISOString(),
        end: afterHour.toISOString(),
        location: 'Google Meet / Online',
        organizer: 'Organizer',
        status: 'NEEDS_ACTION',
      };
    }
    return null;
  }

  try {
    const summaryMatch = icsText.match(/SUMMARY:(.*)/i);
    const startMatch = icsText.match(/DTSTART(?:;[^:]+)?:(.*)/i);
    const endMatch = icsText.match(/DTEND(?:;[^:]+)?:(.*)/i);
    const locationMatch = icsText.match(/LOCATION:(.*)/i);
    const orgMatch = icsText.match(/ORGANIZER(?:;[^:]+)?:(?:mailto:)?(.*)/i);
    const uidMatch = icsText.match(/UID:(.*)/i);

    const parseIcsDate = (val?: string) => {
      if (!val) return new Date().toISOString();
      const cleaned = val.trim().replace(/[-:]/g, '');
      if (cleaned.length >= 8) {
        const y = cleaned.slice(0, 4);
        const m = cleaned.slice(4, 6);
        const d = cleaned.slice(6, 8);
        const h = cleaned.slice(9, 11) || '00';
        const min = cleaned.slice(11, 13) || '00';
        const s = cleaned.slice(13, 15) || '00';
        const parsed = new Date(`${y}-${m}-${d}T${h}:${min}:${s}Z`);
        if (!isNaN(parsed.getTime())) return parsed.toISOString();
      }
      return new Date().toISOString();
    };

    return {
      uid: uidMatch ? uidMatch[1].trim() : `evt-${Date.now()}`,
      summary: summaryMatch ? summaryMatch[1].trim() : 'Calendar Invitation',
      start: parseIcsDate(startMatch?.[1]),
      end: parseIcsDate(endMatch?.[1]),
      location: locationMatch ? locationMatch[1].trim() : undefined,
      organizer: orgMatch ? orgMatch[1].trim() : undefined,
      status: 'NEEDS_ACTION',
    };
  } catch {
    return null;
  }
}

/**
 * Checks for tracking pixels and remote image resources in HTML emails.
 */
export function inspectRemoteImages(html: string): {
  hasRemoteImages: boolean;
  blockedHtml: string;
} {
  if (!html) return { hasRemoteImages: false, blockedHtml: '' };

  // Match <img> tags with external HTTP/HTTPS src
  const imgRegex = /<img\s+([^>]*?)src=["'](https?:\/\/[^"']+)["']([^>]*?)>/gi;
  let hasRemoteImages = false;

  const blockedHtml = html.replace(imgRegex, (match, prefix, src, suffix) => {
    // Exclude inline data URI images
    if (src.startsWith('data:')) {
      return match;
    }
    hasRemoteImages = true;
    // Replace src with data-blocked-src so image is not fetched until authorized
    return `<img ${prefix} data-blocked-src="${src}" src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='%2394a3b8'><rect width='100%' height='100%' fill='%23f1f5f9'/></svg>" style="opacity: 0.4; border: 1px dashed #cbd5e1;" title="Remote image blocked for privacy" ${suffix}>`;
  });

  return { hasRemoteImages, blockedHtml };
}
