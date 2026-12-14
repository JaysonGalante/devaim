import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ModelList } from '#shared/contract';

const pendingListings: Array<PromiseWithResolvers<ModelList>> = [];
Object.assign(globalThis, {
  window: {
    devaim: {
      listModels: () => {
        const listing = Promise.withResolvers<ModelList>();
        pendingListings.push(listing);
        return listing.promise;
      },
    },
  },
});
const { fetchModels, onModelsChanged } = await import('./model-catalog.ts');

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

    assert.deepEqual(receivedLists, [newerList]);
  });

  it('passes on the providers turned off when OpenCode lists no model, and asks again next time', async () => {
    const receivedLists: ModelList[] = [];
    onModelsChanged((modelList) => receivedLists.push(modelList));
    const refresh = fetchModels({ refresh: true });
    const unlistedList: ModelList = {
      models: [],
      areModelsListed: false,
      disabledProviderIds: ['anthropic'],
      providerLabels: { anthropic: { key: 'domain.providers.brandName', params: { name: 'Claude API' } } },
      areFreeModelsEnabled: true,
    };
    pendingListings.splice(0)[0]?.resolve(unlistedList);
    await refresh;

    fetchModels();

    assert.deepEqual({ receivedLists, newListingCount: pendingListings.length }, { receivedLists: [unlistedList], newListingCount: 1 });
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
