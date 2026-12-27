import { describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import type { InvokeApi, OllamaStatus, PullResult } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { joinTexts, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { type LocalModels, useLocalModels } from './use-local-models.ts';

const QWEN = generateOllamaModel({ name: 'qwen3:4b' });
const RUNNING: OllamaStatus = { isInstalled: true, isRunning: true, models: [QWEN], pullingModels: [] };
const STOPPED: OllamaStatus = { isInstalled: true, isRunning: false, models: [], pullingModels: [] };

async function setUp(calls: Partial<InvokeApi> = {}) {
  const fetchOllamaStatus = vi.fn(() => Promise.resolve(RUNNING));
  const devaim = createFakeDevaim({ fetchOllamaStatus, cancelOllamaPull: () => Promise.resolve(), ...calls });
  const app = createScreenApp({ devaim });
  const localModels = await app.mountComposable(() => useLocalModels());
  await vi.waitFor(() => {
    expect(localModels.status.value).toBeDefined();
  });
  return { app, devaim, localModels };
}

function readShown(localModels: LocalModels) {
  return {
    downloads: localModels.downloads.value.map(({ name, isRunning, progress }) => ({ name, isRunning, progress })),
    error: localModels.error.value,
    failures: localModels.failures.value,
    announcement: localModels.announcement.value,
    announcements: localModels.announcements.value,
  };
}

describe('useLocalModels', () => {
  it('gives nothing until the status of Ollama is read, then the status', async () => {
    const { call, answers } = answerWhenTold<[], OllamaStatus>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchOllamaStatus: call }) });
    const localModels = await app.mountComposable(() => useLocalModels());
    const first = { status: localModels.status.value, ...readShown(localModels) };

    answers[0]?.resolve(RUNNING);

    await vi.waitFor(() => {
      expect(localModels.status.value).toEqual(RUNNING);
    });
    expect(first).toEqual({ status: undefined, downloads: [], error: null, failures: 0, announcement: null, announcements: 0 });
  });

  it('keeps the status it read when a read fails, as the old section did', async () => {
    const fetchOllamaStatus = vi.fn().mockResolvedValueOnce(RUNNING).mockRejectedValue(new Error('Ollama answered 500'));
    const { devaim, localModels } = await setUp({ fetchOllamaStatus });

    localModels.readAgain();

    await vi.waitFor(() => {
      expect(devaim.fetchOllamaStatus).toHaveBeenCalledTimes(2);
    });
    expect(localModels.status.value).toEqual(RUNNING);
  });

  it.each([
    { label: 'not running', status: STOPPED },
    { label: 'not read yet', status: undefined },
  ])('refuses a download while Ollama is $label, and says to start it first', async ({ status }) => {
    const pullOllamaModel = vi.fn<InvokeApi['pullOllamaModel']>();
    const { call, answers } = answerWhenTold<[], OllamaStatus>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchOllamaStatus: call, pullOllamaModel }) });
    const localModels = await app.mountComposable(() => useLocalModels());
    if (status) answers[0]?.resolve(status);
    await vi.waitFor(() => {
      expect(localModels.status.value).toEqual(status);
    });

    const outcome = await localModels.download('qwen3:4b');

    expect({ outcome, ...readShown(localModels), pulls: pullOllamaModel.mock.calls }).toEqual({
      outcome: 'refused',
      downloads: [],
      error: text('settings.localModels.startOllamaFirst'),
      failures: 1,
      announcement: null,
      announcements: 0,
      pulls: [],
    });
  });

  it('asks nothing for a name of blanks, and keeps the error it shows', async () => {
    const { localModels } = await setUp({ fetchOllamaStatus: () => Promise.resolve(STOPPED) });
    await localModels.download('qwen3:4b');

    const outcome = await localModels.download('   ');

    expect({ outcome, error: localModels.error.value, failures: localModels.failures.value }).toEqual({
      outcome: 'unnamed',
      error: text('settings.localModels.startOllamaFirst'),
      failures: 1,
    });
  });

  it('downloads the model named, trimmed: starting, then the progress of its own name, then downloaded', async () => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { devaim, localModels } = await setUp({ pullOllamaModel: call });

    const outcome = localModels.download('  qwen3:4b  ');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const started = readShown(localModels);
    devaim.emit('ollamaPullProgress', { name: 'qwen3:4b', status: 'pulling layer', completed: 2, total: 5 });
    devaim.emit('ollamaPullProgress', { name: 'llama3.2:3b', status: 'pulling layer', completed: 1, total: 5 });
    const progressing = readShown(localModels).downloads;
    answers[0]?.resolve('downloaded');

    expect({ outcome: await outcome, started, progressing, done: readShown(localModels), pulls: call.mock.calls }).toEqual({
      outcome: 'downloaded',
      started: {
        downloads: [{ name: 'qwen3:4b', isRunning: true, progress: text('settings.localModels.starting') }],
        error: null,
        failures: 0,
        announcement: text('settings.localModels.downloading', { name: 'qwen3:4b' }),
        announcements: 1,
      },
      progressing: [{ name: 'qwen3:4b', isRunning: true, progress: joinTexts(['pulling layer', '40%'], ' · ') }],
      done: {
        downloads: [{ name: 'qwen3:4b', isRunning: false, progress: joinTexts([text('settings.localModels.downloaded'), '100%'], ' · ') }],
        error: null,
        failures: 0,
        announcement: text('settings.localModels.downloadDone', { name: 'qwen3:4b' }),
        announcements: 2,
      },
      pulls: [['qwen3:4b']],
    });
  });

  it.each(['downloaded', 'cancelled'] as const)('reads the status again before a download ends %s', async (result) => {
    const { call, answers } = answerWhenTold<[], OllamaStatus>();
    const { devaim, localModels } = await setUp({ pullOllamaModel: () => Promise.resolve(result) });
    devaim.fetchOllamaStatus.mockImplementation(call);

    const outcome = localModels.download('qwen3:4b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const shownWhileRead = readShown(localModels).downloads.map(({ isRunning }) => isRunning);
    answers[0]?.resolve({ ...RUNNING, models: [] });

    expect({ outcome: await outcome, shownWhileRead, reads: devaim.fetchOllamaStatus.mock.calls.length }).toEqual({
      outcome: result,
      shownWhileRead: [true],
      reads: 2,
    });
  });

  it('takes a download cancelled away, and says it is cancelled', async () => {
    const { localModels } = await setUp({ pullOllamaModel: () => Promise.resolve('cancelled') });

    const outcome = await localModels.download('qwen3:4b');

    expect({ outcome, ...readShown(localModels) }).toEqual({
      outcome: 'cancelled',
      downloads: [],
      error: null,
      failures: 0,
      announcement: text('settings.localModels.downloadCancelled', { name: 'qwen3:4b' }),
      announcements: 2,
    });
  });

  it('takes a download that fails away, and says why, the status line still on its start', async () => {
    const failure = new Error('pull model manifest: file does not exist');
    const { localModels } = await setUp({ pullOllamaModel: () => Promise.reject(failure) });

    const outcome = await localModels.download('missing-model');

    expect({ outcome, ...readShown(localModels) }).toEqual({
      outcome: 'failed',
      downloads: [],
      error: failure,
      failures: 1,
      announcement: text('settings.localModels.downloading', { name: 'missing-model' }),
      announcements: 1,
    });
  });

  it('refuses a model already downloading, and keeps its download', async () => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { localModels } = await setUp({ pullOllamaModel: call });
    void localModels.download('qwen3:4b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });

    const outcome = await localModels.download('qwen3:4b ');

    expect({ outcome, ...readShown(localModels), pulls: call.mock.calls.length }).toEqual({
      outcome: 'alreadyDownloading',
      downloads: [{ name: 'qwen3:4b', isRunning: true, progress: text('settings.localModels.starting') }],
      error: text('errors.localModels.alreadyDownloading', { name: 'qwen3:4b' }),
      failures: 1,
      announcement: text('settings.localModels.downloading', { name: 'qwen3:4b' }),
      announcements: 1,
      pulls: 1,
    });
  });

  it('forgets the last error once the next download starts', async () => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { localModels } = await setUp({ pullOllamaModel: call });
    void localModels.download('qwen3:4b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    await localModels.download('qwen3:4b');

    void localModels.download('llama3.2:3b');

    expect({ error: localModels.error.value, failures: localModels.failures.value }).toEqual({ error: null, failures: 1 });
  });

  it('downloads a model again in place of its last download, at the end, and keeps the others', async () => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { localModels } = await setUp({ pullOllamaModel: call });
    const first = localModels.download('qwen3:4b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.resolve('downloaded');
    await first;
    void localModels.download('llama3.2:3b');
    void localModels.download('qwen3:4b');

    expect(readShown(localModels).downloads).toEqual([
      { name: 'llama3.2:3b', isRunning: true, progress: text('settings.localModels.starting') },
      { name: 'qwen3:4b', isRunning: true, progress: text('settings.localModels.starting') },
    ]);
  });

  it('ends each of two downloads in its own row', async () => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { localModels } = await setUp({ pullOllamaModel: call });
    const qwen = localModels.download('qwen3:4b');
    const llama = localModels.download('llama3.2:3b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    answers[1]?.reject(new Error('pull model manifest: file does not exist'));
    await llama;
    answers[0]?.resolve('downloaded');
    await qwen;

    expect(readShown(localModels).downloads).toEqual([
      { name: 'qwen3:4b', isRunning: false, progress: joinTexts([text('settings.localModels.downloaded'), '100%'], ' · ') },
    ]);
  });

  it('finishes only the download that is done, while a later one runs', async () => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { localModels } = await setUp({ pullOllamaModel: call });
    const qwen = localModels.download('qwen3:4b');
    void localModels.download('llama3.2:3b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    answers[0]?.resolve('downloaded');
    await qwen;

    expect(readShown(localModels).downloads).toEqual([
      { name: 'qwen3:4b', isRunning: false, progress: joinTexts([text('settings.localModels.downloaded'), '100%'], ' · ') },
      { name: 'llama3.2:3b', isRunning: true, progress: text('settings.localModels.starting') },
    ]);
  });

  it.each([
    {
      label: 'fails',
      end: (answer: { reject: (error: Error) => void }) => {
        answer.reject(new Error('pull model manifest: file does not exist'));
      },
    },
    {
      label: 'is cancelled',
      end: (answer: { resolve: (result: PullResult) => void }) => {
        answer.resolve('cancelled');
      },
    },
  ])('takes away only the download that $label, while a later one runs', async ({ end }) => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { localModels } = await setUp({ pullOllamaModel: call });
    const qwen = localModels.download('qwen3:4b');
    void localModels.download('llama3.2:3b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    if (answers[0]) end(answers[0]);
    await qwen;

    expect(readShown(localModels).downloads).toEqual([
      { name: 'llama3.2:3b', isRunning: true, progress: text('settings.localModels.starting') },
    ]);
  });

  it('downloads while Ollama runs though it is not found installed, as when started from outside the PATH', async () => {
    const pullOllamaModel = vi.fn(() => new Promise<PullResult>(() => undefined));
    const { localModels } = await setUp({ fetchOllamaStatus: () => Promise.resolve({ ...RUNNING, isInstalled: false }), pullOllamaModel });

    void localModels.download('qwen3:4b');

    await vi.waitFor(() => {
      expect(pullOllamaModel).toHaveBeenCalledOnce();
    });
    expect(localModels.error.value).toBeNull();
  });

  it('says each new error and each new announcement again, even in the same words', async () => {
    const { localModels } = await setUp({ fetchOllamaStatus: () => Promise.resolve(STOPPED) });

    await localModels.download('qwen3:4b');
    await localModels.download('qwen3:4b');

    expect({ error: localModels.error.value, failures: localModels.failures.value }).toEqual({
      error: text('settings.localModels.startOllamaFirst'),
      failures: 2,
    });
  });

  it('asks the main process to cancel the download of a model', async () => {
    const { devaim, localModels } = await setUp();

    localModels.cancel('qwen3:4b');

    expect(devaim.cancelOllamaPull.mock.calls).toEqual([['qwen3:4b']]);
  });

  it.each([
    { label: 'confirmed', answer: true, reads: 2 },
    { label: 'not confirmed', answer: false, reads: 1 },
  ])('deletes a model once the user confirms it, $label, and reads the status again once deleted', async ({ answer, reads }) => {
    const deleteOllamaModel = vi.fn(() => Promise.resolve(answer));
    const { devaim, localModels } = await setUp({ deleteOllamaModel });

    const isDeleted = await localModels.deleteModel('qwen3:4b');

    expect({ isDeleted, calls: deleteOllamaModel.mock.calls, reads: devaim.fetchOllamaStatus.mock.calls.length }).toEqual({
      isDeleted: answer,
      calls: [['qwen3:4b']],
      reads,
    });
  });

  it('says why a model cannot be deleted, and reads the status again', async () => {
    const failure = new UserFacingError('errors.unexpected', { message: "model 'qwen3:4b' not found" });
    const { devaim, localModels } = await setUp({ deleteOllamaModel: () => Promise.reject(failure) });

    const isDeleted = await localModels.deleteModel('qwen3:4b');

    expect({
      isDeleted,
      error: localModels.error.value,
      failures: localModels.failures.value,
      reads: devaim.fetchOllamaStatus.mock.calls.length,
    }).toEqual({
      isDeleted: false,
      error: failure,
      failures: 1,
      reads: 2,
    });
  });

  it('keeps the error of a download while a deletion runs and once it is done', async () => {
    const { localModels } = await setUp({
      fetchOllamaStatus: () => Promise.resolve(STOPPED),
      deleteOllamaModel: () => Promise.resolve(true),
    });
    await localModels.download('qwen3:4b');

    await localModels.deleteModel('qwen3:4b');

    expect(localModels.error.value).toEqual(text('settings.localModels.startOllamaFirst'));
  });

  it('reads the status again when asked, such as when a program of its terminal ends', async () => {
    const { devaim, localModels } = await setUp();

    localModels.readAgain();

    await vi.waitFor(() => {
      expect(devaim.fetchOllamaStatus).toHaveBeenCalledTimes(2);
    });
  });

  it('stops listening to the progress of the downloads once its screen goes', async () => {
    const devaim = createFakeDevaim({ fetchOllamaStatus: () => Promise.resolve(RUNNING) });
    const app = createScreenApp({ devaim });
    const { mounted } = await app.mountScreen(
      defineComponent(() => {
        useLocalModels();
        return () => null;
      }),
      {},
    );
    const listening = devaim.countListeners('ollamaPullProgress');

    mounted.unmount();
    await nextTick();

    expect({ listening, after: devaim.countListeners('ollamaPullProgress') }).toEqual({ listening: 1, after: 0 });
  });
});
