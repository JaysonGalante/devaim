import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import readline from 'node:readline';
import {
  ClientError,
  type AgentApi,
  type CommandApi,
  type ConfigApi,
  type EventApi,
  type IntegrationApi,
  type ModelApi,
  type ModelInfo as OpencodeModelInfo,
  OpenCode,
  type PluginApi,
  type SessionApi,
  type SkillApi,
} from '@opencode/client';
import type { ExternalLoginResult } from '#main/agents/application/ports.ts';
import { waitAtMost } from '#main/shared/infrastructure/wait-at-most.ts';
import { UserFacingError } from '#shared/errors.ts';
import type { OpencodeDatabaseGate } from './opencode-database-gate.ts';
import { dropFileContents } from './opencode-event-stream.ts';

export const READY_TIMEOUT_MS = 30_000;
const MODEL_LIST_TIMEOUT_MS = 15_000;
const MODEL_LIST_SETTLE_MS = 1_000;
const MODEL_LIST_POLL_MS = 100;
export const REQUEST_TIMEOUT_MS = 10_000;
// A command can run a program before it answers, such as the tests of the repository.
const COMMAND_TIMEOUT_MS = 300_000;
const COMMAND_PATH = /^\/api\/session\/[^/]+\/command$/;
const PLUGINS_TIMEOUT_MS = 30_000;
const PLUGINS_POLL_MS = 100;
const PROVIDER_MODELS_TIMEOUT_MS = 120_000;
const PROVIDER_MODELS_POLL_MS = 500;
const STOP_GRACE_MS = 3_000;
const ERROR_OUTPUT_TIMEOUT_MS = 1_000;
const MAX_ERROR_OUTPUT_CHARS = 2_000;
const EVENTS_PATH = '/api/event';
const NULL_BODY_STATUSES = new Set([204, 205]);
// What OpenCode says of a file of a message that it cannot read, with the address of the file, which ends with its name.
const BROKEN_IMAGE = /^Image could not be decoded: (.+)$/;
const UNREADABLE_FILE = /^Unable to read attachment: .*\/([^/]+)\/?$/;

type OpencodeClient = ReturnType<typeof OpenCode.make>;

interface ErrorBody {
  tag: unknown;
  message: string;
}

// What the model list needs of the API: the plugins, which load the models, then the models.
export interface ModelListApi {
  plugin: Pick<PluginApi, 'list'>;
  model: Pick<ModelApi, 'list'>;
}

// The calls of the client that devaim makes. Each answers JSON at once, as fetchWithinTime expects, but for the events: they
// come for as long as the server runs.
export interface OpencodeServerApi extends ModelListApi {
  model: ModelListApi['model'] & Pick<ModelApi, 'default'>;
  config: Pick<ConfigApi, 'get'>;
  agent: Pick<AgentApi, 'list'>;
  command: Pick<CommandApi, 'list'>;
  skill: Pick<SkillApi, 'list'>;
  file: Pick<OpencodeClient['file'], 'find'>;
  location: Pick<OpencodeClient['location'], 'get'>;
  debug: { location: Pick<OpencodeClient['debug']['location'], 'evict'> };
  session: Pick<
    SessionApi,
    'list' | 'create' | 'get' | 'switchModel' | 'switchAgent' | 'move' | 'remove' | 'prompt' | 'command' | 'interrupt'
  > & {
    inbox: Pick<SessionApi['inbox'], 'list' | 'cancel'>;
    message: Pick<SessionApi['message'], 'get'>;
    form: Pick<SessionApi['form'], 'reply' | 'cancel'>;
  };
  permission: Pick<OpencodeClient['permission'], 'reply'>;
  message: Pick<OpencodeClient['message'], 'list'>;
  event: Pick<EventApi, 'subscribe'>;
  credential: Pick<OpencodeClient['credential'], 'remove'>;
  integration: Pick<IntegrationApi, 'list' | 'get'> & {
    connect: Pick<IntegrationApi['connect'], 'key' | 'external'>;
    oauth: Pick<IntegrationApi['oauth'], 'connect' | 'status' | 'complete' | 'cancel'>;
  };
}

