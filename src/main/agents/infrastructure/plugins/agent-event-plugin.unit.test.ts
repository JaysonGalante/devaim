import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type FollowedEvent, describeEvent } from './agent-event-plugin.ts';

const FAILURE = 'session.execution.failed';

describe('describeEvent', () => {
  itParam(
    'tells devaim ${value.label}',
    [
      {
        label: 'that the agent ended its turn',
        event: { type: 'session.execution.succeeded', data: { sessionID: 'ses_main' } },
        expected: { fileName: 'agent-event.json', event: { type: 'idle', sessionId: 'ses_main' } },
      },
      {
        label: 'why the agent failed',
        event: { type: FAILURE, data: { sessionID: 'ses_main', error: { type: 'provider.auth', message: 'Quota exceeded' } } },
        expected: { fileName: 'agent-event.json', event: { type: 'error', sessionId: 'ses_main', message: 'Quota exceeded' } },
      },
      {
        label: 'the kind of a failure without a message',
        event: { type: FAILURE, data: { sessionID: 'ses_main', error: { type: 'provider.auth', message: '' } } },
        expected: { fileName: 'agent-event.json', event: { type: 'error', sessionId: 'ses_main', message: 'provider.auth' } },
      },
      {
        label: 'that the user stopped the agent',
        event: { type: 'session.execution.interrupted', data: { sessionID: 'ses_main', reason: 'user' } },
        expected: { fileName: 'agent-event.json', event: { type: 'stopped', sessionId: 'ses_main' } },
      },
      {
        label: 'the folder that the agent moved to, in a file of its own',
        event: { type: 'session.moved', data: { sessionID: 'ses_main', location: { directory: '/wt/other' } } },
        expected: { fileName: 'agent-location.json', event: { type: 'moved', sessionId: 'ses_main', directory: '/wt/other' } },
      },
    ],
    ({ event, expected }) => {
      const described = describeEvent(event as FollowedEvent);

      assert.deepEqual(described, expected);
    },
  );
});
