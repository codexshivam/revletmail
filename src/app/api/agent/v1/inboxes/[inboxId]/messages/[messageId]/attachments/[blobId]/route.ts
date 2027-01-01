import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  handleAgentError,
  jsonNoStore,
} from '@/lib/agent/access';
import {
  buildJmapBlobUrl,
  callStalwartJmap,
  getJmapSessionMetadata,
  getMailboxMessageBlob,
  getStalwartConfig,
  resolveStalwartAccountIdForSession,
  stalwartFetch,
} from '@/lib/mail-server-client';
import { extract, MailError, metadata } from '@/lib/mcp/content';

export const runtime = 'nodejs';

export async function GET(
  req: Request,
  context: { params: Promise<{ inboxId: string; messageId: string; blobId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:read');
    const { inboxId, messageId, blobId } = await context.params;
    if (
      !/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId) ||
      !/^[a-zA-Z0-9_-]{1,255}$/.test(messageId) ||
      !/^[a-zA-Z0-9_-]{1,255}$/.test(blobId)
    ) {
      return jsonNoStore({ ok: false, error: 'Invalid ID.' }, 400);
    }

    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; stalwartAccountId: string | null };
    }>({ action: 'resolve_inbox', hash: principal.hash, inboxId });

    const accountId = await resolveStalwartAccountIdForSession({
      email: inbox.primaryEmail,
      stalwartAccountId: inbox.stalwartAccountId || undefined,
    });
    if (!accountId) return jsonNoStore({ ok: false, error: 'Inbox unavailable.' }, 503);

    const res = await callStalwartJmap([
      ['Email/get', { accountId, ids: [messageId], properties: ['attachments'] }, 'a'],
    ]);
    const part = res.methodResponses?.[0]?.[1]?.list?.[0]?.attachments?.find(
      (a: { blobId: string }) => a.blobId === blobId
    );
    if (!part) return jsonNoStore({ ok: false, error: 'Attachment not found.' }, 404);

    const url = new URL(req.url);
    if (url.searchParams.get('download') === 'true') {
      const owned = await getMailboxMessageBlob(accountId, messageId, blobId, 'attachment');
      if (!owned) return jsonNoStore({ ok: false, error: 'Attachment unavailable.' }, 404);
      const safeName = String(part.name || 'attachment').replace(/[^\w.-]/g, '_');
      const jmap = await getJmapSessionMetadata().catch(() => null);
      const downloadUrl = buildJmapBlobUrl(
        jmap?.downloadUrl,
        '/jmap/download/{accountId}/{blobId}/{name}',
        { accountId, blobId, name: safeName }
      );
      const { authHeader } = getStalwartConfig();
      const blobRes = await stalwartFetch(downloadUrl, {
        method: 'GET',
        headers: { Authorization: authHeader },
      });
      if (!blobRes.ok) return jsonNoStore({ ok: false, error: 'Attachment unavailable.' }, 404);
      const bytes = await blobRes.arrayBuffer();
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': part.type || 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${safeName}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const extractText = url.searchParams.get('extractText') === 'true';
    let content: unknown;
    if (extractText) {
      try {
        content = await extract(accountId, part);
      } catch (err) {
        if (err instanceof MailError) {
          return jsonNoStore({ ok: false, error: err.message }, 422);
        }
        throw err;
      }
    }
    return jsonNoStore({
      ok: true,
      trust: 'untrusted_external_email',
      attachment: {
        ...metadata(part),
        ...(extractText ? { content } : {}),
      },
    });
  } catch (err) {
    return handleAgentError(err);
  }
}
