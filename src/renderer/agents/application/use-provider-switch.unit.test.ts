import { describe, expect, it, vi } from 'vitest';
import { settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import type { ModelList, Settings } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelList } from '#test-support/generators/model-list.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { modelsQuery } from './queries.ts';
import { useProviderSwitch } from './use-provider-switch.ts';
import { useQuery } from '@tanstack/vue-query';

const OLLAMA_ON = generateSettings({ disabledProviderIds: ['openai'] });
const OLLAMA_OFF = generateSettings({ disabledProviderIds: ['openai', 'ollama'] });

function readSwitch(providerSwitch: ReturnType<typeof useProviderSwitch>) {
  return {
    isOn: providerSwitch.isOn.value,
    shownIsOn: providerSwitch.shownIsOn.value,
    isSaving: providerSwitch.isSaving.value,
    error: providerSwitch.error.value,
  };
}

function readCachedSettings(app: ScreenApp) {
  return app.data.queryClient.getQueryData(settingsQuery(app.data.settings).queryKey);
}

describe('useProviderSwitch', () => {
  it.each([
    { label: 'on', settings: OLLAMA_ON, isOn: true },
    { label: 'off', settings: OLLAMA_OFF, isOn: false },
  ])('gives the provider $label, as the settings hold it, without reading them again', async ({ settings, isOn }) => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, settings);

    const providerSwitch = await app.mountComposable(() => useProviderSwitch('ollama'));

    expect({ ...readSwitch(providerSwitch), reads: app.devaim.fetchSettings.mock.calls.length }).toEqual({
      isOn,
      shownIsOn: isOn,
      isSaving: false,
      error: null,
      reads: 0,
    });
  });

  it('reads the settings when the window has not read them yet, and gives nothing until then', async () => {
    const { call, answers } = answerWhenTold<[], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchSettings: call }) });

    const providerSwitch = await app.mountComposable(() => useProviderSwitch('ollama'));
    const first = readSwitch(providerSwitch);
    answers[0]?.resolve(OLLAMA_OFF);

    await vi.waitFor(() => {
      expect(providerSwitch.isOn.value).toBe(false);
    });
    expect(first).toEqual({ isOn: undefined, shownIsOn: undefined, isSaving: false, error: null });
  });

  it('shows the change while it is saved, the provider still as saved, then both as saved, and runs onSaved once', async () => {
    const { call, answers } = answerWhenTold<[string, boolean], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ setProviderEnabled: call, listModels: () => new Promise(() => undefined) }) });
    writeSettings(app.data.queryClient, OLLAMA_ON);
    const onSaved = vi.fn();
    const providerSwitch = await app.mountComposable(() => useProviderSwitch('ollama', { onSaved }));

    providerSwitch.change(false);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileSaved = { ...readSwitch(providerSwitch), saves: onSaved.mock.calls.length };
    answers[0]?.resolve(OLLAMA_OFF);

    await vi.waitFor(() => {
      expect(providerSwitch.isSaving.value).toBe(false);
    });
    expect({ whileSaved, saved: readSwitch(providerSwitch), saves: onSaved.mock.calls.length, calls: call.mock.calls }).toEqual({
      whileSaved: { isOn: true, shownIsOn: false, isSaving: true, error: null, saves: 0 },
      saved: { isOn: false, shownIsOn: false, isSaving: false, error: null },
      saves: 1,
      calls: [['ollama', false]],
    });
  });

  it('keeps the provider as it was until the save ends, though the settings are written before the models are listed again', async () => {
    const { call: listModels, answers } = answerWhenTold<[boolean], ModelList>();
    const app = createScreenApp({ devaim: createFakeDevaim({ setProviderEnabled: () => Promise.resolve(OLLAMA_OFF), listModels }) });
    writeSettings(app.data.queryClient, OLLAMA_ON);
    app.data.queryClient.setQueryData(modelsQuery(app.data.agents).queryKey, generateModelList());
    const providerSwitch = await app.mountComposable(() => {
      useQuery(modelsQuery(app.data.agents));
      return useProviderSwitch('ollama');
    });

    providerSwitch.change(false);
    await vi.waitFor(() => {
      expect(readCachedSettings(app)?.disabledProviderIds).toEqual(['openai', 'ollama']);
    });
    await vi.waitFor(() => {
      expect(answers.length).toBeGreaterThan(0);
    });
    const whileListed = readSwitch(providerSwitch);
    for (const answer of answers) answer.resolve(generateModelList());

    await vi.waitFor(() => {
      expect(providerSwitch.isSaving.value).toBe(false);
    });
    expect({ whileListed, saved: readSwitch(providerSwitch) }).toEqual({
      whileListed: { isOn: true, shownIsOn: false, isSaving: true, error: null },
      saved: { isOn: false, shownIsOn: false, isSaving: false, error: null },
    });
  });

  it('turns back to the saved value and says why when the change cannot be saved, and forgets why at the next change', async () => {
    const { call, answers } = answerWhenTold<[string, boolean], Settings>();
    const app = createScreenApp({
      devaim: createFakeDevaim({
        setProviderEnabled: call,
        fetchSettings: () => Promise.resolve(OLLAMA_OFF),
        listModels: () => new Promise(() => undefined),
      }),
    });
    writeSettings(app.data.queryClient, OLLAMA_OFF);
    const onSaved = vi.fn();
    const providerSwitch = await app.mountComposable(() => useProviderSwitch('ollama', { onSaved }));
    const failure = new UserFacingError('errors.unexpected', { message: 'EACCES' });

    providerSwitch.change(true);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.reject(failure);
    await vi.waitFor(() => {
      expect(providerSwitch.error.value).toBe(failure);
    });
    const failed = readSwitch(providerSwitch);
    providerSwitch.change(true);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    expect({ failed, again: readSwitch(providerSwitch), saves: onSaved.mock.calls.length }).toEqual({
      failed: { isOn: false, shownIsOn: false, isSaving: false, error: failure },
      again: { isOn: false, shownIsOn: true, isSaving: true, error: null },
      saves: 0,
    });
  });

  it('follows the settings written by another screen or the main process', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, OLLAMA_ON);
    const providerSwitch = await app.mountComposable(() => useProviderSwitch('ollama'));

    writeSettings(app.data.queryClient, OLLAMA_OFF);

    await vi.waitFor(() => {
      expect(readSwitch(providerSwitch)).toEqual({ isOn: false, shownIsOn: false, isSaving: false, error: null });
    });
  });

  it('reads its own provider only among the providers turned off', async () => {
    const app = createScreenApp();
    writeSettings(app.data.queryClient, generateSettings({ disabledProviderIds: ['ollama-cloud', 'lmstudio'] }));

    const providerSwitch = await app.mountComposable(() => useProviderSwitch('ollama'));

    expect(providerSwitch.isOn.value).toBe(true);
  });

  it('saves the switch of its own provider', async () => {
    const setProviderEnabled = vi.fn(() => Promise.resolve(generateSettings({ disabledProviderIds: ['lmstudio'] })));
    const app = createScreenApp({ devaim: createFakeDevaim({ setProviderEnabled, listModels: () => new Promise(() => undefined) }) });
    writeSettings(app.data.queryClient, OLLAMA_ON);
    const providerSwitch = await app.mountComposable(() => useProviderSwitch('lmstudio'));

    providerSwitch.change(false);

    await vi.waitFor(() => {
      expect(providerSwitch.isOn.value).toBe(false);
    });
    expect(setProviderEnabled.mock.calls).toEqual([['lmstudio', false]]);
  });

  it('writes the settings the main process answers', async () => {
    const app = createScreenApp({
      devaim: createFakeDevaim({ setProviderEnabled: () => Promise.resolve(OLLAMA_OFF), listModels: () => new Promise(() => undefined) }),
    });
    writeSettings(app.data.queryClient, OLLAMA_ON);
    const providerSwitch = await app.mountComposable(() => useProviderSwitch('ollama'));

    providerSwitch.change(false);

    await vi.waitFor(() => {
      expect(readCachedSettings(app)?.disabledProviderIds).toEqual(['openai', 'ollama']);
    });
  });
});
