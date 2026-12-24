import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildHelperConfigContent } from './helper-config.ts';

const DENY_MCP = { action: 'mcp.use', resource: '*', effect: 'deny' };
const DENY_OPENAI = { action: 'provider.use', resource: 'openai', effect: 'deny' };

describe('buildHelperConfigContent', () => {
  itParam(
    'denies every MCP server in ${value.title}',
    [
      { title: 'an empty config', config: {}, expected: { policies: [DENY_MCP] } },
      {
        title: 'a config with providers and policies, which it keeps, after them',
        config: { providers: { ollama: { models: {} } }, policies: [DENY_OPENAI] },
        expected: { providers: { ollama: { models: {} } }, policies: [DENY_OPENAI, DENY_MCP] },
      },
    ],
    ({ config, expected }) => {
      const content = buildHelperConfigContent(JSON.stringify(config));

      assert.deepEqual(JSON.parse(content), expected);
    },
  );
});
