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
  context: { params: Promise<{ podId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:inboxes');
    const { podId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(podId)) {
      return jsonNoStore({ ok: false, error: 'Invalid pod ID.' }, 400);
    }
    await agentControl({
      action: 'delete_pod',
      hash: principal.hash,
      podId,
    });
    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleAgentError(err);
  }
}
