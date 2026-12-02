import { mailSecurityState } from './mail-security-state';

export async function checkRateLimit(key: string, maxRequests = 10, windowMs = 900_000):
  Promise<{ allowed: boolean; retryAfterSec: number; windowEnd?: number }> {
  return mailSecurityState({ action: 'limit', key, maxRequests, windowMs });
}
