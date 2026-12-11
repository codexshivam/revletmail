import { NextRequest, NextResponse } from 'next/server';
import { requireStepUpMfa } from '@/lib/route-auth';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import { emitSiemAuditEvent, getPersistedSiemEvents } from '@/lib/governance-engine';

const auditHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const ALLOWED_AUDIT_ROLES = new Set(['ORG_ADMIN', 'SECURITY_ADMIN', 'COMPLIANCE_ADMIN']);

export async function GET(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;

  if (!auth.session.role || !ALLOWED_AUDIT_ROLES.has(auth.session.role)) {
    return NextResponse.json({ ok: false, error: 'Forbidden: administrator role required.' }, { status: 403 });
  }

  const stepUpErr = requireStepUpMfa(req, auth.session);
  if (stepUpErr) return stepUpErr;

  const orgFilename = auth.session.orgId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'organization';
  const format = (req.nextUrl.searchParams.get('format') || 'json').toLowerCase();

  if (!['json', 'ndjson', 'cef'].includes(format)) {
    return NextResponse.json({ ok: false, error: 'Choose JSON, NDJSON, or CEF.' }, { status: 400, headers: auditHeaders });
  }

  await emitSiemAuditEvent({
    orgId: auth.session.orgId,
    actorUid: auth.session.userId,
    actorEmail: auth.session.email,
    action: 'SIEM_BUFFER_EXPORTED',
    target: auth.session.orgId,
    metadata: { format },
  });

  const events = await getPersistedSiemEvents(auth.session.orgId).catch(() => null);
  if (!events) return NextResponse.json({ ok: false, error: 'Audit storage unavailable.' }, { status: 503, headers: auditHeaders });

  if (format === 'ndjson') {
    const ndjson = events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : '');
    return new NextResponse(ndjson, {
      headers: {
        ...auditHeaders,
        'Content-Type': 'application/x-ndjson',
        'Content-Disposition': `attachment; filename="revletmail-siem-${orgFilename}.ndjson"`,
        'X-Siem-Event-Count': String(events.length),
      },
    });
  }

  if (format === 'cef') {
    const escapeCef = (value: unknown) => String(value ?? '').replace(/\\/g, '\\\\').replace(/[\r\n]/g, ' ');
    const header = (value: unknown) => escapeCef(value).replace(/\|/g, '\\|');
    const extension = (value: unknown) => escapeCef(value).replace(/=/g, '\\=');
    const cef = events
      .map(
        (e) =>
          `CEF:0|Revlet|RevletMail|1.0|${header(e.action)}|${header(e.action)}|5|rt=${extension(e.createdAt)} suser=${extension(e.actorEmail || e.actorUid)} cs1=${extension(e.target)} cs1Label=Target`
      )
      .join('\n');
    return new NextResponse(cef, {
      headers: {
        ...auditHeaders,
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="revletmail-siem-${orgFilename}.log"`,
      },
    });
  }

  return NextResponse.json({ ok: true, count: events.length, events }, {
    headers: { ...auditHeaders, 'Content-Disposition': `attachment; filename="revletmail-siem-${orgFilename}.json"` },
  });
}
