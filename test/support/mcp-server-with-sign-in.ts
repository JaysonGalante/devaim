import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after } from 'node:test';

type Json = Record<string, unknown>;

// A remote MCP server that asks for a sign-in in the browser (OAuth), and accepts every one at once. Gives its address.
export async function startMcpServerWithSignIn(): Promise<string> {
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      const origin = `http://${request.headers.host}`;
      const url = new URL(request.url ?? '/', origin);
      const answer = (status: number, json: Json, headers: http.OutgoingHttpHeaders = {}) =>
        response.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(json));

      if (url.pathname === '/authorize') response.writeHead(302, { location: buildCallbackUrl(url, origin) }).end();
      else if (url.pathname.startsWith('/.well-known/oauth-protected-resource'))
        answer(200, { resource: `${origin}/mcp`, authorization_servers: [origin] });
      else if (url.pathname.startsWith('/.well-known/oauth-authorization-server')) answer(200, describeAuthorizationServer(origin));
      else if (url.pathname === '/register') answer(201, { ...(JSON.parse(body) as Json), client_id: 'client-1' });
      else if (url.pathname === '/token') answer(200, { access_token: 'token-1', token_type: 'Bearer', expires_in: 3600 });
      else if (url.pathname !== '/mcp') answer(404, {});
      else if (!request.headers.authorization)
        answer(401, {}, { 'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"` });
      else answerMcpMessage(answer, JSON.parse(body || '{}') as Json);
    });
  });
  after(() => server.close());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
}

function buildCallbackUrl(authorizeUrl: URL, issuer: string): string {
  const callbackUrl = new URL(authorizeUrl.searchParams.get('redirect_uri') ?? '');
  callbackUrl.searchParams.set('code', 'code-1');
  callbackUrl.searchParams.set('state', authorizeUrl.searchParams.get('state') ?? '');
  callbackUrl.searchParams.set('iss', issuer);
  return callbackUrl.href;
}

function describeAuthorizationServer(origin: string): Json {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/token`,
    registration_endpoint: `${origin}/register`,
    response_types_supported: ['code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
  };
}

function answerMcpMessage(answer: (status: number, json: Json) => void, { id, method }: Json): void {
  if (method === 'initialize')
    answer(200, {
      jsonrpc: '2.0',
      id,
      result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'acme', version: '1' } },
    });
  else if (id === undefined) answer(202, {});
  else answer(200, { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
}
