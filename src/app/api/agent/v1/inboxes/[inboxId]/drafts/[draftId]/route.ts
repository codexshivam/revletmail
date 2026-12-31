import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  handleAgentError,
  jsonNoStore,
} from '@/lib/agent/access';
import { callStalwartJmap, resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';

export const runtime = 'nodejs';

export async function DELETE(
  req: Request,
  context: { params: Promise<{ inboxId: string; draftId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:draft');
    const { inboxId, draftId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId) || !/^[a-zA-Z0-9_-]{1,255}$/.test(draftId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox or draft ID.' }, 400);
    }
    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; stalwartAccountId: string | null };
    }>({ action: 'resolve_inbox', hash: principal.hash, inboxId });

    const accountId = await resolveStalwartAccountIdForSession({
      email: inbox.primaryEmail,
      stalwartAccountId: inbox.stalwartAccountId || undefined,
    });
    if (!accountId) return jsonNoStore({ ok: false, error: 'Inbox unavailable.' }, 503);

    const res = await callStalwartJmap([
      ['Email/set', { accountId, destroy: [draftId] }, 'd'],
    ]);
    const destroyed: string[] = res.methodResponses?.[0]?.[1]?.destroyed || [];
    if (!destroyed.includes(draftId)) {
      return jsonNoStore({ ok: false, error: 'Draft not found.' }, 404);
    }
    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleAgentError(err);
  }
}
