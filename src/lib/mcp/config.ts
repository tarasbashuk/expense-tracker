export const scope = 'profile';

export function getMcpConfig() {
  const app = process.env.NEXT_PUBLIC_APP_URL;
  const issuer = process.env.MCP_CLERK_ISSUER;
  const owner = process.env.MCP_CLERK_USER_ID;
  const clientId = process.env.MCP_OAUTH_CLIENT_ID;

  if (!app || !issuer || !owner || !clientId) return null;

  const origin = new URL(app).origin;

  if (!origin.startsWith('https://') || !issuer.startsWith('https://')) {
    return null;
  }

  return {
    owner,
    clientId,
    metadata: origin + '/.well-known/oauth-protected-resource/api/mcp',
    resource: {
      resource: origin + '/api/mcp',
      authorization_servers: [issuer],
      scopes_supported: [scope],
      bearer_methods_supported: ['header'],
    },
  };
}
