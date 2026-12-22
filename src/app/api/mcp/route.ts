import { clerkClient } from '@clerk/nextjs/server';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { getMcpConfig, scope } from '@/lib/mcp/config';
import { createExpenseServer } from '@/lib/mcp/server';

export async function POST(request: Request) {
  const config = getMcpConfig();

  if (!config) return new Response(null, { status: 404 });

  const challenge = new Response(null, {
    status: 401,
    headers: {
      'WWW-Authenticate': `Bearer resource_metadata="${config.metadata}", scope="${scope}"`,
      'Cache-Control': 'no-store',
    },
  });
  const bearer = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i);

  if (!bearer) return challenge;

  const clerk = await clerkClient();
  const token = await clerk.idPOAuthAccessToken
    .verify(bearer[1])
    .catch(() => null);

  if (!token || token.revoked || token.expired) return challenge;

  if (
    token.subject !== config.owner ||
    token.clientId !== config.clientId ||
    !token.scopes.includes(scope)
  ) {
    return new Response(null, { status: 403 });
  }

  const server = createExpenseServer(config.owner);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);

  try {
    const response = await transport.handleRequest(request);

    response.headers.set('Cache-Control', 'no-store');

    return response;
  } finally {
    await server.close();
  }
}
