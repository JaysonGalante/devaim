import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SessionMessageInfo } from '@opencode/client';
import { itParam } from '#test-support/it-param.ts';
import { describeSessionMessages } from './opencode-conversation.ts';
import { readMedia } from './opencode-media.ts';

const TIME = { created: 1 };
const DRAWING = '<svg width="100%"/>';

describe('readMedia', () => {
  itParam(
    'reads ${value.title}',
    [
      { title: 'a drawing that is not in base64', uri: `data:image/svg+xml,${encodeURIComponent(DRAWING)}` },
      { title: 'a drawing with a sign that is not encoded', uri: `data:image/svg+xml,${DRAWING}` },
      { title: 'a drawing in base64', uri: `data:image/svg+xml;charset=utf-8;base64,${Buffer.from(DRAWING).toString('base64')}` },
    ],
    async ({ uri }) => {
      const message = buildFailedCall(uri);

      const media = await readFrom(message, listMediaIds(message)[0]);

      assert.deepEqual(media, { mimeType: 'image/svg+xml', content: Buffer.from(DRAWING) });
    },
  );

  it('names the media of a tool that failed, as the conversation is read again', () => {
    const message = buildFailedCall('data:image/svg+xml,a');

    assert.deepEqual(listMediaIds(message), ['ses_1/msg_1/call_1/0']);
  });
});

function buildFailedCall(uri: string): SessionMessageInfo {
  return {
    id: 'msg_1',
    type: 'assistant',
    agent: 'build',
    model: { providerID: 'stub', id: 'model' },
    time: TIME,
    content: [
      {
        type: 'tool',
        id: 'call_1',
        name: 'screenshot',
        time: TIME,
        state: {
          status: 'error',
          input: {},
          error: { type: 'tool.execution', message: 'The page did not load.' },
          content: [{ type: 'file', uri, mime: 'image/svg+xml' }],
        },
      },
    ],
  };
}

function listMediaIds(message: SessionMessageInfo): string[] {
  const [entry] = describeSessionMessages([message], { sessionID: 'ses_1', directory: '/worktree' });
  if (entry?.kind !== 'agent-step') return [];
  return entry.parts.flatMap((part) => (part.kind === 'tool-call' ? part.media.map(({ id }) => id) : []));
}

function readFrom(message: SessionMessageInfo, mediaId = '') {
  const session = { inbox: { list: async () => [] }, message: { get: async () => message } };
  return readMedia({ session: session as never }, 'ses_1', mediaId);
}
