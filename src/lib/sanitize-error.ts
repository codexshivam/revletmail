const SENSITIVE_OR_TECH_PATTERN =
  /\b(stalwart|jmap|sieve|caldav|carddav|firebase|firestore|webauthn|fido2|totp|notallowederror|securityerror|aborterror|aws|ses|sns|upstash|redis|r2|cloudflare|rspamd|clamav|dkim|spf|dmarc|smtp|imap|pop3|rocksdb|amplify|lambda|ec2|s3|turnstile|revenuecat|stack\s*trace|api|token|secret|apikey|api_key|key|authorization|bearer|http|https|fetch|econn\w*|enotfound|etimedout|json|unexpected|stack|internal|server\s*error|status\s*\d{3}|401|403|404|500|502|503|\/api\/)\b/i;

/**
 * Sanitizes an unknown error into a concise, user-safe message without leaking
 * internal tools, technologies, APIs, keys, or stack traces.
 */
export function sanitizeUserError(err: unknown, fallback: string): string {
  const raw =
    typeof err === 'string'
      ? err
      : err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
      ? (err as { message: string }).message
      : '';

  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 140) {
    return fallback;
  }

  if (SENSITIVE_OR_TECH_PATTERN.test(trimmed)) {
    return fallback;
  }

  return trimmed;
}
