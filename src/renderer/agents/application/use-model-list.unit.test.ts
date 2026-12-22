import { describe, expect, it, vi } from 'vitest';
import type { ModelList } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { NO_MODELS } from '../domain/model-choices.ts';
import { modelsQuery } from './queries.ts';
import { useModelList } from './use-model-list.ts';

const LISTED = generateModelList({ models: [generateModelInfo()] });

async function mountModelList() {
  const { call, answers } = answerWhenTold<[boolean], ModelList>();
  const app = createScreenApp({ devaim: createFakeDevaim({ listModels: call }) });
  const modelList = await app.mountComposable(() => useModelList());
  return { app, modelList, answers };
}

describe('useModelList', () => {
  it('gives no model until the main process lists them, then follows them', async () => {
    const { app, modelList, answers } = await mountModelList();
    const beforeRead = modelList.value;
    answers[0]?.resolve(LISTED);
    await vi.waitUntil(() => modelList.value !== beforeRead);
    const afterRead = modelList.value;
    const changed = generateModelList({ disabledProviderIds: ['openai'] });

    app.data.queryClient.setQueryData(modelsQuery(app.data.agents).queryKey, changed);
    await vi.waitUntil(() => modelList.value !== afterRead);

    expect({ beforeRead, afterRead, afterChange: modelList.value }).toEqual({
      beforeRead: NO_MODELS,
      afterRead: LISTED,
      afterChange: changed,
    });
  });

  it('gives no model when the main process cannot list them', async () => {
    const { app, modelList, answers } = await mountModelList();
    const { queryKey } = modelsQuery(app.data.agents);

    answers[0]?.reject(new Error('OpenCode is not installed'));
    await vi.waitUntil(() => app.data.queryClient.getQueryState(queryKey)?.status === 'error');

    expect(modelList.value).toEqual(NO_MODELS);
  });
});
