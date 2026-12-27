import { describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick, onBeforeUnmount, shallowRef } from 'vue';
import type { InvokeApi } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useAgentStatus } from './use-agent-status.ts';

const PROJECT_ID = 'project-1';
const FILE_NAME = 'investigation-status.json';
const HALF_WRITTEN = '{ "confidence": 9';

// Lets what was answered reach the composable.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

async function setUpStatus({ read, isShownFirst = true }: { read: InvokeApi['readDevaimFile']; isShownFirst?: boolean }) {
  const devaim = createFakeDevaim({ readDevaimFile: read });
  const app = createScreenApp({ devaim });
  const isShown = shallowRef(isShownFirst);
  const { status, isBeingWritten, error, failures } = await app.mountComposable(() =>
    useAgentStatus(PROJECT_ID, FILE_NAME, { toStatus: ({ confidence }) => ({ confidence }), isShown: () => isShown.value }),
  );
  await settle();
  return {
    read: () => ({ status: status.value, isBeingWritten: isBeingWritten.value }),
    readFailure: () => ({ error: (error.value as Error | null)?.message, failures: failures.value }),
    write: async (content: string | null) => {
      devaim.emit('devaimFileChanged', { projectId: PROJECT_ID, fileName: FILE_NAME, content });
      await settle();
    },
    show: async (isShownNext: boolean) => {
      isShown.value = isShownNext;
      await settle();
    },
  };
}

const answer = (content: string | null) => () => Promise.resolve(content);

describe('useAgentStatus', () => {
  it('gives the status of the file, and follows what the agent writes', async () => {
    const { read, write } = await setUpStatus({ read: answer('{ "confidence": 60 }') });
    const first = read();

    await write('{ "confidence": 90 }');

    expect([first, read()]).toEqual([
      { status: { confidence: 60 }, isBeingWritten: false },
      { status: { confidence: 90 }, isBeingWritten: false },
    ]);
  });

  it('keeps the last status while the agent writes the file, until it is written in full', async () => {
    const { read, write } = await setUpStatus({ read: answer('{ "confidence": 60 }') });

    await write(HALF_WRITTEN);
    const whileWritten = read();
    await write('{ "confidence": 90 }');

    expect([whileWritten, read()]).toEqual([
      { status: { confidence: 60 }, isBeingWritten: true },
      { status: { confidence: 90 }, isBeingWritten: false },
    ]);
  });

  it.each([
    { file: 'does not exist', content: null, isBeingWritten: false },
    { file: 'is written for the first time', content: HALF_WRITTEN, isBeingWritten: true },
  ])('has no status when the file $file', async ({ content, isBeingWritten }) => {
    const { read } = await setUpStatus({ read: answer(content) });

    expect(read()).toEqual({ status: null, isBeingWritten });
  });

  it.each([
    { left: 'a status', content: '{ "confidence": 60 }' },
    { left: 'a file half written', content: HALF_WRITTEN },
  ])('forgets $left once the file is deleted', async ({ content }) => {
    const { read, write } = await setUpStatus({ read: answer(content) });

    await write(null);

    expect(read()).toEqual({ status: null, isBeingWritten: false });
  });

  it('reads the file each time the tab shows, and not while it is hidden', async () => {
    const readFile = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockResolvedValueOnce('{ "confidence": 60 }')
      .mockResolvedValue('{ "confidence": 90 }');
    const { read, show } = await setUpStatus({ read: readFile, isShownFirst: false });
    const seen = [[read().status, readFile.mock.calls.length]];

    for (const isShown of [true, false, true]) {
      await show(isShown);
      seen.push([read().status, readFile.mock.calls.length]);
    }

    expect(seen).toEqual([
      [undefined, 0],
      [{ confidence: 60 }, 1],
      [{ confidence: 60 }, 1],
      [{ confidence: 90 }, 2],
    ]);
    expect(readFile).toHaveBeenLastCalledWith(PROJECT_ID, FILE_NAME);
  });

  it('starts empty when the tab opens again, as after a move of the project', async () => {
    const readDevaimFile = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockResolvedValueOnce('{ "confidence": 60 }')
      .mockReturnValue(new Promise(() => undefined));
    const app = createScreenApp({ devaim: createFakeDevaim({ readDevaimFile }) });
    const statuses: unknown[] = [];
    const Tab = defineComponent(() => {
      const { status } = useAgentStatus(PROJECT_ID, FILE_NAME, { toStatus: ({ confidence }) => confidence, isShown: () => true });
      onBeforeUnmount(() => statuses.push(status.value));
      return () => null;
    });

    for (let opens = 0; opens < 2; opens += 1) {
      const { mounted } = await app.mountScreen(Tab, {});
      await settle();
      mounted.unmount();
      await settle();
    }

    expect(statuses).toEqual([60, undefined]);
  });

  it('keeps the last status when the file cannot be read, and says why until a read works', async () => {
    const readFile = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockResolvedValueOnce('{ "confidence": 60 }')
      .mockRejectedValueOnce(new Error('EACCES'))
      .mockResolvedValue('{ "confidence": 90 }');
    const { read, readFailure, show } = await setUpStatus({ read: readFile });
    const seen = [];

    for (let shows = 0; shows < 2; shows += 1) {
      await show(false);
      await show(true);
      seen.push({ status: read().status, ...readFailure() });
    }

    expect(seen).toEqual([
      { status: { confidence: 60 }, error: 'EACCES', failures: 1 },
      { status: { confidence: 90 }, error: undefined, failures: 1 },
    ]);
  });
});
