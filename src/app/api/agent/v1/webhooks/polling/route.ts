import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  handleAgentError,
  jsonNoStore,
} from '@/lib/agent/access';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:read');
    const url = new URL(req.url);
    const cursor = Math.max(0, Number(url.searchParams.get('cursor') || 0) || 0);
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 25) || 25));
    const lastId = url.searchParams.get('lastId') || undefined;
    const event = url.searchParams.get('event') || undefined;
    const inboxId = url.searchParams.get('inboxId') || undefined;

    const res = await agentControl<{
      events: unknown[];
      nextCursor: number;
      nextLastId: string | null;
    }>({
      action: 'poll_events',
      hash: principal.hash,
      cursor,
      limit,
      ...(lastId ? { lastId } : {}),
      ...(event ? { event } : {}),
      ...(inboxId ? { inboxId } : {}),
    });
    return jsonNoStore({
      ok: true,
      events: res.events,
      nextCursor: res.nextCursor,
      nextLastId: res.nextLastId,
    });
  } catch (err) {
    return handleAgentError(err);
  }
}
