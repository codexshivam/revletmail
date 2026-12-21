// Node 24. Only for the isolated Release 1 operator environment.
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const domains = /@(alpha|beta)\.test$/;
const email = /^[a-z0-9][a-z0-9._+-]{0,63}@(alpha|beta)\.test$/;
const safeId = /^[A-Za-z0-9._~-]{1,150}$/;
const check = (truth, reason) => { if (!truth) throw new Error(reason); };

export function config(env) {
  check(env.REVLET_R1_ISOLATED_MAIL_ACK === 'approved-synthetic-only', 'isolated operator acknowledgement required');
  const url = new URL(env.REVLET_R1_WEBMAIL_ORIGIN ?? 'http://127.0.0.1:9003');
  check(url.origin === (env.REVLET_R1_WEBMAIL_ORIGIN ?? 'http://127.0.0.1:9003') &&
    url.hostname === '127.0.0.1' && !!url.port && ['http:', 'https:'].includes(url.protocol),
  'use an exact forwarded IPv4 loopback Webmail origin with an explicit port');
  const sender = env.REVLET_R1_SENDER;
  const recipient = env.REVLET_R1_RECIPIENT;
  check(email.test(sender ?? '') && email.test(recipient ?? '') && sender !== recipient,
    'distinct disposable alpha.test / beta.test mailboxes required');
  const senderOrg = env.REVLET_R1_SENDER_ORG;
  const recipientOrg = env.REVLET_R1_RECIPIENT_ORG;
  check(safeId.test(senderOrg ?? '') && safeId.test(recipientOrg ?? ''), 'expected fixture org IDs required');
  return { origin: url.origin, sender, recipient, senderOrg, recipientOrg };
}

function result(r, step) {
  check(r?.status === 200 && r?.body?.ok === true,
    step + ' did not return HTTP 200 with ok:true (HTTP ' + (Number.isInteger(r?.status) ? r.status : 'unknown') + ')');
  return r.body;
}
const observation = (r, step) => {
  const data = result(r, step);
  check(Array.isArray(data.emails) && data.hasMore === false, step + ': incomplete message result');
  return data.emails;
};

export async function runDelivery(cfg, {
  request, wait = delay, now = Date.now, runId = randomUUID(), record = () => {},
  initialTimeout = 45_000, replayWindow = 20_000, poll = 2500,
}) {
  check(safeId.test(runId) && runId.length <= 90, 'invalid run ID');
  const submissionId = 'r1-h3-' + runId;
  const subject = 'Revlet Release One ' + runId;
  const bodyText = 'Synthetic staging delivery ' + runId;
  const out = { submissionId, startedUtc: new Date(now()).toISOString() };
  for (const [session, address, org] of [
    ['sender', cfg.sender, cfg.senderOrg], ['recipient', cfg.recipient, cfg.recipientOrg],
  ]) {
    check(email.test(address ?? ''), 'non-synthetic mailbox');
    const profile = result(await request(session, '/api/auth/me'), session + ' live session');
    check(profile.user?.email === address && domains.test(profile.user.email) &&
      profile.user.orgId === org && !profile.user.mfaPending,
      session + ' does not match the expected disposable fixture');
  }
  check(cfg.sender !== cfg.recipient, 'sender and recipient must differ');
  const qs = new URLSearchParams({
    q: 'subject:"' + subject + '"', folder: 'inbox', collapseThreads: 'false', limit: '10',
  });
  async function receipts() {
    const items = observation(await request('recipient', '/api/mail/emails?' + qs), 'recipient mailbox');
    return items.filter(item => item?.subject === subject);
  }
  async function assertMessage(id) {
    check(safeId.test(id ?? ''), 'recipient message ID missing or invalid');
    const items = observation(await request('recipient', '/api/mail/emails?' +
      new URLSearchParams({id})), 'recipient message detail');
    const match = items.filter(m => m?.subject === subject && m?.id === id);
    check(match.length === 1 && typeof match[0].bodyText === 'string' &&
      match[0].bodyText.trim() === bodyText, 'recipient message body did not match');
  }
  check((await receipts()).length === 0, 'pre-existing matching mail; did not send');
  const payload = { fromEmail: cfg.sender, to: [cfg.recipient], subject, bodyText, submissionId };
  function accepted(r, step) {
    const response = result(r, step);
    check(safeId.test(response.submissionId ?? ''), step + ': provider submission ID missing');
    check(['queued', 'delivered'].includes(response.deliveryState), step + ': non-success delivery state');
    return response;
  }
  record({ step: 'submit', submissionId });
  const first = accepted(await request('sender', '/api/mail/emails', payload), 'first application submission');
  let id;
  const deadline = now() + initialTimeout;
  do {
    const items = await receipts();
    check(items.length <= 1, 'multiple receipts before replay');
    if (items.length === 1) {
      id = items[0].id;
      await assertMessage(id);
      break;
    }
    if (now() >= deadline) break;
    await wait(poll);
  } while (now() <= deadline + poll);
  check(!!id, 'no matching receipt; did not replay');
  record({ step: 'received', providerSubmissionId: first.submissionId, recipientCount: 1, utc: new Date(now()).toISOString() });
  const replay = accepted(await request('sender', '/api/mail/emails', payload), 'same-operation replay');
  check(replay.submissionId === first.submissionId, 'replay returned a different provider submission ID');
  const replayUntil = now() + replayWindow;
  do {
    const items = await receipts();
    check(items.length === 1 && items[0].id === id, 'mailbox receipt count or ID changed after replay');
    if (now() >= replayUntil) break;
    await wait(poll);
  } while (true);
  return { ...out, finishedUtc: new Date(now()).toISOString(),
    observation: 'one recipient message in the bounded post-replay window',
    providerSubmissionId: first.submissionId, replayWindowMs: replayWindow,
    coverage: 'application submission, recipient inbox/detail, exact-body match, deliberate same-key replay',
    notVerified: ['Admin delivery timeline', 'SMTP provider log', 'other recipient statuses',
      'quota accounting', 'attachment digest', 'duplicate prevention after observation window'] };
}

