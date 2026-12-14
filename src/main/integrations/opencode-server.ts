import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import readline from 'node:readline';

const READY_TIMEOUT_MS = 30_000;
const MODEL_LIST_TIMEOUT_MS = 15_000;
const MODEL_LIST_SETTLE_MS = 1_000;
const MODEL_LIST_POLL_MS = 100;
const REQUEST_TIMEOUT_MS = 10_000;
const STOP_GRACE_MS = 3_000;
const MAX_ERROR_OUTPUT_CHARS = 2_000;

export interface OpencodeServerApi {
  get(apiPath: string): Promise<string>;
  post(apiPath: string, body: unknown): Promise<string>;
}

export async function withOpencodeServer<Result>(
  { binaryPath, cwd, env }: { binaryPath: string; cwd: string; env: Record<string, string> },
  use: (api: OpencodeServerApi) => Promise<Result>,
): Promise<Result> {
  const password = randomBytes(32).toString('base64url');
  const server = spawn(binaryPath, ['serve', '--stdio', '--port', '0'], {
    cwd,
    env: { ...process.env, ...env, OPENCODE_PASSWORD: password },
  });
  server.stdin.on('error', () => {});
  try {
    return await use(buildServerApi(await readServerUrl(server), password));
  } finally {
    stopServer(server);
  }
}

export async function fetchSettledModelList(api: OpencodeServerApi): Promise<string> {
  const deadline = Date.now() + MODEL_LIST_TIMEOUT_MS;
  let settling: { body: string; modelIds: string; since: number } | null = null;
  let lastError: Error | null = null;
  while (Date.now() < deadline) {
    let reading: { body: string; modelIds: string } | null = null;
    try {
      reading = await readModelList(api);
    } catch (error) {
      lastError = error as Error;
    }
    if (reading && settling && reading.modelIds === settling.modelIds) {
      if (Date.now() - settling.since >= MODEL_LIST_SETTLE_MS) return reading.body;
    } else if (reading) {
      settling = { ...reading, since: Date.now() };
    }
    await new Promise((resolve) => setTimeout(resolve, MODEL_LIST_POLL_MS));
  }
  if (settling) return settling.body;
  throw new Error(`OpenCode did not list its models in time.${lastError ? ` Last error: ${lastError.message}` : ''}`);
}

function readServerUrl(server: ChildProcessWithoutNullStreams): Promise<string> {
  let errorOutput = '';
  server.stderr.on('data', (chunk: Buffer) => {
    errorOutput = `${errorOutput}${chunk.toString()}`.slice(-MAX_ERROR_OUTPUT_CHARS);
  });
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`OpenCode did not start its server in time.${errorOutput.trim() ? ` ${errorOutput.trim()}` : ''}`)),
      READY_TIMEOUT_MS,
    );
    const settle = (settleWith: () => void) => {
      clearTimeout(timeout);
      settleWith();
    };
    readline.createInterface({ input: server.stdout }).once('line', (line) =>
      settle(() => {
        try {
          resolve((JSON.parse(line) as { url: string }).url);
        } catch {
          reject(new Error(`OpenCode started its server with an unexpected line: ${line}`));
        }
      }),
    );
    server.on('error', (error) => settle(() => reject(error)));
    server.once('exit', (exitCode) =>
      settle(() => reject(new Error(errorOutput.trim() || `OpenCode stopped its server with the exit code ${exitCode}.`))),
    );
  });
}

function buildServerApi(url: string, password: string): OpencodeServerApi {
  const request = async (apiPath: string, init: RequestInit = {}) => {
    try {
      const response = await fetch(new URL(apiPath, url), {
        ...init,
        headers: { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const body = await response.text();
      if (!response.ok) throw new Error(`OpenCode answered ${response.status} for ${apiPath}: ${body}`);
      return body;
    } catch (error) {
      if ((error as Error).name !== 'TimeoutError') throw error;
      throw new Error(`OpenCode did not answer ${apiPath} within ${REQUEST_TIMEOUT_MS / 1000} seconds.`);
    }
  };
  return {
    get: (apiPath) => request(apiPath),
    post: (apiPath, body) => request(apiPath, { method: 'POST', body: JSON.stringify(body) }),
  };
}

async function readModelList(api: OpencodeServerApi): Promise<{ body: string; modelIds: string } | null> {
  const { data: plugins } = JSON.parse(await api.get('/api/plugin')) as { data: unknown[] };
  if (plugins.length === 0) return null;
  const body = await api.get('/api/model');
  const { data: models } = JSON.parse(body) as { data: Array<{ providerID: string; id: string }> };
  return {
    body,
    modelIds: models
      .map((model) => `${model.providerID}/${model.id}`)
      .sort()
      .join('\n'),
  };
}

function stopServer(server: ChildProcessWithoutNullStreams): void {
  server.stdin.end();
  setTimeout(() => {
    if (server.exitCode === null && server.signalCode === null) server.kill('SIGTERM');
  }, STOP_GRACE_MS).unref();
}
