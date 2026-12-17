import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import { requireStepUpMfa } from '@/lib/route-auth';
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
    return json(await consent(req.nextUrl.searchParams, identity, decision));
  } catch (err) { return failure(err, 'invalid_request'); }
}

export { handle as GET, handle as POST };
