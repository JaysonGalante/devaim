import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { isMainAgentEvent, parseAgentEvent } from './agent-event.ts';

describe('parseAgentEvent', () => {
  itParam(
    'reads ${value.label}',
    [
      {
        label: 'an idle event',
        content: '{"type":"idle","at":"2026-12-13T10:00:00.000Z","sessionId":"ses_main"}',
        expected: { type: 'idle', at: '2026-12-13T10:00:00.000Z', sessionId: 'ses_main', message: '' },
      },
      {
        label: 'an error event with its message',
        content: '{"type":"error","at":"t1","message":"Quota exceeded"}',
        expected: { type: 'error', at: 't1', sessionId: null, message: 'Quota exceeded' },
      },
      {
        label: 'a turn that the user stopped',
        content: '{"type":"stopped","at":"t1","sessionId":"ses_main"}',
        expected: { type: 'stopped', at: 't1', sessionId: 'ses_main', message: '' },
      },
      { label: 'an unknown event as nothing', content: '{"type":"busy","at":"t1"}', expected: null },
      { label: 'a broken file as nothing', content: '{"type":', expected: null },
    ],
    ({ content, expected }) => {
      const event = parseAgentEvent(content);

      assert.deepEqual(event, expected);
    },
  );
});

describe('isMainAgentEvent', () => {
  itParam(
    'reads an event of ${value.label} as from the main agent: ${value.expected}',
    [
      { label: 'the recorded session', sessionId: 'ses_main', agentSessionId: 'ses_main', expected: true },
      { label: 'a sub-agent session', sessionId: 'ses_child', agentSessionId: 'ses_main', expected: false },
      { label: 'a project whose session is not recorded yet', sessionId: 'ses_child', agentSessionId: null, expected: true },
    ],
    ({ sessionId, agentSessionId, expected }) => {
      const isMain = isMainAgentEvent({ type: 'idle', at: 't1', sessionId, message: '' }, agentSessionId);

      assert.equal(isMain, expected);
    },
  );
});
