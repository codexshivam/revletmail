import { origin } from '@/lib/mcp/access';
import { scopes } from '@/lib/mcp/scopes';

export function GET() {
  return Response.json({ resource: origin() + '/api/mcp', authorization_servers: [origin()],
    scopes_supported: scopes, bearer_methods_supported: ['header'] });
}
