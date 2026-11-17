import { NextRequest, NextResponse } from 'next/server';
import { requireRole, requireStepUpMfa } from '@/lib/route-auth';
import { emitSiemAuditEvent, getPersistedSiemEvents } from '@/lib/governance-engine';

export async function GET(req: NextRequest) {
  const auth = requireRole(req, ['ORG_ADMIN', 'SECURITY_ADMIN', 'COMPLIANCE_ADMIN']);
  if (!auth.ok) return auth.response;

  const stepUpErr = requireStepUpMfa(req, auth.session);
  if (stepUpErr) return stepUpErr;

  const format = (req.nextUrl.searchParams.get('format') || 'json').toLowerCase();

  await emitSiemAuditEvent({
    orgId: auth.session.orgId,
    actorUid: auth.session.userId,
    actorEmail: auth.session.email,
    action: 'SIEM_BUFFER_EXPORTED',
    target: auth.session.orgId,
    metadata: { format },
  });

  const events = await getPersistedSiemEvents(auth.session.orgId);

  if (format === 'ndjson') {
    const ndjson = events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : '');
    return new NextResponse(ndjson, {
      headers: {
        'Content-Type': 'application/x-ndjson',
        'Content-Disposition': `attachment; filename="revletmail-siem-${auth.session.orgId}.ndjson"`,
        'X-Siem-Event-Count': String(events.length),
      },
    });
  }

  if (format === 'cef') {
    const cef = events
      .map(
        (e) =>
          `CEF:0|Revlet|RevletMail|1.0|${e.action}|${e.action}|5|rt=${e.createdAt} suser=${e.actorEmail || e.actorUid} cs1=${e.target} cs1Label=Target`
      )
      .join('\n');
    return new NextResponse(cef, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="revletmail-siem-${auth.session.orgId}.log"`,
      },
    });
  }

  return NextResponse.json({ ok: true, count: events.length, events });
}
