import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after } from 'node:test';

// What the model holds, in tokens, what each answer uses of it, and the price in dollars of a million of them.
export const STUB_LIMIT = { context: 100_000, output: 10_000 };
export const STUB_TOKENS = { input: 900, output: 100 };
const STUB_PRICE = { input: 1000, output: 1000 };

interface ChatRequest {
  messages?: Array<{ role: string; content: string | Array<{ text?: string }> }>;
  tools?: Array<{ function: { name: string } }>;
}

// What the model asks a tool of OpenCode to do, once the text of the user is this one.
export interface ToolCall {
  text: string | RegExp;
  tool: string;
  input: object;
}

// How many times the model refuses to answer when the text of the user is this one, and with which HTTP status.
export interface Refusal {
  text: string;
  status: number;
  count: number;
}

export interface StubModel {
  // The server address for tests that supply their own provider, such as Ollama.
  baseUrl: string;
  // What the config of OpenCode needs to use the model, as `stub/model`.
  config: { model: string; providers: Record<string, unknown> };
  // OpenCode must get these variables too. When it starts slowly, it else picks a free model of its own, online.
  environment: Record<string, string>;
  // The last text of the user in each request, in order.
  userTexts: string[];
  // What came with each of these texts: the instructions, and the names of the tools.
  launches: Array<{ userText: string; instructions: string; tools: string[] }>;
}

// A model on this computer that OpenCode talks to, so that a test sends nothing anywhere. It answers "Done." to each
// message, but for those of toolCalls. waitToAnswer holds its answer to a text of the user, such as while a test looks.
export async function startStubModel({
  toolCalls,
  refusals = [],
  waitToAnswer = async () => {},
}: {
  toolCalls: ToolCall[];
  refusals?: Refusal[];
  waitToAnswer?: (text: string) => Promise<void>;
}): Promise<StubModel> {
  const launches: StubModel['launches'] = [];
  const userTexts: string[] = [];
  const refusalsLeft = refusals.map((refusal) => ({ ...refusal }));
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', async () => {
      const { messages = [], tools = [] } = JSON.parse(body || '{}') as ChatRequest;
      const last = messages.at(-1);
      const text = last?.role === 'user' ? readText(last.content) : null;
      if (text !== null) {
        userTexts.push(text);
        const instructions = messages.filter(({ role }) => role === 'system').map(({ content }) => readText(content));
        launches.push({ userText: text, instructions: instructions.join('\n'), tools: tools.map((tool) => tool.function.name) });
      }
      if (text !== null) await waitToAnswer(text);
      const refusal = refusalsLeft.find((one) => one.text === text && one.count > 0);
      if (refusal) {
        refusal.count -= 1;
        response.writeHead(refusal.status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'Refused.' } }));
        return;
      }
      const call = toolCalls.find((one) => text !== null && (typeof one.text === 'string' ? one.text === text : one.text.test(text)));
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end(
        call
          ? buildAnswer(
              {
                tool_calls: [
                  { index: 0, id: 'call_1', type: 'function', function: { name: call.tool, arguments: JSON.stringify(call.input) } },
                ],
              },
              'tool_calls',
            )
          : buildAnswer({ content: 'Done.' }, 'stop'),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  after(() => {
    server.closeAllConnections();
    server.close();
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const provider = {
    name: 'Stub',
    package: 'aisdk:@ai-sdk/openai-compatible',
    settings: { baseURL: `${baseUrl}/v1`, apiKey: 'none' },
    models: { model: { name: 'Stub model', cost: [STUB_PRICE], limit: STUB_LIMIT }, other: { name: 'Other stub model' } },
  };
  return {
    baseUrl,
    config: { model: 'stub/model', providers: { stub: provider } },
    environment: { OPENCODE_DISABLE_FREE_MODELS: '1' },
    userTexts,
    launches,
  };
}

function readText(content: string | Array<{ text?: string }>): string {
  return typeof content === 'string' ? content : content.map((part) => part.text ?? '').join('');
}

function buildAnswer(delta: object, finishReason: string): string {
  const chunk = (choice: object, more: object = {}) =>
    `data: ${JSON.stringify({ id: 'stub', object: 'chat.completion.chunk', created: 0, model: 'model', choices: [{ index: 0, ...choice }], ...more })}\n\n`;
  const { input, output } = STUB_TOKENS;
  const usage = { prompt_tokens: input, completion_tokens: output, total_tokens: input + output };
  return [
    chunk({ delta: { role: 'assistant', ...delta }, finish_reason: null }),
    chunk({ delta: {}, finish_reason: finishReason }, { usage }),
    'data: [DONE]\n\n',
  ].join('');
}
