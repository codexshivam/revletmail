import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import { getStalwartConfig, stalwartFetch, resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';

const MAX_IMPORT_BYTES = 25 * 1024 * 1024; // 25 MB per self-service request

function splitMbox(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const messages: string[] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (line.startsWith('From ') && current.length > 0) {
      if (messages.length >= 500) return [];
      messages.push(current.join('\r\n'));
      current = [];
    } else if (!line.startsWith('From ')) {
      current.push(line.startsWith('>From ') ? line.slice(1) : line);
    }
  }
  if (current.length > 0) {
    if (messages.length >= 500) return [];
    messages.push(current.join('\r\n'));
  }
  return messages.filter((m) => m.trim().length > 0);
}

export async function POST(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;

  const expectedOrigin = new URL(
    process.env.NEXT_PUBLIC_APP_URL ||
      (process.env.NODE_ENV === 'production' ? 'https://mail.revlet.me' : req.nextUrl.origin)
  ).origin;
  if (req.headers.get('origin') !== expectedOrigin) {
    return NextResponse.json({ ok: false, error: 'Invalid request origin.' }, { status: 403 });
  }
  const { orgId, userId, email } = auth.session;
  const secret = process.env.REVLET_MAIL_INTERNAL_SECRET?.trim();
  const base = process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me';
  const url = new URL('/api/mail/v1/session', base);
  if (!secret || url.protocol !== 'https:') {
    return NextResponse.json({ ok: false, error: 'Import unavailable.' }, { status: 503 });
  }
  url.search = new URLSearchParams({ orgId, userId, email }).toString();
  const live = await fetch(url, {
    headers: { Authorization: `Bearer ${secret}` }, redirect: 'error',
    cache: 'no-store', signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  const data = live?.ok ? await live.json().catch(() => null) : null;
  if (!data?.active || data.organization?.id !== orgId || data.organization.allowUserSelfMigration !== true ||
      data.mailbox?.id !== userId || data.mailbox.primaryEmail?.toLowerCase() !== email.toLowerCase()) {
    return NextResponse.json({ ok: false, error: 'Self-service import is unavailable for this mailbox.' }, { status: 403 });
  }

  const reader = req.body?.getReader();
  if (!reader) return NextResponse.json({ ok: false, error: 'Missing upload.' }, { status: 400 });
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_IMPORT_BYTES + 65536) {
      await reader.cancel();
      return NextResponse.json({ ok: false, error: 'Upload exceeds 25 MB.' }, { status: 413 });
    }
    chunks.push(value);
  }
  const formData = await new Response(Buffer.concat(chunks), {
    headers: { 'Content-Type': req.headers.get('content-type') || '' },
  }).formData().catch(() => null);
  const file = formData?.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: 'Missing .mbox or .eml file.' }, { status: 400 });
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return NextResponse.json({ ok: false, error: 'File exceeds 25 MB self-service limit.' }, { status: 413 });
  }

  const fileName = file.name.toLowerCase();
  if (!fileName.endsWith('.eml') && !fileName.endsWith('.mbox')) {
    return NextResponse.json({ ok: false, error: 'Only .eml and .mbox files are supported.' }, { status: 400 });
  }

  const rawText = Buffer.from(await file.arrayBuffer()).toString('latin1');
  const messages = fileName.endsWith('.mbox') ? splitMbox(rawText) : [rawText];
  if (!file.size || messages.length === 0) {
    return NextResponse.json({ ok: false, error: 'Provide 1 to 500 messages per upload.' }, { status: 400 });
  }

  const { baseUrl, authHeader } = getStalwartConfig();
  const accountId = await resolveStalwartAccountIdForSession({
    orgId, userId, email, stalwartAccountId: data.mailbox.stalwartAccountId,
  }).catch(() => null);
  if (!accountId) {
    return NextResponse.json({ ok: false, error: 'Mailbox account not found.' }, { status: 404 });
  }

  // Resolve INBOX id
  const mbRes = await stalwartFetch(`${baseUrl}/jmap/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authHeader },
    body: JSON.stringify({
      using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'],
      methodCalls: [['Mailbox/get', { accountId }, 'm0']],
    }),
  });
  const mbJson = await mbRes.json();
  const inbox = (mbJson.methodResponses?.[0]?.[1]?.list || []).find((m: any) => m.role === 'inbox');
  if (!inbox?.id) {
    return NextResponse.json({ ok: false, error: 'Target INBOX folder not found.' }, { status: 500 });
  }

  let imported = 0;
  for (let i = 0; i < messages.length; i += 20) {
    const slice = messages.slice(i, i + 20);
    const emailsPayload: Record<string, any> = {};

    for (let j = 0; j < slice.length; j++) {
      const up = await stalwartFetch(`${baseUrl}/jmap/upload/${encodeURIComponent(accountId)}/`, {
        method: 'POST',
        headers: { Authorization: authHeader, 'Content-Type': 'message/rfc822' },
        body: Buffer.from(slice[j], 'latin1'),
      });
      if (!up.ok) continue;
      const upJson = await up.json();
      if (upJson.blobId) {
        emailsPayload[`imp_${j}`] = {
          blobId: upJson.blobId,
          mailboxIds: { [inbox.id]: true },
          keywords: { $seen: true },
        };
      }
    }

    if (Object.keys(emailsPayload).length > 0) {
      const impRes = await stalwartFetch(`${baseUrl}/jmap/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authHeader },
        body: JSON.stringify({
          using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'],
          methodCalls: [['Email/import', { accountId, emails: emailsPayload }, 'imp0']],
        }),
      });
      if (impRes.ok) {
        const impJson = await impRes.json();
        imported += Object.keys(impJson.methodResponses?.[0]?.[1]?.created || {}).length;
      }
    }
  }

  if (imported !== messages.length) {
    return NextResponse.json({ ok: false, error: `Imported ${imported} of ${messages.length} messages. Review your inbox before retrying.` }, { status: 502 });
  }
  return NextResponse.json({ ok: true, imported, totalFound: messages.length });
}
