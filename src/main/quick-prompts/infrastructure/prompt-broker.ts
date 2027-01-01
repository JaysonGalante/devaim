import { randomBytes } from 'node:crypto';
import http, { type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type PromptToolCall, readPromptToolCall } from '../domain/prompt-tools.ts';

const MAX_BODY_BYTES = 8192;

export async function servePromptTools(run: (call: PromptToolCall) => Promise<string>) {
  const token = randomBytes(32).toString('base64url');
  const server = http.createServer({ requestTimeout: 10_000 }, async (request, response) => {
    if (request.method !== 'POST' || request.url !== '/' || request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(403).end();
      return;
    }
    try {
      const call = readPromptToolCall(await readBody(request));
      if (!call) {
        response.writeHead(400).end();
        return;
      }
      const content = await run(call);
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(content);
    } catch {
      if (!response.headersSent) response.writeHead(400);
      response.end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return {
    environment: { DEVAIM_PROMPT_ENDPOINT: `http://127.0.0.1:${port}/`, DEVAIM_PROMPT_TOKEN: token },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  let body = '';
  request.setEncoding('utf8');
  for await (const chunk of request) {
    body += chunk as string;
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) throw new Error('The prompt tool input is too large.');
  }
  return JSON.parse(body);
}