export interface OpencodeServerSession {
  api: OpencodeServerApi;
  // Settles once the process of the server has ended, on its own or after close().
  exited: Promise<void>;
  close(): Promise<void>;
}

// OpenCode gave no answer, or did not load, within the time that devaim waits. A new server may do better.
export class OpencodeTimeoutError extends Error {
  override readonly name = 'OpencodeTimeoutError';
}

// The session does not hold the message, such as one that the user took back.
export class OpencodeMessageGoneError extends Error {
  override readonly name = 'OpencodeMessageGoneError';
}

interface ServerOptions {
  binaryPath: string;
  cwd: string;
  env: Record<string, string>;
  inheritedEnvironment?: NodeJS.ProcessEnv;
  databaseGate: OpencodeDatabaseGate;
}

export async function startOpencodeServerSession(options: ServerOptions): Promise<OpencodeServerSession> {
  const password = randomBytes(32).toString('base64url');
  const { server, url, exited } = await options.databaseGate.startServer(() => spawnServer(options, password));
  let isClosed = false;
  return {
    api: buildServerApi(url, password),
    exited,
    close() {
      if (!isClosed) stopServer(server);
      isClosed = true;
      return exited;
    },
  };
}

export async function fetchSettledModelList(api: ModelListApi): Promise<OpencodeModelInfo[]> {
  const deadline = Date.now() + MODEL_LIST_TIMEOUT_MS;
  let settling: { models: OpencodeModelInfo[]; modelIds: string; since: number } | null = null;
  let lastError: Error | null = null;
  while (Date.now() < deadline) {
    let reading: { models: OpencodeModelInfo[]; modelIds: string } | null = null;
    try {
      reading = await readModelList(api);
    } catch (error) {
      lastError = error as Error;
    }
    if (reading && settling && reading.modelIds === settling.modelIds) {
      if (Date.now() - settling.since >= MODEL_LIST_SETTLE_MS) return reading.models;
    } else if (reading) {
      settling = { ...reading, since: Date.now() };
    }
    await wait(MODEL_LIST_POLL_MS);
  }
  if (settling) return settling.models;
  throw new OpencodeTimeoutError(`OpenCode did not list its models in time.${lastError ? ` Last error: ${lastError.message}` : ''}`);
}

export async function connectExternalLogin(
  api: OpencodeServerApi,
  { providerId, methodId }: { providerId: string; methodId: string },
): Promise<ExternalLoginResult> {
  await waitForPlugins(api);
  await api.integration.connect.external({ integrationID: providerId, methodID: methodId });
  return waitForProviderModels(api, providerId);
}

async function spawnServer({ binaryPath, cwd, env, inheritedEnvironment = process.env }: ServerOptions, password: string) {
  const server = spawn(binaryPath, ['serve', '--stdio', '--port', '0'], {
    cwd,
    env: { ...inheritedEnvironment, ...env, OPENCODE_PASSWORD: password },
  });
  server.stdin.on('error', () => {});
  const exited = new Promise<void>((resolve) => server.once('exit', () => resolve()));
  try {
    return { server, url: await readServerUrl(server), exited };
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
    // The rest of the error output can come after the end of the server. A process that the server started and left behind
    // can keep it open, so devaim does not wait for ever.
    server.once('exit', async (exitCode) => {
      await waitAtMost(new Promise((resolve) => server.once('close', resolve)), ERROR_OUTPUT_TIMEOUT_MS);
      settle(() => reject(new Error(errorOutput.trim() || `OpenCode stopped its server with the exit code ${exitCode}.`)));
    });
  });
}

