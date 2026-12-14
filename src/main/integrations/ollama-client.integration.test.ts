import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { PullProgress } from '#shared/contract';
import { startFakeServices } from '#test-support/fake-services.ts';
import { createOllamaClient } from './ollama-client.ts';

async function setUpOllama() {
  const services = await startFakeServices();
  after(() => services.close());
  return createOllamaClient({ baseUrl: services.ollamaUrl });
}

describe('createOllamaClient', () => {
  it('downloads a model to the end, with its progress', async () => {
    const ollama = await setUpOllama();
    const progresses: PullProgress[] = [];

    const result = await ollama.pull('demo-model', (progress) => progresses.push(progress));

    assert.equal(result, 'downloaded');
    assert.deepEqual(
      progresses.map(({ completed, total }) => `${completed}/${total}`),
      ['1/3', '2/3', '3/3', 'null/null'],
    );
  });

  it('stops a download that is cancelled, without an error', async () => {
    const ollama = await setUpOllama();

    const result = await ollama.pull('demo-slow-model', () => ollama.cancelPull('demo-slow-model'));

    assert.equal(result, 'cancelled');
    assert.deepEqual(ollama.listPullingModels(), []);
  });

  it('fails a download that Ollama refuses, with its message', async () => {
    const ollama = await setUpOllama();

    const act = () => ollama.pull('demo-missing-model', () => {});

    await assert.rejects(act, /pull model manifest: file does not exist/);
    assert.deepEqual(ollama.listPullingModels(), []);
  });
});
