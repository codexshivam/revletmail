import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  handleAgentError,
  jsonNoStore,
} from '@/lib/agent/access';

export const runtime = 'nodejs';

export async function DELETE(
  req: Request,
  context: { params: Promise<{ inboxId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:inboxes');
    const { inboxId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox ID.' }, 400);
    }
    await agentControl({
      action: 'retire_inbox',
      hash: principal.hash,
      inboxId,
    });
    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleAgentError(err);
  }
}