function buildServerApi(url: string, password: string): OpencodeServerApi {
  const client = OpenCode.make({
    baseUrl: url,
    headers: { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` },
    fetch: (input, init) => (readUrl(input).pathname === EVENTS_PATH ? fetchEvents(input, init) : fetchWithinTime(input, init)),
  });
  return rejectWithOwnErrors(client);
}

async function fetchEvents(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  return response.body ? new Response(dropFileContents(response.body), response) : response;
}

function readUrl(input: RequestInfo | URL): URL {
  return new URL(input instanceof Request ? input.url : input);
}

// How long devaim waits for the answer to a call, in milliseconds.
export function findTimeLimit(apiPath: string): number {
  return COMMAND_PATH.test(apiPath) ? COMMAND_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
}

// Every other call devaim makes answers JSON at once, so the time limit covers the whole answer, read here. An answer other
// than a success fails with its status and what OpenCode says of it.
async function fetchWithinTime(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = readUrl(input);
  const apiPath = `${url.pathname}${url.search}`;
  const timeoutMs = findTimeLimit(url.pathname);
  try {
    const timeLimit = AbortSignal.timeout(timeoutMs);
    const response = await fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeLimit]) : timeLimit });
    const body = await response.text();
    if (!response.ok) throw describeFailure(response.status, apiPath, readErrorBody(body));
    return new Response(NULL_BODY_STATUSES.has(response.status) ? null : body, response);
  } catch (error) {
    if ((error as Error).name !== 'TimeoutError') throw error;
    throw new OpencodeTimeoutError(`OpenCode did not answer ${apiPath} within ${timeoutMs / 1000} seconds.`);
  }
}

// The user can delete a session outside devaim, such as in OpenCode.
function describeFailure(status: number, apiPath: string, { tag, message }: ErrorBody): Error {
  if (tag === 'SessionNotFoundError') return new UserFacingError('errors.agents.conversationGone');
  if (tag === 'CommandNotFoundError') return new UserFacingError('errors.agents.commandGone', { command: message.replace(/^.*: /, '') });
  if (tag === 'MessageNotFoundError') return new OpencodeMessageGoneError(message);
  const address = message.match(UNREADABLE_FILE)?.[1];
  const file = address === undefined ? message.match(BROKEN_IMAGE)?.[1] : decodeURIComponent(address);
  if (file !== undefined) return new UserFacingError('errors.agents.fileUnreadable', { file });
  return new Error(`OpenCode answered ${status} for ${apiPath}: ${message}`);
}

// OpenCode answers an error as JSON, with its kind and a sentence that says what went wrong. Any other answer stays as it is.
function readErrorBody(body: string): ErrorBody {
  try {
    const { _tag: tag, message } = JSON.parse(body) as { _tag?: unknown; message?: unknown };
    return { tag, message: typeof message === 'string' ? message : body };
  } catch {
    return { tag: null, message: body };
  }
}

// The client wraps what fetchWithinTime throws in a transport error: each call fails with it as fetchWithinTime threw it.
function rejectWithOwnErrors<Api extends object>(api: Api): Api {
  return new Proxy(api, {
    get(target, key) {
      const member: unknown = Reflect.get(target, key);
      if (typeof member === 'function') {
        return (...args: unknown[]) => {
          const result: unknown = Reflect.apply(member, target, args);
          return result instanceof Promise ? result.catch((error: unknown) => Promise.reject(unwrapTransportError(error))) : result;
        };
      }
      return typeof member === 'object' && member !== null ? rejectWithOwnErrors(member) : member;
    },
  });
}

function unwrapTransportError(error: unknown): unknown {
  return error instanceof ClientError && error.reason === 'Transport' && error.cause instanceof Error ? error.cause : error;
}

export async function waitForPlugins(api: Pick<ModelListApi, 'plugin'>): Promise<void> {
  const deadline = Date.now() + PLUGINS_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const { data: plugins } = await api.plugin.list();
    if (plugins.length > 0) return;
    await wait(PLUGINS_POLL_MS);
  }
  throw new OpencodeTimeoutError('OpenCode did not load its plugins in time.');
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
  const { data: models } = await api.model.list();
  return models.some((model) => model.providerID === providerId && model.enabled !== false);
}

async function readConnectionProblem(api: OpencodeServerApi, providerId: string): Promise<string | null> {
  const { data } = await api.integration.get({ integrationID: providerId });
  return data.connections.find((connection) => connection.status)?.status?.message ?? null;
}

async function readModelList(api: ModelListApi): Promise<{ models: OpencodeModelInfo[]; modelIds: string } | null> {
  const { data: plugins } = await api.plugin.list();
  if (plugins.length === 0) return null;
  const { data: models } = await api.model.list();
  return {
    models,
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
