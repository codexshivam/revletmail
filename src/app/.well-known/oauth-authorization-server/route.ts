import { origin } from '@/lib/mcp/access';
import { scopes } from '@/lib/mcp/scopes';

export function GET() {
  const issuer = origin();
  return Response.json({
    issuer, authorization_endpoint: issuer + '/oauth/authorize', token_endpoint: issuer + '/api/oauth/token',
    registration_endpoint: issuer + '/api/oauth/register', response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], scopes_supported: scopes,
    authorization_response_iss_parameter_supported: true,
  });
}
