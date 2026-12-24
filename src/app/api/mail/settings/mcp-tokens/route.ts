import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import { requireStepUpMfa } from '@/lib/route-auth';
import { emitSiemAuditEvent } from '@/lib/governance-engine';
import { AccessError, control, issue, limit, owner } from '@/lib/mcp/access';
import { defaults, scopes } from '@/lib/mcp/scopes';

const create = z.strictObject({
  name: z.string().trim().min(1).max(80),
  scopes: z.array(z.enum(scopes)).min(1).max(6).default(defaults),
  days: z.union([z.literal(30), z.literal(90), z.literal(365), z.null()]).default(90),
  allowSend: z.boolean().default(false),
});
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

async function handle(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const identity = owner(auth.session);
  try {
    await limit('settings:' + identity.orgId + ':' + identity.uid, 20);
    if (req.method === 'GET') return reply(await control('mcp', { ...identity, action: 'list' }));
    if (req.method === 'DELETE') {
      const id = z.uuid().safeParse(req.nextUrl.searchParams.get('id'));
      if (!id.success) return reply({}, 400);
      const revoked = await control('mcp', { ...identity, action: 'revoke', id: id.data });
      void emitSiemAuditEvent({
        orgId: auth.session.orgId,
        actorUid: auth.session.userId,
        actorEmail: auth.session.email,
        action: 'MCP_TOKEN_REVOKED',
        target: id.data,
      }).catch(() => {});
      return reply(revoked);
    }
    const input = create.safeParse(await req.json().catch(() => null));
    if (!input.success || input.data.scopes.includes('mail:send') && !input.data.allowSend) return reply({}, 400);
    const challenge = requireStepUpMfa(req, auth.session);
    if (challenge) return challenge;
    const issued = await issue(identity, input.data);
    void emitSiemAuditEvent({
      orgId: auth.session.orgId,
      actorUid: auth.session.userId,
      actorEmail: auth.session.email,
      action: 'MCP_TOKEN_CREATED',
      target: input.data.name,
      metadata: { scopes: input.data.scopes, days: input.data.days },
    }).catch(() => {});
    return reply(issued, 201);
  } catch (err) {
    return reply({}, err instanceof AccessError ? err.status : 503);
  }
}
export { handle as GET, handle as POST, handle as DELETE };
