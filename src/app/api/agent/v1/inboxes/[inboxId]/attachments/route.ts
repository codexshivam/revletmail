import {
  agentControl,
  authenticateAgent,
  handleAgentError,
  jsonNoStore,
} from '@/lib/agent/access';
import {
  buildJmapBlobUrl,
  getJmapSessionMetadata,
  getStalwartConfig,
  resolveStalwartAccountIdForSession,
  stalwartFetch,
} from '@/lib/mail-server-client';
import { signAttachmentMeta } from '@/lib/mail-submission';

export const runtime = 'nodejs';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB

export async function POST(
  req: Request,
  context: { params: Promise<{ inboxId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    if (!principal.scopes.includes('agent:send') && !principal.scopes.includes('agent:draft')) {
      return jsonNoStore({ ok: false, error: 'Missing permission to upload attachments.' }, 403);
    }
    const { inboxId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox ID.' }, 400);
    }

    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; stalwartAccountId: string | null };
    }>({ action: 'resolve_inbox', hash: principal.hash, inboxId });

    const accountId = await resolveStalwartAccountIdForSession({
      email: inbox.primaryEmail,
      stalwartAccountId: inbox.stalwartAccountId || undefined,
    });
    if (!accountId) return jsonNoStore({ ok: false, error: 'Inbox unavailable.' }, 503);

    const contentType = req.headers.get('content-type') || '';
    let bytes: ArrayBuffer;
    let fileName = 'attachment';
    let mimeType = 'application/octet-stream';

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      if (!(file instanceof File)) {
        return jsonNoStore({ ok: false, error: 'Missing "file" form field.' }, 400);
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return jsonNoStore({ ok: false, error: 'Attachment exceeds 10 MiB limit.' }, 413);
      }
      fileName = file.name.replace(/[^\w.-]/g, '_').slice(0, 120) || 'attachment';
      mimeType = file.type || 'application/octet-stream';
      bytes = await file.arrayBuffer();
    } else {
      bytes = await req.arrayBuffer();
      if (!bytes.byteLength) return jsonNoStore({ ok: false, error: 'Empty upload body.' }, 400);
      if (bytes.byteLength > MAX_UPLOAD_BYTES) {
        return jsonNoStore({ ok: false, error: 'Attachment exceeds 10 MiB limit.' }, 413);
      }
      const headerName = req.headers.get('x-filename');
      if (headerName) fileName = headerName.replace(/[^\w.-]/g, '_').slice(0, 120) || 'attachment';
      if (contentType) mimeType = contentType.split(';')[0].trim() || 'application/octet-stream';
    }

    const jmap = await getJmapSessionMetadata().catch(() => null);
    const uploadUrl = buildJmapBlobUrl(
      jmap?.uploadUrl,
      '/jmap/upload/{accountId}/',
      { accountId }
    );
    const { authHeader } = getStalwartConfig();
    const uploadRes = await stalwartFetch(uploadUrl, {
      method: 'POST',
      headers: { Authorization: authHeader, 'Content-Type': mimeType },
      body: Buffer.from(bytes),
    });
    if (!uploadRes.ok) {
      return jsonNoStore({ ok: false, error: 'Failed to store attachment.' }, 502);
    }
    const uploaded = await uploadRes.json().catch(() => ({}));
    if (!uploaded?.blobId) {
      return jsonNoStore({ ok: false, error: 'Mail server did not return a blobId.' }, 502);
    }

    const blobId = String(uploaded.blobId);
    const storedType = String(uploaded.type || mimeType);
    const storedSize = Number(uploaded.size || bytes.byteLength);
    const verificationToken = signAttachmentMeta({
      blobId,
      accountId,
      ownerEmail: inbox.primaryEmail,
      name: fileName,
      type: storedType,
      size: storedSize,
    });

    return jsonNoStore(
      {
        ok: true,
        attachment: {
          blobId,
          name: fileName,
          type: storedType,
          size: storedSize,
          ...(verificationToken ? { verificationToken } : {}),
        },
      },
      201
    );
  } catch (err) {
    return handleAgentError(err);
  }
}
