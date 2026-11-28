import crypto from 'node:crypto';

type Transfer = {
  accountId: string;
  name: string;
} & ({ operation: 'upload'; size: number; type: string } |
  { operation: 'download'; blobId: string; type: 'message/rfc822' | 'application/octet-stream' });

export function issueMailTransfer(transfer: Transfer) {
  const endpoint = process.env.REVLET_MAIL_TRANSFER_URL?.trim();
  const secret = process.env.REVLET_MAIL_TRANSFER_SECRET?.trim();
  if (!endpoint || !secret) return null;
  const worker = new URL(endpoint);
  if (worker.protocol !== 'https:' || worker.username || worker.password) {
    throw new Error('Mail transfer endpoint requires HTTPS.');
  }
  worker.pathname = '/mail-transfer';
  worker.search = '';
  worker.hash = '';
  const claims = Buffer.from(JSON.stringify({
    ...transfer, expires: Date.now() + 5 * 60 * 1000, nonce: crypto.randomUUID(),
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(claims).digest('base64url');
  return { url: worker, token: `${claims}.${signature}` };
}
