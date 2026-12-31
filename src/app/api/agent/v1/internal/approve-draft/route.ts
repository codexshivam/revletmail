import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { callStalwartJmap } from '@/lib/mail-server-client';
import { submitOutboundMail } from '@/lib/mail-submission';
import { readAgentJsonBody } from '@/lib/agent/access';

export const runtime = 'nodejs';

const schema = z.object({
  orgId: z.string().min(1).max(128),
  agentId: z.string().min(1).max(128),
  inboxId: z.string().min(1).max(128),
  inboxEmail: z.email().max(254),
  displayName: z.string().max(120).optional(),
  accountId: z.string().min(1).max(255),
  draftId: z.string().min(1).max(255),
});

function authorized(req: Request): boolean {
  const expected = process.env.REVLET_MAIL_INTERNAL_SECRET?.trim();
  const header = req.headers.get('authorization') || '';
  if (!expected || !header.startsWith('Bearer ')) return false;
  const a = Buffer.from(header.slice(7), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!authorized(req)) {
    return Response.json({ ok: false, error: 'Unauthorized.' }, { status: 401 });
  }
  const parsed = schema.safeParse(await readAgentJsonBody(req).catch(() => null));
  if (!parsed.success) {
    return Response.json({ ok: false, error: 'Invalid request.' }, { status: 400 });
  }
  const input = parsed.data;

  try {
    const getRes = await callStalwartJmap([
      [
        'Email/get',
        {
          accountId: input.accountId,
          ids: [input.draftId],
          properties: ['id', 'to', 'cc', 'bcc', 'subject', 'textBody', 'htmlBody', 'bodyValues', 'inReplyTo', 'references'],
          fetchTextBodyValues: true,
          fetchHTMLBodyValues: true,
          maxBodyValueBytes: 65536,
        },
        'g',
      ],
    ]);
    const draft = getRes.methodResponses?.[0]?.[1]?.list?.[0];
    if (!draft) {
      return Response.json({ ok: false, error: 'Draft not found.' }, { status: 404 });
    }
    const to: string[] = (draft.to || []).map((a: { email: string }) => a.email).filter(Boolean);
    const cc: string[] = (draft.cc || []).map((a: { email: string }) => a.email).filter(Boolean);
    const bcc: string[] = (draft.bcc || []).map((a: { email: string }) => a.email).filter(Boolean);
    if (!to.length) {
      return Response.json({ ok: false, error: 'Draft has no recipients.' }, { status: 400 });
    }

    const bodyText = (draft.textBody || [])
      .map((p: { partId: string }) => draft.bodyValues?.[p.partId]?.value || '')
      .join('\n');
    const bodyHtml = (draft.htmlBody || [])
      .map((p: { partId: string }) => draft.bodyValues?.[p.partId]?.value || '')
      .join('\n');

    const result = await submitOutboundMail({
      channel: 'Agent',
      orgId: input.orgId,
      actorUid: input.agentId,
      ownerEmail: input.inboxEmail,
      accountId: input.accountId,
      fromEmail: input.inboxEmail,
      fromName: input.displayName,
      to,
      cc: cc.length ? cc : undefined,
      bcc: bcc.length ? bcc : undefined,
      subject: String(draft.subject || ''),
      bodyText: bodyText || '',
      bodyHtml: bodyHtml || undefined,
      inReplyTo: Array.isArray(draft.inReplyTo) ? draft.inReplyTo : undefined,
      references: Array.isArray(draft.references) ? draft.references : undefined,
    });

    if (!result.ok) {
      return Response.json(
        { ok: false, error: result.quarantined ? 'Message quarantined by policy.' : 'Failed to send draft.' },
        { status: result.status === 429 ? 429 : 403 }
      );
    }

    await callStalwartJmap([
      ['Email/set', { accountId: input.accountId, destroy: [input.draftId] }, 'd'],
    ]).catch(() => {});

    return Response.json({
      ok: true,
      emailId: result.emailId,
      deliveryState: result.deliveryState,
      to,
      subject: String(draft.subject || ''),
    });
  } catch {
    return Response.json({ ok: false, error: 'Could not approve draft.' }, { status: 500 });
  }
}
