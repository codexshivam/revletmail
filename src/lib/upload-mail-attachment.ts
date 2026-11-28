import type { JmapAttachment } from '@/types/schema';

export async function uploadMailAttachment(
  file: File,
  signal: AbortSignal,
  onProgress?: (percentage: number) => void,
): Promise<JmapAttachment> {
  const authorization = await fetch('/api/mail/attachments', {
    method: 'PUT', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: file.name, type: file.type, size: file.size }),
  });
  if (!authorization.ok) throw new Error('Could not authorize the attachment. Check its size and retry.');
  const { transfer } = await authorization.json() as { transfer: { url: string; token: string } | null };
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open(transfer ? 'PUT' : 'POST', transfer?.url || '/api/mail/attachments');
    request.responseType = 'json';
    request.timeout = 90000;
    request.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    if (transfer) {
      request.setRequestHeader('Authorization', `Bearer ${transfer.token}`);
    } else {
      request.setRequestHeader('X-Revlet-File-Name', encodeURIComponent(file.name));
      request.setRequestHeader('X-Revlet-File-Size', String(file.size));
    }
    signal.addEventListener('abort', abort, { once: true });
    request.onloadend = () => signal.removeEventListener('abort', abort);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300 && request.response?.attachment) {
        resolve(request.response.attachment);
      } else {
        reject(new Error(request.response?.error || (request.status === 413
          ? 'This file exceeds the upload limit.'
          : 'The mail server did not accept the file.')));
      }
    };
    request.onerror = request.ontimeout = () => reject(new Error('The upload was interrupted. Please retry.'));
    request.onabort = () => reject(new DOMException('Upload canceled', 'AbortError'));
    request.send(file);
  });
}
