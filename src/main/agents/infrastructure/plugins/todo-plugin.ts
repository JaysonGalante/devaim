import type { TodoItem } from '#shared/contract';
import type { TODO_TOOL } from '../../domain/todo-tool.ts';

// A plugin of OpenCode that gives the agent of a project a to-do list. The one of OpenCode, todowrite, is experimental and off by
// default: the plugin takes its place when the user turned it on. The tool keeps nothing: devaim reads its calls in the conversation,
// and shows the list above it.
// A model seldom calls a tool that its instructions do not name, so todo-instructions.md says when to. The config of OpenCode names that
// file, as what a plugin adds to them does not reach Claude. Both ask for few calls, each beside another tool: an answer with this call
// alone sends the whole conversation to the model once more.
// OpenCode runs a copy of this file, alone: it can only import Node modules, and types.

// Written again, as the file runs alone. Its type is that of the constant of devaim, so they cannot differ.
const TOOL_NAME: typeof TODO_TOOL = 'todo';
const OPENCODE_TOOL_NAME = 'todowrite';
const STATUSES: ReadonlyArray<TodoItem['status']> = ['pending', 'active', 'done'];

const DESCRIPTION = `Keeps the list of the steps of your work. The user follows it above the conversation.

Give the whole list at each call: 3 to 7 short steps, in the language of your messages. Keep exactly one step "active" while you work. Do not repeat the list in your answers.

Never call this tool alone: put the call beside the next tool that you need, in the same answer. A call alone sends the whole conversation once more, and the user pays for it.`;

interface Tool {
  name: string;
  description: string;
  input: object;
  options: { codemode: boolean };
  execute(): Promise<{ content: string }>;
}

// What the model gets for one of its answers.
interface ModelRequest {
  readonly sessionID: string;
  tools: Record<string, unknown>;
}

interface PluginContext {
  tool: { transform(change: (tools: { add(tool: Tool): void }) => void): Promise<unknown> };
  session: {
    get(input: { sessionID: string }): Promise<{ parentID?: string }>;
    hook(name: 'context', change: (request: ModelRequest) => Promise<void>): Promise<unknown>;
  };
}

export default {
  id: 'devaim.todo',
  async setup({ tool, session }: PluginContext): Promise<void> {
    await tool.transform((tools) => {
      tools.add({
        name: TOOL_NAME,
        description: DESCRIPTION,
        // Otherwise the model only reaches it by the code that it writes for the tool "execute".
        options: { codemode: false },
        input: {
          type: 'object',
          properties: {
            steps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string', description: 'A few words, such as "Add a test"' },
                  status: { type: 'string', enum: STATUSES },
                },
                required: ['title', 'status'],
              },
            },
          },
          required: ['steps'],
        },
        execute: async () => ({ content: 'The user sees these steps. Next time, call this tool beside another one, never alone.' }),
      });
    });
    // The list is that of the agent alone, so a sub-agent does not have the tool.
    const subAgents = new Map<string, boolean>();
    const isSubAgent = async (sessionID: string) => {
      const known = subAgents.get(sessionID) ?? (await session.get({ sessionID })).parentID !== undefined;
      subAgents.set(sessionID, known);
      return known;
    };
    await session.hook('context', async ({ sessionID, tools }) => {
      delete tools[OPENCODE_TOOL_NAME];
      if (await isSubAgent(sessionID)) delete tools[TOOL_NAME];
    });
  },
};