export function browserRequest(page, origin, path, payload) {
  check(new URL(page.url()).origin === origin, 'browser left the approved Webmail origin');
  return page.evaluate(async ({origin, path, payload}) => {
    if (location.origin !== origin) return {status: 0};
    const response = await fetch(origin + path, {
      method: payload ? 'POST' : 'GET', credentials: 'same-origin', redirect: 'error',
      cache: 'no-store', signal: AbortSignal.timeout(15_000),
      ...(payload ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)} : {}),
    }).catch(() => null);
    if (!response) return {status: 0};
    const body = await response.json().catch(() => null);
    return {status: response.status, body};
  }, {origin, path, payload});
}

async function cli() {
  let browser, prompt;
  const write = entry => console.log(JSON.stringify(entry));
  try {
    const cfg = config(process.env);
    check(process.stdin.isTTY, 'interactive operator terminal required');
    const lib = process.env.REVLET_R1_PLAYWRIGHT_MODULE;
    check(lib?.startsWith('/'), 'absolute installed Playwright module path required');
    const { chromium } = await import(pathToFileURL(lib).href);
    const executablePath = process.env.REVLET_R1_CHROME_PATH || undefined;
    browser = await chromium.launch({ headless: false, executablePath });
    const sender = await (await browser.newContext()).newPage();
    const recipient = await (await browser.newContext()).newPage();
    await sender.goto(cfg.origin + '/login', { waitUntil: 'domcontentloaded' });
    await recipient.goto(cfg.origin + '/login', { waitUntil: 'domcontentloaded' });
    prompt = createInterface({input: process.stdin, output: process.stdout});
    await prompt.question('Sign in via the real Webmail forms in the two disposable browser windows (sender first), then press Enter. ');
    const request = (who, path, payload) => browserRequest(who === 'sender' ? sender : recipient, cfg.origin, path, payload);
    write({status: 'OBSERVED', ...(await runDelivery(cfg, { request, record: write }))});
  } catch (error) {
    // Browser/library errors can include URLs and request values.
    const m = error instanceof Error ? error.message : '';
    write({status:'NOT_VERIFIED', utc:new Date().toISOString(),
      reason: /^(?:isolated operator |use an exact |distinct disposable |expected fixture |interactive operator |absolute installed |sender |recipient |browser left |non-synthetic |pre-existing |multiple receipts |first application |same-operation |no matching |replay returned |mailbox receipt )/.test(m) &&
        /^[A-Za-z0-9 .:;()/+-]+$/.test(m) && m.length < 160 ? m : 'browser/configuration/transport error; inspect in the authorized operator session',
      action:'Do not retry blindly. Reconcile any printed submission ID with the isolated provider queue.'});
    process.exitCode = 1;
  } finally {
    prompt?.close();
    await browser?.close().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await cli();
