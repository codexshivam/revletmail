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

const eventsSchema = z
  .array(
    z.enum([
      'email.received',
      'email.sent',
      'email.drafted',
      'inbox.created',
      'inbox.retired',
      'policy.blocked',
    ])
  )
  .min(1)
  .max(6);

const createSchema = z.object({
  url: z.string().trim().min(8).max(2048),
  events: eventsSchema,
});

export async function GET(req: Request) {
  try {
    const principal = await authenticateAgent(req);
    if (!principal.scopes.includes('agent:inboxes') && !principal.scopes.includes('agent:read')) {
      return jsonNoStore({ ok: false, error: 'Missing permission to list webhooks.' }, 403);
    }
    const res = await agentControl<{ webhooks: unknown[] }>({
      action: 'list_webhooks',
      hash: principal.hash,
    });
    return jsonNoStore({ ok: true, webhooks: res.webhooks });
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
      return jsonNoStore({ ok: false, error: 'Invalid webhook parameters.' }, 400);
    }
    const res = await agentControl<{ webhook: unknown; secret: string }>({
      action: 'create_webhook',
      hash: principal.hash,
      ...parsed.data,
    });
    return jsonNoStore({ ok: true, webhook: res.webhook, secret: res.secret }, 201);
  } catch (err) {
    return handleAgentError(err);
  }
}
