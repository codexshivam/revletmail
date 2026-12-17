import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { AccessError, authorize, boundedBytes, digest, limit, origin } from '@/lib/mcp/access';
import { createServer, operation } from '@/lib/mcp/server';

export const runtime = 'nodejs';

function error(status: number) {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (status === 401) headers.set('WWW-Authenticate', 'Bearer resource_metadata="' + origin() + '/.well-known/oauth-protected-resource/api/mcp"');
  if (status === 429) headers.set('Retry-After', '60');
  return Response.json({ error: status === 401 ? 'Bearer token required or expired.' : 'MCP request unavailable.' }, { status, headers });
}

export async function POST(req: Request) {
  if (req.headers.has('origin') && req.headers.get('origin') !== origin()) return error(403);
  try {
    await limit('ip:' + (req.headers.get('x-forwarded-for')?.split(',')[0] || 'local'), 300);
    const match = /^Bearer (rv_mcp_[\w-]{43})$/i.exec(req.headers.get('authorization') || '');
    if (!match) return error(401);
    const hash = digest(match[1]);
    await limit('token:' + hash);
    const body = JSON.parse((await boundedBytes(req.body, 128 * 1024)).toString());
    if (!body || typeof body.method !== 'string' || Array.isArray(body)) return error(400);
    const principal = await authorize(hash, operation(body));
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    const server = createServer(principal);
    await server.connect(transport);
    try {
      const response = await transport.handleRequest(req, { parsedBody: body });
      response.headers.set('Cache-Control', 'no-store');
      return response;
    } finally { await server.close(); }
  } catch (err) {
    return error(err instanceof AccessError ? err.status : err instanceof SyntaxError ? 400 : 503);
  }
}

export function GET() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}
