import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import { requireStepUpMfa } from '@/lib/route-auth';
import { emitSiemAuditEvent } from '@/lib/governance-engine';
import { owner } from '@/lib/mcp/access';
import { consent, failure, json, throttle } from '@/lib/mcp/oauth';

async function handle(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  try {
    await throttle(req);
    const identity = owner(auth.session);
    if (req.method === 'GET') return json(await consent(req.nextUrl.searchParams, identity));
    const decision = z.object({ accept: z.boolean(), allowSend: z.boolean(), email: z.literal(identity.email) }).parse(await req.json());
    if (decision.accept) {
      const challenge = requireStepUpMfa(req, auth.session);
      if (challenge) return challenge;
    }
    const result = await consent(req.nextUrl.searchParams, identity, decision);
    void emitSiemAuditEvent({
      orgId: auth.session.orgId,
      actorUid: auth.session.userId,
      actorEmail: auth.session.email,
      action: decision.accept ? 'MCP_OAUTH_CONSENT_GRANTED' : 'MCP_OAUTH_CONSENT_DENIED',
      target: req.nextUrl.searchParams.get('client_id') || 'oauth_client',
      metadata: { allowSend: decision.allowSend },
    }).catch(() => {});
    return json(result);
  } catch (err) { return failure(err, 'invalid_request'); }
}

export { handle as GET, handle as POST };
