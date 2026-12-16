import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import readline from 'node:readline';
import type { ExternalLoginResult } from '#main/agents/application/ports.ts';
import type { OpencodeDatabaseGate } from './opencode-database-gate.ts';

export const READY_TIMEOUT_MS = 30_000;
const MODEL_LIST_TIMEOUT_MS = 15_000;
const MODEL_LIST_SETTLE_MS = 1_000;
const MODEL_LIST_POLL_MS = 100;
export const REQUEST_TIMEOUT_MS = 10_000;
const PLUGINS_TIMEOUT_MS = 30_000;
const PLUGINS_POLL_MS = 100;
const PROVIDER_MODELS_TIMEOUT_MS = 120_000;
const PROVIDER_MODELS_POLL_MS = 500;
const STOP_GRACE_MS = 3_000;
const MAX_ERROR_OUTPUT_CHARS = 2_000;

export interface OpencodeServerApi {
  get(apiPath: string): Promise<string>;
  post(apiPath: string, body: unknown): Promise<string>;
  delete(apiPath: string): Promise<string>;
}

export interface OpencodeServerSession {
  api: OpencodeServerApi;
  close(): void;
}

interface ServerOptions {
  binaryPath: string;
  cwd: string;
  env: Record<string, string>;
  databaseGate: OpencodeDatabaseGate;
}

export async function startOpencodeServerSession(options: ServerOptions): Promise<OpencodeServerSession> {
  const password = randomBytes(32).toString('base64url');
  const { server, url } = await options.databaseGate.startServer(() => spawnServer(options, password));
  let isClosed = false;
  return {
    api: buildServerApi(url, password),
    close() {
      if (isClosed) return;
      isClosed = true;
      stopServer(server);
    },
  };
}

export async function withOpencodeServer<Result>(
  options: ServerOptions,
  use: (api: OpencodeServerApi) => Promise<Result>,
): Promise<Result> {
  const session = await startOpencodeServerSession(options);
  try {
    return await use(session.api);
  } finally {
    session.close();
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
    await wait(MODEL_LIST_POLL_MS);
  }
  if (settling) return settling.body;
  throw new Error(`OpenCode did not list its models in time.${lastError ? ` Last error: ${lastError.message}` : ''}`);
}

export async function connectExternalLogin(
  api: OpencodeServerApi,
  { providerId, methodId }: { providerId: string; methodId: string },
): Promise<ExternalLoginResult> {
  await waitForPlugins(api);
  await api.post(`/api/integration/${encodeURIComponent(providerId)}/connect/external`, { methodID: methodId });
  return waitForProviderModels(api, providerId);
}

async function spawnServer({ binaryPath, cwd, env }: ServerOptions, password: string) {
  const server = spawn(binaryPath, ['serve', '--stdio', '--port', '0'], {
    cwd,
    env: { ...process.env, ...env, OPENCODE_PASSWORD: password },
  });
  server.stdin.on('error', () => {});
  try {
    return { server, url: await readServerUrl(server) };
  } catch (error) {
    stopServer(server);
    throw error;
  }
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
    delete: (apiPath) => request(apiPath, { method: 'DELETE' }),
  };
}

export async function waitForPlugins(api: OpencodeServerApi): Promise<void> {
  const deadline = Date.now() + PLUGINS_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const { data: plugins } = JSON.parse(await api.get('/api/plugin')) as { data: unknown[] };
    if (plugins.length > 0) return;
    await wait(PLUGINS_POLL_MS);
  }
  throw new Error('OpenCode did not load its plugins in time.');
}

async function waitForProviderModels(api: OpencodeServerApi, providerId: string): Promise<ExternalLoginResult> {
  const deadline = Date.now() + PROVIDER_MODELS_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await hasProviderModels(api, providerId)) return { isConnected: true };
    const problem = await readConnectionProblem(api, providerId);
    if (problem) return { isConnected: false, problem };
    await wait(PROVIDER_MODELS_POLL_MS);
  }
  return { isConnected: false, problem: null };
}

async function hasProviderModels(api: OpencodeServerApi, providerId: string): Promise<boolean> {
  const { data: models } = JSON.parse(await api.get('/api/model')) as { data: Array<{ providerID: string; enabled?: boolean }> };
  return models.some((model) => model.providerID === providerId && model.enabled !== false);
}

async function readConnectionProblem(api: OpencodeServerApi, providerId: string): Promise<string | null> {
  const { data } = JSON.parse(await api.get(`/api/integration/${encodeURIComponent(providerId)}`)) as {
    data: { connections: Array<{ status?: { message: string } }> };
  };
  return data.connections.find((connection) => connection.status)?.status?.message ?? null;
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

function wait(durationMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}
