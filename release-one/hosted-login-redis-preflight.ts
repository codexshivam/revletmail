import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

class ProbeError extends Error {}

function check(condition: unknown, code: string): asserts condition {
  if (!condition) throw new ProbeError(code);
}

async function main() {
  const args = process.argv.slice(2);
  check(args.length === 2 && args[0] === '--approved-staging-origin',
    'Expected --approved-staging-origin <origin> for an isolated Redis endpoint.');
  const configured = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  check(configured?.trim() && token?.trim(), 'Admin Redis REST URL or token is missing.');
  let expected: URL;
  let url: URL;
  try {
    expected = new URL(args[1]);
    url = new URL(configured!);
  } catch {
    throw new ProbeError('Invalid Redis endpoint configuration.');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  check(url.protocol === 'https:' || (url.protocol === 'http:' && loopback),
    'Redis REST must use HTTPS outside local loopback.');
  check([expected, url].every((u) => u.pathname === '/' &&
    !u.username && !u.password && !u.search && !u.hash) &&
    expected.origin === url.origin, 'Configured Redis does not match the approved staging origin.');

  // Import after checking configuration. Exercise the same implementation as the Admin login route.
  const { enforceRateLimit } = await import('../../src/lib/security/rate-limit-upstash');
  const nonce = randomUUID();
  const bucket = 'release-one-login-redis-preflight';
  const makeKey = (org: string, mailbox: string) => JSON.stringify([nonce + ':' + org, mailbox]);
  const exercise = (org: string, mailbox: string, windowSec = 900, limit = 8) =>
    enforceRateLimit({ bucket, key: makeKey(org, mailbox), windowSec, limit });

  const hits = await Promise.all(Array.from({ length: 12 }, () => exercise('tenant-a', 'mailbox-a')));
  const allowed = hits.filter((hit) => hit.allowed);
  const denied = hits.filter((hit) => !hit.allowed);
  check(allowed.length === 8 && denied.length === 4 &&
    allowed.map((hit) => hit.remaining).sort((a, b) => a - b).join(',') === '0,1,2,3,4,5,6,7',
    'Concurrent counter did not allow exactly eight unique reservations.');
  check(denied.every((hit) =>
    hit.remaining === 0 && Number.isInteger(hit.retryAfterSec) &&
    hit.retryAfterSec >= 1 && hit.retryAfterSec <= 900), 'Retry-After counter result is invalid.');
  const separate = await Promise.all([
    exercise('tenant-a', 'mailbox-b'),
    exercise('tenant-b', 'mailbox-a'),
  ]);
  check(separate.every((hit) => hit.allowed && hit.remaining === 7),
    'The probe mailbox and tenant buckets were not isolated.');

  const expiryFirst = await exercise('tenant-a', 'expiry', 3, 1);
  check(expiryFirst.allowed && expiryFirst.remaining === 0, 'Expiry fixture did not reserve its first attempt.');
  const expiryHeld = await exercise('tenant-a', 'expiry', 3, 1);
  check(!expiryHeld.allowed && expiryHeld.retryAfterSec > 0 && expiryHeld.retryAfterSec <= 3,
    'Expiry fixture did not enforce the active window.');
  await sleep(3300);
  const expiryReset = await exercise('tenant-a', 'expiry', 3, 1);
  check(expiryReset.allowed && expiryReset.remaining === 0, 'Probe counter did not reset after expiry.');

  console.log(JSON.stringify({
    utc: new Date().toISOString(),
    scope: 'staging Redis dependency only; not hosted authentication',
    result: 'PASS',
    concurrentAllowed: 8,
    concurrentDenied: 4,
    retryAfter: 'bounded',
    mailboxIsolation: 'PASS',
    tenantIsolation: 'PASS',
    expiry: 'PASS',
  }));
}

main().catch((err: unknown) => {
  // SDK and fetch errors may contain connection details. Never log them here.
  console.error(err instanceof ProbeError
    ? 'Redis preflight: ' + err.message
    : 'Redis preflight: request failed. Check the approved REST service, token, and EVAL support.');
  process.exitCode = 1;
});
