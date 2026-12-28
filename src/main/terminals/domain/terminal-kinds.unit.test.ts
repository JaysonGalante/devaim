import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { parseTerminalKind } from './terminal-kinds.ts';

describe('parseTerminalKind', () => {
  itParam(
    'parses ${value.kind}',
    [
      { kind: 'shell', expected: { scope: 'project', kind: 'shell' } },
      { kind: 'review:fresh-review', expected: { scope: 'review', reviewId: 'fresh-review' } },
      { kind: 'review:a11y-check', expected: { scope: 'review', reviewId: 'a11y-check' } },
      { kind: 'mcp-auth:datadog', expected: { scope: 'mcp-auth', serverName: 'datadog' } },
    ],
    ({ kind, expected }) => {
      const terminalKind = parseTerminalKind(kind);

      assert.deepEqual(terminalKind, expected);
    },
  );

  itParam('refuses ${value}', ['rm -rf', 'mcp-auth:--help', 'agent'], (kind) => {
    const act = () => parseTerminalKind(kind);

    assert.throws(act);
  });
});
