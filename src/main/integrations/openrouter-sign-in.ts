import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { UserFacingError } from '../../shared/errors.ts';
import type { OpenRouterSignIn } from '../agents/application/ports.ts';

export const OPENROUTER_URL = 'https://openrouter.ai';
const CALLBACK_PATH = '/callback';
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
const SIGNED_IN_PAGE =
  '<!doctype html><meta charset="utf-8"><title>devaim</title><p style="font: 16px system-ui; margin: 48px">devaim is connected to OpenRouter. You can close this tab.</p>';

export function createOpenRouterSignIn({
  baseUrl = OPENROUTER_URL,
  openBrowser,
}: {
  baseUrl?: string;
  openBrowser(url: string): Promise<void>;
}): OpenRouterSignIn {
  return {
    async signIn() {
      const codeVerifier = crypto.randomBytes(32).toString('base64url');
      const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
      const code = await receiveAuthorizationCode((callbackUrl) =>
        openBrowser(
          `${baseUrl}/auth?${new URLSearchParams({ callback_url: callbackUrl, code_challenge: codeChallenge, code_challenge_method: 'S256' })}`,
        ),
      );
      const response = await fetch(`${baseUrl}/api/v1/auth/keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, code_verifier: codeVerifier, code_challenge_method: 'S256' }),
      });
      if (!response.ok)
        throw new UserFacingError('OpenRouter answered {status}: {message}', {
          status: response.status,
          message: (await response.text()).slice(0, 200),
        });
      return ((await response.json()) as { key: string }).key;
    },
  };
}

function receiveAuthorizationCode(openSignInPage: (callbackUrl: string) => Promise<void>): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const code = url.searchParams.get('code');
      if (url.pathname !== CALLBACK_PATH || !code) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(SIGNED_IN_PAGE);
      finish(() => resolve(code));
    });
    const timeout = setTimeout(
      () => finish(() => reject(new UserFacingError('The OpenRouter sign-in took too long. Try again.'))),
      SIGN_IN_TIMEOUT_MS,
    );
    server.listen(0, 'localhost', () => {
      const { port } = server.address() as AddressInfo;
      openSignInPage(`http://localhost:${port}${CALLBACK_PATH}`).catch((error: unknown) => finish(() => reject(error)));
    });

    function finish(settle: () => void): void {
      clearTimeout(timeout);
      server.closeAllConnections();
      server.close();
      settle();
    }
  });
}
