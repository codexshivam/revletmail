import { z } from 'zod';
import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  handleAgentError,
  jsonNoStore,
  readAgentJsonBody,
} from '@/lib/agent/access';

export const runtime = 'nodejs';

const createSchema = z.object({
  emailPrefix: z.string().trim().min(1).max(64),
  displayName: z.string().trim().max(120).optional(),
  ttlDays: z.number().int().min(1).max(365).nullable().optional(),
  useSandbox: z.boolean().optional(),
  podId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).nullable().optional(),
});

export async function GET(req: Request) {
  try {
    const principal = await authenticateAgent(req);
    if (!principal.scopes.includes('agent:inboxes') && !principal.scopes.includes('agent:read')) {
      return jsonNoStore({ ok: false, error: 'Missing permission to list email addresses.' }, 403);
    }
    const url = new URL(req.url);
    const podId = url.searchParams.get('podId') || undefined;
    const res = await agentControl<{ inboxes: unknown[] }>({
      action: 'list_inboxes',
      hash: principal.hash,
      ...(podId ? { podId } : {}),
    });
    return jsonNoStore({ ok: true, inboxes: res.inboxes });
  } catch (err) {
    return handleAgentError(err);
  }
}

export async function POST(req: Request) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:inboxes');
    const parsed = createSchema.safeParse(await readAgentJsonBody(req));
    if (!parsed.success) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox parameters.' }, 400);
    }
    const res = await agentControl<{ inbox: unknown }>({
      action: 'create_inbox',
      hash: principal.hash,
      ...parsed.data,
    });
    return jsonNoStore({ ok: true, inbox: res.inbox }, 201);
  } catch (err) {
    return handleAgentError(err);
  }
}
