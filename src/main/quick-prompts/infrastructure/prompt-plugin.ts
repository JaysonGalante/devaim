import type { PROMPT_OFFER_TOOL, PROMPT_OPERATIONS, PROMPT_READ_TOOL, PromptToolCall } from '../domain/prompt-tools.ts';

const READ: typeof PROMPT_READ_TOOL = 'quick_prompt_read';
const OFFER: typeof PROMPT_OFFER_TOOL = 'quick_prompt_offer';
const OPERATIONS: typeof PROMPT_OPERATIONS = ['list', 'search', 'file', 'continue', 'history', 'ticket', 'confluence'];
const ALLOWED_TOOLS: ReadonlySet<string> = new Set([READ, OFFER]);

interface ToolContext {
  sessionID: string;
  messageID: string;
  id: string;
  agent: string;
  signal: AbortSignal;
}

interface Tool {
  name: string;
  description: string;
  input: object;
  options: { codemode: false };
  execute(input: Record<string, string>, context: ToolContext): Promise<{ content: string }>;
}

interface PluginContext {
  tool: {
    transform(
      change: (editor: { list(): readonly { id: string }[]; remove(id: string): void; add(tool: Tool): void }) => void,
    ): Promise<unknown>;
  };
  session: { hook(name: 'context', change: (request: { tools: Record<string, unknown> }) => void): Promise<unknown> };
  permission: {
    assert(input: {
      sessionID: string;
      agent: string;
      source: { type: 'tool'; messageID: string; id: string };
      action: string;
      resources: string[];
      save: string[];
    }): Promise<void>;
  };
}

export default {
  id: 'devaim.quick-prompt',
  async setup({ tool, session, permission }: PluginContext): Promise<void> {
    await tool.transform((editor) => {
      for (const { id } of editor.list()) editor.remove(id);
      editor.add({
        name: READ,
        description:
          'Read the selected context. Use list for file names, search for single-line literal text, file for a relative path, continue for the next page of a file using the returned value, history for recent Git commits, ticket for a linked ticket (empty for the attached project ticket), and confluence with an empty value for the attached Confluence page. For list and history the value can be empty.',
        options: { codemode: false },
        input: {
          type: 'object',
          properties: { operation: { type: 'string', enum: OPERATIONS }, value: { type: 'string' } },
          required: ['operation', 'value'],
          additionalProperties: false,
        },
        async execute({ operation, value }, context) {
          const name = OPERATIONS.find((one) => one === operation);
          if (!name || typeof value !== 'string' || value.length > 1024) {
            return { content: 'This read is not available.' };
          }
          const { sessionID, agent, messageID, id } = context;
          await permission.assert({
            sessionID,
            agent,
            source: { type: 'tool', messageID, id },
            action: READ,
            resources: [name],
            save: [],
          });
          return callMain({ kind: 'read', operation: name, value }, context);
        },
      });
      editor.add({
        name: OFFER,
        description:
          'Offer to attach a context if you need repository files or a ticket. Offer a project handoff when the answer requires a change. This tool does not attach, send or create anything.',
        options: { codemode: false },
        input: {
          type: 'object',
          properties: { offer: { type: 'string', enum: ['context', 'handoff'] } },
          required: ['offer'],
          additionalProperties: false,
        },
        async execute({ offer }, context) {
          if (offer !== 'context' && offer !== 'handoff') return { content: 'This offer is not available.' };
          return callMain({ kind: 'offer', offer }, context);
        },
      });
    });
    // Keep this check at model request time too: the registry can refresh after plugin setup.
    await session.hook('context', ({ tools }) => {
      for (const name of Object.keys(tools)) {
        if (!ALLOWED_TOOLS.has(name)) delete tools[name];
      }
    });
  },
};

async function callMain(call: PromptToolCall, { sessionID, signal }: ToolContext): Promise<{ content: string }> {
  const { DEVAIM_PROMPT_ENDPOINT, DEVAIM_PROMPT_TOKEN, DEVAIM_PROMPT_SESSION } = process.env;
  if (!DEVAIM_PROMPT_ENDPOINT || !DEVAIM_PROMPT_TOKEN || sessionID !== DEVAIM_PROMPT_SESSION) {
    return { content: 'This session cannot read the prompt context.' };
  }
  const response = await fetch(DEVAIM_PROMPT_ENDPOINT, {
    method: 'POST',
    headers: { authorization: `Bearer ${DEVAIM_PROMPT_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(call),
    signal,
  });
  return { content: response.ok ? await response.text() : 'This prompt operation was refused.' };
}
