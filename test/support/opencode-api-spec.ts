import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import { buildOpencodeBinaryPath } from '#main/shared/infrastructure/opencode-binary-path.ts';
import { createTemporaryDirectory } from './temporary.ts';

const APP_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BUNDLED_OPENCODE = buildOpencodeBinaryPath({ appDirectory: APP_DIRECTORY, platform: process.platform, arch: process.arch });

const START_TIMEOUT_MS = 30_000;
const SPEC_TIMEOUT_MS = 10_000;
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
const SPEC_ID = 'opencode';
const EVENT_STREAM = 'text/event-stream';
const EVENT_LINE = /^data: (.*)$/gm;

export interface OpencodeExchange {
  method: string;
  url: string;
  requestBody: string;
  status: number;
  contentType: string | null;
  responseBody: string;
}

export interface RunningOpencodeServer {
  url: string;
  authorization: string;
  stop(): void;
}

interface OpenApiSpec {
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, object> };
}

interface Operation {
  parameters?: Array<{ in: string; name: string; schema: object }>;
  requestBody?: { required?: boolean; content: Record<string, { schema: object }> };
  responses: Record<string, { content?: Record<string, { schema: object }> }>;
}

interface SpecOperation {
  method: string;
  template: string;
  pattern: RegExp;
  operation: Operation;
}

// The variables that keep the config, the sessions and the cache of OpenCode in a home of its own.
export function buildHomeVariables(home: string): Record<string, string> {
  return {
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, '.config'),
    XDG_DATA_HOME: path.join(home, '.local', 'share'),
    XDG_CACHE_HOME: path.join(home, '.cache'),
    XDG_STATE_HOME: path.join(home, '.local', 'state'),
  };
}

