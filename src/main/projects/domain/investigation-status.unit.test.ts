import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { isInvestigationDone } from './investigation-status.ts';

describe('isInvestigationDone', () => {
  itParam(
    'reads ${value.label} as done: ${value.expected}',
    [
      { label: 'a done status', content: '{"status":"done","confidence":80}', expected: true },
      { label: 'an investigating status', content: '{"status":"investigating"}', expected: false },
      { label: 'a file being written', content: '{"status":"do', expected: false },
      { label: 'a missing file', content: null, expected: false },
    ],
    ({ content, expected }) => {
      const isDone = isInvestigationDone(content);

      assert.equal(isDone, expected);
    },
  );
});
