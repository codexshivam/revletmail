import { boundedBytes } from '@/lib/mcp/access';
import { failure, json, exchange, throttle } from '@/lib/mcp/oauth';

export async function POST(req: Request) {
  try {
    await throttle(req);
    if (!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return json({ error: 'invalid_request' }, 400);
    return json(await exchange(new URLSearchParams((await boundedBytes(req.body, 8192)).toString())));
  } catch (err) { return failure(err, 'invalid_grant'); }
}
