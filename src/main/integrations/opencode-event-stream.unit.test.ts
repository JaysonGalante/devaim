import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { waitUntil } from '#test-support/wait-until.ts';
import { dropFileContents } from './opencode-event-stream.ts';

const CONTENT = 'QUJD'.repeat(300_000);
const SMALL = 'data: {"type":"session.text.delta","data":{"delta":"été 🎯"}}\n\n';

describe('dropFileContents', () => {
  itParam('gives the same events when they come in pieces of ${value} bytes', [1, 2, 3, 7, 1000], async (size) => {
    const events = `${SMALL}: heartbeat\n\n${SMALL}data: the end`;

    const read = await readAll(dropFileContents(streamInPieces(events, size)));

    assert.equal(read, events);
  });

  it('drops the content of the files of a large event, and keeps all the rest', async () => {
    const event = {
      type: 'session.tool.success',
      data: {
        content: [
          { type: 'text', text: CONTENT },
          { type: 'file', uri: `data:video/mp4;base64,${CONTENT}`, mime: 'video/mp4', name: 'clip.mp4' },
          { type: 'file', uri: 'file:///worktree/clip.mp4', mime: 'video/mp4' },
        ],
        files: [{ data: CONTENT, mime: 'image/png', source: { type: 'inline' }, name: 'screen.png' }],
        metadata: { data: CONTENT, uri: `data:text/plain;base64,${CONTENT}` },
      },
    };

    const read = await readAll(dropFileContents(streamInPieces(`${SMALL}data: ${JSON.stringify(event)}\n\n${SMALL}`, 65_536)));

    const [first, large, last] = read.split('\n\n');
    assert.deepEqual([`${first}\n\n`, `${last}\n\n`], [SMALL, SMALL]);
    assert.deepEqual(JSON.parse(large?.replace('data: ', '') ?? ''), {
      ...event,
      data: {
        ...event.data,
        content: [
          { type: 'text', text: CONTENT },
          { type: 'file', uri: 'data:video/mp4,', mime: 'video/mp4', name: 'clip.mp4' },
          { type: 'file', uri: 'file:///worktree/clip.mp4', mime: 'video/mp4' },
        ],
        files: [{ data: '', mime: 'image/png', source: { type: 'inline' }, name: 'screen.png' }],
      },
    });
  });

  itParam(
    'gives each event as soon as it is whole, without the next one, when it comes ${value.how}',
    [
      { how: 'with the start of the next one', pieces: [`${SMALL}data: {"type"`] },
      { how: 'with its end cut in two', pieces: [SMALL.slice(0, -1), SMALL.slice(-1)] },
    ],
    async ({ pieces }) => {
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
      const writer = writable.getWriter();
      const reader = dropFileContents(readable).getReader();

      for (const piece of pieces) void writer.write(new TextEncoder().encode(piece));
      const { value } = await reader.read();

      assert.equal(new TextDecoder().decode(value), SMALL);
      await reader.cancel();
    },
    { timeout: 5_000 },
  );

  itParam(
    'keeps ${value.title} whole',
    [
      // The user approves it.
      { title: 'what the agent gives to a tool', type: 'session.tool.called', content: CONTENT },
      { title: 'a small file', type: 'session.tool.success', content: 'QUJD' },
    ],
    async ({ type, content }) => {
      const file = { mime: 'text/plain', data: content, uri: `data:text/plain;base64,${content}` };
      const event = `data: ${JSON.stringify({ type, data: { input: file } })}\n\n`;

      const read = await readAll(dropFileContents(streamInPieces(event, 65_536)));

      assert.equal(read, event);
    },
  );

  it('leaves a large event that is not JSON to the client, which says what is wrong', async () => {
    const event = `data: {${CONTENT}\n\n`;

    const read = await readAll(dropFileContents(streamInPieces(event, 65_536)));

    assert.equal(read, event);
  });

  it('tells the source once nobody reads the events any more, and the reader once the source fails', async () => {
    let isCancelled = false;
    const endless = new ReadableStream<Uint8Array>({ cancel: () => void (isCancelled = true) });
    const failing = new ReadableStream<Uint8Array>({ start: (controller) => controller.error(new Error('terminated')) });

    await dropFileContents(endless).cancel();

    await waitUntil('the source hears of it', () => isCancelled);
    await assert.rejects(() => readAll(dropFileContents(failing)), { message: 'terminated' });
  });
});

function streamInPieces(text: string, size: number): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let start = 0;
  return new ReadableStream({
    pull(controller) {
      if (start >= bytes.length) controller.close();
      else controller.enqueue(bytes.slice(start, start + size));
      start += size;
    },
  });
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text();
}
