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

const createPodSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).optional(),
  metadata: z.record(z.string(), z.string().max(200)).optional(),
});

export async function GET(req: Request) {
  try {
    const principal = await authenticateAgent(req);
    if (!principal.scopes.includes('agent:inboxes') && !principal.scopes.includes('agent:read')) {
      return jsonNoStore({ ok: false, error: 'Missing permission to list pods.' }, 403);
    }
    const res = await agentControl<{ pods: unknown[] }>({
      action: 'list_pods',
      hash: principal.hash,
    });
    return jsonNoStore({ ok: true, pods: res.pods });
  } catch (err) {
    return handleAgentError(err);
  }
}

export async function POST(req: Request) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:inboxes');
    const parsed = createPodSchema.safeParse(await readAgentJsonBody(req));
    if (!parsed.success) {
      return jsonNoStore({ ok: false, error: 'Invalid pod parameters.' }, 400);
    }
    const res = await agentControl<{ pod: unknown }>({
      action: 'create_pod',
      hash: principal.hash,
      ...parsed.data,
    });
    return jsonNoStore({ ok: true, pod: res.pod }, 201);
  } catch (err) {
    return handleAgentError(err);
  }
}
