import { getMcpConfig } from '@/lib/mcp/config';

export function GET() {
  const config = getMcpConfig();

  if (!config) return new Response(null, { status: 404 });

  return Response.json(config.resource);
}
