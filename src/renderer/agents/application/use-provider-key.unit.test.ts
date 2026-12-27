import { describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import type { InvokeApi, ModelProvider, ModelProviderList } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { type HeldAnswer, answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelProvider } from '#test-support/generators/model-providers.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { modelProvidersQuery } from './queries.ts';
import { type ProviderKey, useProviderKey } from './use-provider-key.ts';

const CLAUDE_API = generateModelProvider({
  id: 'anthropic',
  label: 'Claude API',
  keyPageUrl: 'https://console.anthropic.com/settings/keys',
});
const LIST: ModelProviderList = { providers: [{ ...CLAUDE_API, connection: 'domain.providers.connection.apiKey' }], warning: null };

async function openKey(calls: Partial<InvokeApi>, provider: ModelProvider = CLAUDE_API) {
  const app = createScreenApp({ devaim: createFakeDevaim(calls) });
  const onSaved = vi.fn();
  let key: ProviderKey | undefined;
  const { mounted } = await app.mountScreen(
    defineComponent(() => {
      key = useProviderKey(provider, { onSaved });
      return () => null;
    }),
    {},
  );
  if (!key) throw new Error('The screen did not call useProviderKey().');
  return {
    app,
    devaim: app.devaim,
    key,
    onSaved,
    // The screen unmounts on the next tick, which ends the scope of the composable.
    close: async () => {
      mounted.unmount();
      await nextTick();
    },
  };
}

describe('useProviderKey', () => {
  it('saves the key typed, once while it saves, writes the providers, and reports the key saved', async () => {
    const save = answerWhenTold<[string, string], ModelProviderList>();
    const { app, devaim, key, onSaved } = await openKey({ saveProviderKey: save.call });
    key.apiKey.value = ' sk-ant-1 ';

    const saved = key.save();
    void key.save();
    const whileSaving = key.isSaving.value;
    save.answers[0]?.resolve(LIST);
    await saved;

    expect({
      whileSaving,
      isSaving: key.isSaving.value,
      calls: devaim.saveProviderKey.mock.calls,
      saved: onSaved.mock.calls.length,
      providers: app.data.queryClient.getQueryData(modelProvidersQuery(app.data.agents).queryKey),
    }).toEqual({ whileSaving: true, isSaving: false, calls: [['anthropic', ' sk-ant-1 ']], saved: 1, providers: LIST });
  });

  it('says why the key was refused, each time, and forgets why as the next save starts', async () => {
    const save = answerWhenTold<[string, string], ModelProviderList>();
    const { key, onSaved } = await openKey({ saveProviderKey: save.call });

    const first = key.save();
    save.answers[0]?.reject(new UserFacingError('errors.providers.invalidKey'));
    await first;
    const refused = { error: key.error.value, failures: key.failures.value, isSaving: key.isSaving.value };
    const second = key.save();
    const whileSaving = key.error.value;
    save.answers[1]?.reject(new UserFacingError('errors.providers.invalidKey'));
    await second;

    expect({ refused, whileSaving, failures: key.failures.value, saved: onSaved.mock.calls.length }).toEqual({
      refused: { error: new UserFacingError('errors.providers.invalidKey'), failures: 1, isSaving: false },
      whileSaving: null,
      failures: 2,
      saved: 0,
    });
  });

  it.each([
    {
      end: 'works',
      answer: (held: HeldAnswer<ModelProviderList>) => {
        held.resolve(LIST);
      },
    },
    {
      end: 'fails',
      answer: (held: HeldAnswer<ModelProviderList>) => {
        held.reject(new Error('The system keychain is not available.'));
      },
    },
  ])('reports nothing of a save that $end once the dialog closed', async ({ answer }) => {
    const save = answerWhenTold<[string, string], ModelProviderList>();
    const { key, onSaved, close } = await openKey({ saveProviderKey: save.call });

    const saved = key.save();
    await close();
    const held = save.answers[0];
    if (held) answer(held);
    await saved;

    expect({ saved: onSaved.mock.calls.length, error: key.error.value, failures: key.failures.value }).toEqual({
      saved: 0,
      error: null,
      failures: 0,
    });
  });

  it('opens the page that gives a key of the provider', async () => {
    const { devaim, key } = await openKey({ openExternal: () => Promise.resolve() });

    key.openKeyPage();

    expect(devaim.openExternal.mock.calls).toEqual([['https://console.anthropic.com/settings/keys']]);
  });

  it('opens nothing for a provider without such a page', async () => {
    const { devaim, key } = await openKey({}, { ...CLAUDE_API, keyPageUrl: null });

    key.openKeyPage();

    expect(devaim.openExternal).not.toHaveBeenCalled();
  });
});
