import { z } from 'zod';
import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  handleAgentError,
  jsonNoStore,
  logAgentEvent,
  readAgentJsonBody,
} from '@/lib/agent/access';
import { saveMailDraft } from '@/lib/mail-drafts';

export const runtime = 'nodejs';

const email = z.email().max(254).toLowerCase();
const draftSchema = z.object({
  to: z.array(email).min(1).max(50),
  cc: z.array(email).max(50).optional(),
  bcc: z.array(email).max(50).optional(),
  subject: z.string().max(500).regex(/^[^\r\n\0]*$/),
  bodyText: z.string().max(64_000),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ inboxId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:draft');
    const { inboxId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox ID.' }, 400);
    }

    const parsed = draftSchema.safeParse(await readAgentJsonBody(req));
    if (!parsed.success) {
      return jsonNoStore({ ok: false, error: 'Invalid draft payload.' }, 400);
    }

    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; stalwartAccountId: string | null };
    }>({
      action: 'resolve_inbox',
      hash: principal.hash,
      inboxId,
    });

    const response = await saveMailDraft(
      {
        orgId: principal.orgId,
        userId: principal.agentId,
        email: inbox.primaryEmail,
        stalwartAccountId: inbox.stalwartAccountId || undefined,
      },
      {
        ...parsed.data,
        fromEmail: inbox.primaryEmail,
      }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return jsonNoStore({ ok: false, error: data?.error || 'Could not save draft.' }, response.status);
    }

    logAgentEvent(principal.hash, {
      eventAction: 'email.drafted',
      status: 'ok',
      summary: `Saved draft in ${inbox.primaryEmail} for ${parsed.data.to[0]}`,
      inboxId: inbox.inboxId,
      inboxEmail: inbox.primaryEmail,
      metadata: { to: parsed.data.to, subject: parsed.data.subject, draftId: data.draftId },
    });

    return jsonNoStore({ ok: true, draftId: data.draftId }, 201);
  } catch (err) {
    return handleAgentError(err);
  }
}
