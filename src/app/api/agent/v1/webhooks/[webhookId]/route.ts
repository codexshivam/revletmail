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
  context: { params: Promise<{ webhookId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:inboxes');
    const { webhookId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(webhookId)) {
      return jsonNoStore({ ok: false, error: 'Invalid webhook ID.' }, 400);
    }
    await agentControl({
      action: 'delete_webhook',
      hash: principal.hash,
      webhookId,
    });
    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleAgentError(err);
  }
}
