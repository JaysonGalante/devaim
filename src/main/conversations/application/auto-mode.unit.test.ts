import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { ConversationChange } from '#shared/contract';
import { generatePermissionRequest, generateQuestionRequest, generateWorkChange } from '#test-support/generators/conversation.ts';
import { itParam } from '#test-support/it-param.ts';
import { createAutoMode } from './auto-mode.ts';

describe('createAutoMode', () => {
  it('allows what the agent asks for, without a word to the user', async () => {
    const request = generatePermissionRequest();
    const { autoMode, allowed, shown } = setUp();

    autoMode.follow({ kind: 'request-asked', request });
    await setImmediate();
    autoMode.follow({ kind: 'request-closed', requestId: request.id });

    assert.deepEqual({ allowed, shown }, { allowed: [request.id], shown: [] });
  });

  itParam(
    'leaves ${value.title} to the user',
    [
      { title: 'a question', isOn: true, request: generateQuestionRequest() },
      { title: 'a permission while it is off', isOn: false, request: generatePermissionRequest() },
    ],
    ({ isOn, request }) => {
      const { autoMode, allowed, shown } = setUp({ isOn });
      const changes: ConversationChange[] = [
        { kind: 'request-asked', request },
        { kind: 'request-closed', requestId: request.id },
      ];

      changes.forEach(autoMode.follow);

      assert.deepEqual({ allowed, shown }, { allowed: [], shown: changes });
    },
  );

  it('passes on every other change', () => {
    const change: ConversationChange = generateWorkChange(true);
    const { autoMode, shown } = setUp();

    autoMode.follow(change);

    assert.deepEqual(shown, [change]);
  });

  it('has the user answer what it could not allow', async () => {
    const asked: ConversationChange = { kind: 'request-asked', request: generatePermissionRequest() };
    const { autoMode, shown } = setUp({ allow: () => Promise.reject(new Error('OpenCode did not answer.')) });

    autoMode.follow(asked);
    await setImmediate();

    assert.deepEqual(shown, [asked]);
  });

  it('shows nothing of a permission that the agent dropped as it stopped', async () => {
    const request = generatePermissionRequest();
    const { autoMode, shown } = setUp({ allow: () => Promise.reject(new Error('Permission request not found.')) });

    autoMode.follow({ kind: 'request-asked', request });
    autoMode.follow({ kind: 'request-closed', requestId: request.id });
    await setImmediate();

    assert.deepEqual(shown, []);
  });
});

function setUp({ isOn = true, allow = async () => {} }: { isOn?: boolean; allow?: () => Promise<void> } = {}) {
  const allowed: string[] = [];
  const shown: ConversationChange[] = [];
  const autoMode = createAutoMode({
    isOn: () => isOn,
    allow(requestId) {
      allowed.push(requestId);
      return allow();
    },
    show: (change) => shown.push(change),
  });
  return { autoMode, allowed, shown };
}
