import type { CalendarInviteData, EmailSecurityDetails } from '@/types/schema';

/**
 * Extracts authentication and transport security details (SPF, DKIM, DMARC, TLS)
 * from JMAP / MIME email headers.
 */
export function parseSecurityDetails(
  headers?: Array<{ name: string; value: string }> | Record<string, string | string[]> | string
): EmailSecurityDetails {
  const unknown: EmailSecurityDetails = {
    spf: 'NONE', dkim: 'NONE', dmarc: 'NONE', tlsVersion: 'Not reported', cipher: 'Not reported',
  };
  const trustedServices = new Set(
    (process.env.STALWART_AUTH_RESULTS_ID || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  if (process.env.STALWART_TRUST_AUTH_RESULTS !== 'true' || trustedServices.size === 0) return unknown;

  const parseTlsVersion = (header: string) => {
    const m = header.match(/\bTLSv?\s?(1[._][0-3])\b/i);
    return m ? `TLSv${m[1].replace('_', '.')}` : unknown.tlsVersion;
  };

  let result = '';
  let received = '';
  if (typeof headers === 'string') {
    result = headers;
  } else if (Array.isArray(headers)) {
    // Only the first trace block can be attributed to our ingress server. Require
    // ingress to strip inbound Authentication-Results using its own service ID.
    const receivedIndex = headers.findIndex((h) => h.name.toLowerCase() === 'received');
    const nextHop = receivedIndex >= 0
      ? headers.findIndex((h, index) => index > receivedIndex && h.name.toLowerCase() === 'received')
      : -1;
    const trace = headers.slice(0, nextHop < 0 ? headers.length : nextHop);
    const candidates = trace.filter((h) => h.name.toLowerCase() === 'authentication-results');
    received = receivedIndex >= 0 ? String(headers[receivedIndex].value || '') : '';
    const matched = candidates.find((candidate) => {
      let stripped = String(candidate.value || '');
      for (;;) {
        const next = stripped.replace(/\((?:\\.|[^()\\])*\)/g, ' ');
        if (next === stripped) break;
        stripped = next;
      }
      const authserv = stripped.split(';')[0].trim().match(/^([a-z0-9.-]+)(?:\s+\d+)?$/i)?.[1]?.toLowerCase();
      return Boolean(authserv && trustedServices.has(authserv));
    });
    if (!matched) {
      const receivedBy = received.match(/\bby\s+([a-z0-9.-]+)(?=\s|;|$)/i)?.[1]?.toLowerCase();
      if (!receivedBy || !trustedServices.has(receivedBy) || candidates.length !== 1) {
        return {
          ...unknown,
          tlsVersion: parseTlsVersion(received),
          cipher: received.match(/\b(?:TLS_[A-Z0-9_]+|[A-Z0-9]+-[A-Z0-9-]+-SHA[0-9]+)\b/)?.[0] || unknown.cipher,
        };
      }
      result = String(candidates[0].value || '');
    } else {
      result = String(matched.value || '');
    }
  } else {
    return unknown;
  }

  // Ignore comments, including semicolons inside comments, before parsing the optional version.
  let normalized = result;
  for (;;) {
    const next = normalized.replace(/\((?:\\.|[^()\\])*\)/g, ' ');
    if (next === normalized) break;
    normalized = next;
  }
  const authserv = normalized.split(';')[0].trim().match(/^([a-z0-9.-]+)(?:\s+\d+)?$/i)?.[1];
  if (!authserv || !trustedServices.has(authserv.toLowerCase())) return unknown;

  const method = (name: 'spf' | 'dkim' | 'dmarc') => normalized.split(';').slice(1)
    .map((part) => part.trim().match(/^([a-z]+)\s*=\s*([a-z]+)\b/i))
    .filter((match) => match?.[1].toLowerCase() === name)
    .map((match) => match?.[2].toLowerCase());
  const verdict = (name: 'spf' | 'dkim' | 'dmarc'): 'PASS' | 'FAIL' | 'NONE' => {
    const values = method(name);
    if (name === 'dkim') {
      if (values.includes('pass')) return 'PASS';
      return values.some(value => value === 'fail' || value === 'softfail') ? 'FAIL' : 'NONE';
    }
    if (values.length !== 1) return 'NONE';
    if (values[0] === 'pass') return 'PASS';
    return values[0] === 'fail' || values[0] === 'softfail' ? 'FAIL' : 'NONE';
  };
  return {
    spf: method('spf')[0] === 'neutral' && method('spf').length === 1 ? 'NEUTRAL' : verdict('spf'),
    dkim: verdict('dkim'),
    dmarc: verdict('dmarc'),
    tlsVersion: parseTlsVersion(received),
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

  const event = icsText.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/i)?.[0];
  if (!event) return null;
  icsText = event;

  try {
    const summaryMatch = icsText.match(/SUMMARY:(.*)/i);
    const startMatch = icsText.match(/DTSTART(?:;[^:]+)?:(.*)/i);
    const endMatch = icsText.match(/DTEND(?:;[^:]+)?:(.*)/i);
    const locationMatch = icsText.match(/LOCATION:(.*)/i);
    const orgMatch = icsText.match(/ORGANIZER(?:;[^:]+)?:(?:mailto:)?(.*)/i);
    const uidMatch = icsText.match(/UID:(.*)/i);

    const parseIcsDate = (val?: string) => {
      if (!val) return null;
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
      return null;
    };

    const start = parseIcsDate(startMatch?.[1]);
    const end = parseIcsDate(endMatch?.[1]);
    if (!start || !end || !uidMatch?.[1]?.trim()) return null;
    return {
      uid: uidMatch[1].trim(),
      summary: summaryMatch ? summaryMatch[1].trim() : 'Calendar Invitation',
      start,
      end,
      location: locationMatch ? locationMatch[1].trim() : undefined,
      organizer: orgMatch ? orgMatch[1].trim() : undefined,
      status: 'NEEDS_ACTION',
    };
  } catch {
    return null;
  }
}