// Starts `opencode serve` as devaim does, in a home of its own, and gives its address once it answers.
export async function startOpencodeServer(
  binaryPath: string,
  { cwd = createTemporaryDirectory(), env = {} }: { cwd?: string; env?: Record<string, string> } = {},
): Promise<RunningOpencodeServer> {
  const password = randomBytes(24).toString('base64url');
  const child = spawn(binaryPath, ['serve', '--stdio', '--port', '0'], {
    cwd,
    env: {
      ...withoutOpencodeVariables(process.env),
      ...buildHomeVariables(createTemporaryDirectory()),
      ...env,
      OPENCODE_PASSWORD: password,
    },
  });
  const stop = () => {
    child.stdin.end();
    child.kill();
  };
  let errors = '';
  child.stderr.on('data', (chunk: Buffer) => (errors = `${errors}${String(chunk)}`.slice(-2000)));
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`OpenCode gave no address within ${START_TIMEOUT_MS} ms: ${errors}`)),
      START_TIMEOUT_MS,
    );
    readline.createInterface({ input: child.stdout }).once('line', (line) => {
      clearTimeout(timer);
      resolve((JSON.parse(line) as { url: string }).url);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`OpenCode stopped with code ${code}: ${errors}`));
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(new Error(`OpenCode did not start from ${binaryPath}: ${error.message}`));
    });
  }).catch((error: unknown) => {
    stop();
    throw error;
  });
  return { url, authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`, stop };
}

// The API spec that the bundled OpenCode serves at /openapi.json.
export async function readOpencodeApiSpec(binaryPath: string): Promise<OpenApiSpec> {
  const server = await startOpencodeServer(binaryPath);
  try {
    const response = await fetch(`${server.url}/openapi.json`, {
      headers: { authorization: server.authorization },
      signal: AbortSignal.timeout(SPEC_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`OpenCode answered ${response.status} for /openapi.json`);
    return (await response.json()) as OpenApiSpec;
  } finally {
    server.stop();
  }
}

// A fetch for the client that keeps each request with its answer. settle() waits for the calls still in flight, so a
// call that nobody awaited is recorded too. The events are recorded as they come, and nothing waits for their end.
export function recordOpencodeExchanges(): { fetch: typeof fetch; exchanges: OpencodeExchange[]; settle(): Promise<void> } {
  const exchanges: OpencodeExchange[] = [];
  const inFlight = new Set<Promise<unknown>>();
  const exchange: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const requestBody = request.body ? await request.clone().text() : '';
    const { method, url } = request;
    const response = await fetch(request).catch((error: unknown) => {
      // A call that gets no answer, such as from a fake that crashed, is kept as a status 0 with its error
      exchanges.push({ method, url, requestBody, status: 0, contentType: null, responseBody: String(error) });
      throw error;
    });
    const { status, headers } = response;
    const recorded = { method, url, requestBody, status, contentType: headers.get('content-type'), responseBody: '' };
    if (recorded.contentType === EVENT_STREAM) void recordEvents(response.clone(), recorded);
    else recorded.responseBody = await response.clone().text();
    exchanges.push(recorded);
    return response;
  };
  const recordingFetch: typeof fetch = (input, init) => {
    const answer = exchange(input, init);
    inFlight.add(answer.catch(() => undefined));
    return answer;
  };
  return { fetch: recordingFetch, exchanges, settle: async () => void (await Promise.all(inFlight)) };
}

async function recordEvents(response: Response, recorded: OpencodeExchange): Promise<void> {
  try {
    for await (const chunk of response.body?.pipeThrough(new TextDecoderStream()) ?? []) recorded.responseBody += chunk;
  } catch {
    // The test ended the stream, or its server.
  }
}

// Lists what breaks the spec in an exchange: its route, path parameters, query names, request body, status and answer.
export function createOpencodeSpecChecker(spec: OpenApiSpec): (exchange: OpencodeExchange) => string[] {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  ajv.addSchema({ $id: SPEC_ID, components: spec.components });
  const validators = new Map<object, ValidateFunction>();
  const validate = (label: string, schema: object, value: unknown): string[] => {
    const validator = validators.get(schema) ?? ajv.compile(pointAtSpec(schema));
    validators.set(schema, validator);
    return validator(value) ? [] : (validator.errors ?? []).map((error) => describeError(label, error));
  };
  const operations = listOperations(spec);
  // The spec describes each event under its type, but for the first one of a stream.
  const validateEvent = (data: string): string[] => {
    const event = JSON.parse(data) as { type: string };
    const schema = spec.components.schemas[event.type] ?? spec.components.schemas[`V2Event.${event.type}`];
    return schema ? validate(`event ${event.type}`, schema, event) : [`event ${event.type} is not in the spec`];
  };

  return ({ method, url, requestBody, status, contentType, responseBody }) => {
    const { pathname, searchParams } = new URL(url);
    const found = findOperation(operations, method, pathname);
    if (!found) return [`${method} ${pathname} is not in the spec`];
    const { operation, template, pattern } = found;
    const parameters = operation.parameters ?? [];
    const names = [...template.matchAll(/\{([^}]+)\}/g)].map(([, name]) => name);
    const values = (pathname.match(pattern) ?? []).slice(1).map(decodeURIComponent);
    const problems = names.flatMap((name, index) => {
      const parameter = parameters.find((candidate) => candidate.in === 'path' && candidate.name === name);
      return parameter ? validate(`path ${name}`, parameter.schema, values[index]) : [`path ${name} is not in the spec`];
    });
    for (const name of new Set(searchParams.keys())) {
      const base = name.replace(/\[.*$/, '');
      if (!parameters.some((parameter) => parameter.in === 'query' && parameter.name === base))
        problems.push(`query ${name} is not in the spec`);
    }
    const bodySchema = operation.requestBody?.content['application/json']?.schema;
    if (requestBody && !bodySchema) problems.push('request body is not in the spec');
    else if (requestBody && bodySchema) problems.push(...validate('request body', bodySchema, JSON.parse(requestBody)));
    else if (operation.requestBody?.required) problems.push('request body is missing');
    if (status === 0) return [...problems, `no answer: ${responseBody}`];
    const answer = operation.responses[String(status)];
    if (!answer) return [...problems, `status ${status} is not in the spec, which has ${Object.keys(operation.responses).join(', ')}`];
    if (answer.content?.[EVENT_STREAM]) {
      return [...problems, ...[...responseBody.matchAll(EVENT_LINE)].flatMap(([, data]) => validateEvent(data ?? ''))];
    }
    const answerSchema = answer.content?.['application/json']?.schema;
    if (!answerSchema) return responseBody ? [...problems, `answer ${status} has a body, the spec has none`] : problems;
    if (!contentType?.startsWith('application/json'))
      return [...problems, `answer ${status} is ${contentType ?? 'without a content type'}, not JSON`];
    return [...problems, ...validate(`answer ${status}`, answerSchema, JSON.parse(responseBody))];
  };
}

function withoutOpencodeVariables(environment: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(environment).filter((entry): entry is [string, string] => !entry[0].startsWith('OPENCODE') && entry[1] !== undefined),
  );
}

function listOperations(spec: OpenApiSpec): SpecOperation[] {
  return Object.entries(spec.paths).flatMap(([template, pathItem]) =>
    Object.entries(pathItem)
      .filter(([method]) => HTTP_METHODS.has(method))
      .map(([method, operation]) => ({
        method: method.toUpperCase(),
        template,
        pattern: new RegExp(`^${template.replace(/\{[^}]+\}/g, '([^/]+)')}$`),
        operation: operation as Operation,
      })),
  );
}

// A literal segment wins over a parameter, as /api/session/active does over /api/session/{sessionID}.
function findOperation(operations: SpecOperation[], method: string, pathname: string): SpecOperation | undefined {
  const countParameters = ({ template }: SpecOperation) => template.split('{').length;
  return operations
    .filter((candidate) => candidate.method === method && candidate.pattern.test(pathname))
    .sort((first, second) => countParameters(first) - countParameters(second))[0];
}

function pointAtSpec(schema: object): object {
  return JSON.parse(JSON.stringify(schema).replaceAll('"#/components/', `"${SPEC_ID}#/components/`)) as object;
}

function describeError(label: string, { instancePath, message, params }: ErrorObject): string {
  const detail = (params as { additionalProperty?: string; allowedValues?: unknown[] }) ?? {};
  const extra = detail.additionalProperty ?? (detail.allowedValues ? JSON.stringify(detail.allowedValues) : undefined);
  return `${label}${instancePath} ${message ?? 'is wrong'}${extra === undefined ? '' : ` (${extra})`}`;
}
