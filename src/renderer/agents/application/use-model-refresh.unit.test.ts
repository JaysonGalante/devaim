import { describe, expect, it, vi } from 'vitest';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useModelList } from './use-model-list.ts';
import { useModelRefresh } from './use-model-refresh.ts';

const BEFORE = generateModelList({ models: [generateModelInfo({ id: 'openai/gpt-5' })] });
const AFTER = generateModelList({ models: [generateModelInfo({ id: 'claude-agent/opus' })] });

describe('useModelRefresh', () => {
  it('shows what OpenCode lists again to every screen, and keeps the models when it cannot', async () => {
    let listed = BEFORE;
    const listModels = vi.fn((isRefresh: boolean) => {
      if (isRefresh) listed = AFTER;
      return Promise.resolve(listed);
    });
    const app = createScreenApp({ devaim: createFakeDevaim({ listModels }) });
    const { models, refresh } = await app.mountComposable(() => ({ models: useModelList(), refresh: useModelRefresh() }));
    const readIds = () => models.value.models.map(({ id }) => id);
    await vi.waitUntil(() => readIds().includes('openai/gpt-5'));

    refresh();
    await vi.waitUntil(() => readIds().includes('claude-agent/opus'));
    listModels.mockRejectedValueOnce(new Error('OpenCode did not start'));
    refresh();
    await vi.waitUntil(() => listModels.mock.calls.length === 4);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect({ ids: readIds(), calls: listModels.mock.calls }).toEqual({
      ids: ['claude-agent/opus'],
      calls: [[false], [true], [false], [true]],
    });
  });
});
