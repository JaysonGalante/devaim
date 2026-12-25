import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildHelperConfigContent } from './helper-config.ts';

const DENY_MCP = { action: 'mcp.use', resource: '*', effect: 'deny' };
const DENY_OPENAI = { action: 'provider.use', resource: 'openai', effect: 'deny' };
const MCP_PLUGIN_OFF = '-opencode.config.mcp';

describe('buildHelperConfigContent', () => {
  itParam(
    'keeps every MCP server out of ${value.title}',
    [
      { title: 'an empty config', config: {}, expected: { policies: [DENY_MCP], plugins: [MCP_PLUGIN_OFF] } },
      {
        title: 'a config with providers and policies, which it keeps, after them',
        config: { providers: { ollama: { models: {} } }, policies: [DENY_OPENAI] },
        expected: { providers: { ollama: { models: {} } }, policies: [DENY_OPENAI, DENY_MCP], plugins: [MCP_PLUGIN_OFF] },
      },
    ],
    ({ config, expected }) => {
      const content = buildHelperConfigContent(JSON.stringify(config));

      assert.deepEqual(JSON.parse(content), expected);
    },
  );
});
