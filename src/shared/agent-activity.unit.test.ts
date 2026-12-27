import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { parseAgentActivity } from './agent-activity.ts';

const SINCE = '2026-01-05T10:00:00.000Z';
const WORKING = { isWorking: true, isWaitingForUser: false, since: null };

describe('parseAgentActivity', () => {
  itParam(
    'reads ${value.label}',
    [
      {
        label: 'an agent that works',
        content: `{"isWorking":true,"isWaitingForUser":false,"since":"${SINCE}","owner":42}`,
        expected: { ...WORKING, since: SINCE },
      },
      {
        label: 'an agent that waits for the user',
        content: `{"isWorking":true,"isWaitingForUser":true,"since":"${SINCE}"}`,
        expected: { isWorking: true, isWaitingForUser: true, since: SINCE },
      },
      {
        label: 'an agent that has finished',
        content: `{"isWorking":false,"isWaitingForUser":false,"since":"${SINCE}"}`,
        expected: { isWorking: false, isWaitingForUser: false, since: SINCE },
      },
      {
        label: 'fields of another kind as if they were missing',
        content: '{"isWorking":"no","isWaitingForUser":"yes","since":"soon"}',
        expected: WORKING,
      },
      { label: 'a file not read yet as an agent that works', content: undefined, expected: WORKING },
      { label: 'a file that does not exist as an agent that works', content: null, expected: WORKING },
      { label: 'a file that cannot be read as an agent that works', content: '{"isWorking":', expected: WORKING },
      { label: 'a file that says nothing of it as an agent that works', content: '{}', expected: WORKING },
    ],
    ({ content, expected }) => {
      const activity = parseAgentActivity(content);

      assert.deepEqual(activity, expected);
    },
  );
});
