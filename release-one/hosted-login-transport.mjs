import { pathToFileURL } from 'node:url';

export function loopbackOrigin(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) ||
      !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
      !url.port || url.pathname !== '/' || url.username || url.password || url.search || url.hash) {
    throw new Error('Expected an explicit loopback origin and port, without a path or credentials.');
  }
  return url.origin;
}

const categories = new Set([
  'ERR_SSL_WRONG_VERSION_NUMBER', 'EPROTO', 'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID', 'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'ECONNREFUSED', 'ECONNRESET', 'UND_ERR_SOCKET', 'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT',
]);

export async function probe(base, label) {
  const origin = loopbackOrigin(base);
  const started = Date.now();
  const utc = new Date(started).toISOString();
  try {
    const reply = await fetch(new URL('/login', origin), {
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
      headers: { Accept: 'text/html' },
    });
    const mediaType = reply.headers.get('content-type')?.split(';')[0]?.trim();
    const html = mediaType === 'text/html';
    await reply.body?.cancel();
    return { utc, label, ms: Date.now() - started, kind: 'http',
      status: reply.status, html, ok: reply.status === 200 && html };
  } catch (err) {
    const code = err?.cause?.code ?? err?.code;
    return { utc, label, ms: Date.now() - started, kind: 'transport',
      failure: err?.name === 'TimeoutError' ? 'TIMEOUT'
        : categories.has(code) ? code : 'OTHER_TRANSPORT_ERROR', ok: false };
  }
}

async function run() {
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== '--admin-origin' || args[2] !== '--webmail-origin') {
    throw new Error('Usage: --admin-origin http://127.0.0.1:PORT --webmail-origin http://127.0.0.1:PORT');
  }
  // Validate both before any request. Use separately forwarded ports.
  const admin = loopbackOrigin(args[1]);
  const webmail = loopbackOrigin(args[3]);
  if (admin === webmail) throw new Error('Admin and Webmail must use separate tunnel origins.');
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new Error('TLS verification must stay enabled.');
  const results = await Promise.all([probe(admin, 'ADMIN_LOGIN'), probe(webmail, 'WEBMAIL_LOGIN')]);
  for (const result of results) console.log(JSON.stringify(result));
  if (results.some(({ ok }) => !ok)) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  run().catch(() => {
    console.error('Transport probe refused. Use two explicit loopback origins and keep TLS verification enabled.');
    process.exitCode = 2;
  });
}
