import { QueryClient } from '@tanstack/vue-query';
import { afterEach, describe, expect, it } from 'vitest';
import { modelsQuery } from '#renderer/agents/index.ts';
import { createGateways } from '#renderer/main.ts';
import type { ModelList } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { fetchModels, onModelsChanged } from './model-catalog.ts';
import { connectWindowData } from './window-data.ts';

const pendingListings: Array<PromiseWithResolvers<ModelList>> = [];
const devaim = createFakeDevaim({
  listModels: () => {
    const listing = Promise.withResolvers<ModelList>();
    pendingListings.push(listing);
    return listing.promise;
  },
});
const queryClient = new QueryClient();
connectWindowData({ queryClient, ...createGateways(devaim) });

// The catalog keeps a listed answer for the next caller: a refresh that lists nothing has it forget it, so each test
// starts with no list and no listing left.
afterEach(async () => {
  const forget = fetchModels({ refresh: true });
  for (const listing of pendingListings.splice(0)) listing.resolve({ ...buildModelList([]), areModelsListed: false });
  await forget;
  devaim.listModels.mockClear();
});

describe('fetchModels', () => {
  it('ignores a refresh that a newer refresh replaced, even when it answers last', async () => {
    const receivedLists: ModelList[] = [];
    onModelsChanged((modelList) => receivedLists.push(modelList));
    const olderRefresh = fetchModels({ refresh: true });
    const newerRefresh = fetchModels({ refresh: true });
    const [olderListing, newerListing] = pendingListings.splice(0);
    const newerList = buildModelList(['openai/gpt-5']);
    newerListing?.resolve(newerList);
    await newerRefresh;

    olderListing?.resolve(buildModelList(['anthropic/claude-opus-5-5', 'openai/gpt-5']));
    await olderRefresh;

    expect(receivedLists).toEqual([newerList]);
  });

  it('passes on the providers turned off when OpenCode lists no model, and asks again next time', async () => {
    const receivedLists: ModelList[] = [];
    onModelsChanged((modelList) => receivedLists.push(modelList));
    const refresh = fetchModels({ refresh: true });
    const unlistedList: ModelList = {
      models: [],
      areModelsListed: false,
      disabledProviderIds: ['anthropic'],
      providerLabels: { anthropic: { raw: 'Claude API' } },
      areFreeModelsEnabled: true,
    };
    pendingListings.splice(0)[0]?.resolve(unlistedList);
    await refresh;

    fetchModels();

    expect({ receivedLists, newListingCount: pendingListings.length }).toEqual({ receivedLists: [unlistedList], newListingCount: 1 });
  });

  it.each([
    { reading: 'lists the models', refresh: false },
    { reading: 'has OpenCode list the models again', refresh: true },
  ])('$reading through the agents, and writes them to the cache of the window', async ({ refresh }) => {
    const modelList = buildModelList([`openai/gpt-5-${String(refresh)}`]);

    const read = fetchModels({ refresh });
    pendingListings.splice(0)[0]?.resolve(modelList);
    await read;

    expect(devaim.listModels.mock.calls).toEqual([[refresh]]);
    expect(queryClient.getQueryData(modelsQuery(devaim).queryKey)).toEqual(modelList);
  });
});

function buildModelList(modelIds: string[]): ModelList {
  return {
    models: modelIds.map((id) => ({ id, name: id, providerId: id.split('/')[0] ?? '', variants: [] })),
    areModelsListed: true,
    disabledProviderIds: [],
    providerLabels: {},
    areFreeModelsEnabled: true,
  };
}
