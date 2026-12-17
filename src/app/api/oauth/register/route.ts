import { boundedBytes } from '@/lib/mcp/access';
import { failure, json, register, throttle } from '@/lib/mcp/oauth';

export async function POST(req: Request) {
  try {
    await throttle(req);
    if (!req.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'invalid_client_metadata' }, 400);
    return json(await register(JSON.parse((await boundedBytes(req.body, 16384)).toString())), 201);
  } catch (err) { return failure(err, 'invalid_client_metadata'); }
}
