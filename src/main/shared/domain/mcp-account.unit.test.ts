import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { isMcpAccountId } from './mcp-account.ts';

describe('isMcpAccountId', () => {
  itParam(
    'answers ${value.expected} for ${value.id}',
    [
      { id: 'mcp_1647c9ab3d8d3ad3', expected: true },
      { id: 'mcphub', expected: false },
      { id: 'acme-mcp_gateway', expected: false },
      { id: 'openai', expected: false },
    ],
    ({ id, expected }) => {
      const isMcpAccount = isMcpAccountId(id);

      assert.equal(isMcpAccount, expected);
    },
  );
});
