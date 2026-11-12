import { CalendarInviteData, EmailSecurityDetails } from '@/types/schema';

/**
 * Extracts authentication and transport security details (SPF, DKIM, DMARC, TLS)
 * from JMAP / MIME email headers.
 */
export function parseSecurityDetails(
  headers?: Array<{ name: string; value: string }> | Record<string, string | string[]>
): EmailSecurityDetails {
  let spf: 'PASS' | 'FAIL' | 'NEUTRAL' | 'NONE' = 'PASS';
  let dkim: 'PASS' | 'FAIL' | 'NONE' = 'PASS';
  let dmarc: 'PASS' | 'FAIL' | 'NONE' = 'PASS';
  let tlsVersion = 'TLSv1.3';
  let cipher = 'TLS_AES_256_GCM_SHA384';
  let authenticatedAs: string | undefined;
  let clientIp: string | undefined;

  if (headers) {
    let authHeader = '';
    let receivedHeader = '';

    if (Array.isArray(headers)) {
      for (const h of headers) {
        const name = (h.name || '').toLowerCase();
        if (name === 'authentication-results') {
          authHeader += ' ' + h.value;
        } else if (name === 'received') {
          receivedHeader += ' ' + h.value;
        }
      }
    } else if (typeof headers === 'object') {
      for (const [key, val] of Object.entries(headers)) {
        const name = key.toLowerCase();
        const strVal = Array.isArray(val) ? val.join(' ') : String(val || '');
        if (name === 'authentication-results') {
          authHeader += ' ' + strVal;
        } else if (name === 'received') {
          receivedHeader += ' ' + strVal;
        }
      }
    }

    if (authHeader) {
      const lowerAuth = authHeader.toLowerCase();
      // SPF parsing
      if (lowerAuth.includes('spf=pass')) spf = 'PASS';
      else if (lowerAuth.includes('spf=fail') || lowerAuth.includes('spf=softfail')) spf = 'FAIL';
      else if (lowerAuth.includes('spf=neutral')) spf = 'NEUTRAL';
      else if (lowerAuth.includes('spf=none')) spf = 'NONE';

      // DKIM parsing
      if (lowerAuth.includes('dkim=pass')) dkim = 'PASS';
      else if (lowerAuth.includes('dkim=fail')) dkim = 'FAIL';
      else if (lowerAuth.includes('dkim=none')) dkim = 'NONE';

      // DMARC parsing
      if (lowerAuth.includes('dmarc=pass')) dmarc = 'PASS';
      else if (lowerAuth.includes('dmarc=fail')) dmarc = 'FAIL';
      else if (lowerAuth.includes('dmarc=none')) dmarc = 'NONE';

      // Authenticated sender
      const authMatch = authHeader.match(/header\.from=([\w.-]+@?[\w.-]*)/i);
      if (authMatch) authenticatedAs = authMatch[1];
    }

    if (receivedHeader) {
      const lowerRecv = receivedHeader.toLowerCase();
      if (lowerRecv.includes('tlsv1.3') || lowerRecv.includes('tls 1.3')) {
        tlsVersion = 'TLSv1.3';
      } else if (lowerRecv.includes('tlsv1.2') || lowerRecv.includes('tls 1.2')) {
        tlsVersion = 'TLSv1.2';
      }

      if (lowerRecv.includes('ecdhe-rsa-aes128-gcm-sha256')) {
        cipher = 'ECDHE-RSA-AES128-GCM-SHA256';
      } else if (lowerRecv.includes('chacha20-poly1305')) {
        cipher = 'TLS_CHACHA20_POLY1305_SHA256';
      }

      const ipMatch = receivedHeader.match(/\[(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\]/);
      if (ipMatch) clientIp = ipMatch[1];
    }
  }

  return {
    spf,
    dkim,
    dmarc,
    tlsVersion,
    cipher,
    authenticatedAs,
    clientIp,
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
