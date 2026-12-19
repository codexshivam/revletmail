import type { JmapAttachment } from '@/types/schema';

export async function uploadMailAttachment(
  file: File,
  signal: AbortSignal,
  onProgress?: (percentage: number) => void,
): Promise<JmapAttachment> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open('POST', '/api/mail/attachments');
    request.responseType = 'json';
    request.timeout = 90000;
    request.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    request.setRequestHeader('X-Revlet-File-Name', encodeURIComponent(file.name));
    request.setRequestHeader('X-Revlet-File-Size', String(file.size));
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
          ? 'This file exceeds the 15 MB per-file upload limit.'
          : 'The mail server did not accept the file.')));
      }
    };
    request.onerror = request.ontimeout = () => reject(new Error('The upload was interrupted. Please retry.'));
    request.onabort = () => reject(new DOMException('Upload canceled', 'AbortError'));
    request.send(file);
  });
}
