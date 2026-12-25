import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, type WritableComputedRef, computed, inject, shallowRef, watch } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { SETTINGS_GATEWAY, settingsQuery, useSettingsForm } from '#renderer/settings/index.ts';
import type { ModelProvider, ModelProviderList, VertexStatus } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import {
  type ProviderAction,
  type ProviderFailure,
  type RunningAction,
  VERTEX_LABEL,
  VERTEX_PROVIDER_ID,
  type VertexForm,
  isDisconnected,
  listRunningActions,
  readVertexForm,
  toVertexChanges,
} from '../domain/model-providers.ts';
import { AGENT_GATEWAY } from './ports.ts';
import {
  logOutOfProvider,
  modelProvidersQuery,
  readModelProvidersAgain,
  saveProviderKeyFromClipboard,
  setProviderEnabled,
  signInToOpenRouter,
  vertexStatusQuery,
} from './queries.ts';

export interface ModelProviders {
  // Vertex AI and the providers, live, and why their last read failed. Undefined until the first read answers.
  readonly vertex: Readonly<Ref<VertexStatus | undefined>>;
  readonly vertexReadError: Readonly<Ref<Error | null>>;
  readonly providers: Readonly<Ref<ModelProviderList | undefined>>;
  readonly providersReadError: Readonly<Ref<Error | null>>;
  // The providers the settings turn off. Undefined until the settings are read.
  readonly turnedOff: Readonly<Ref<readonly string[] | undefined>>;
  // The providers whose switch is saved, each with the value asked for.
  readonly switching: Readonly<Ref<ReadonlyMap<string, boolean>>>;
  // The changes that the buttons of the cards started and that still run.
  readonly running: Readonly<Ref<readonly RunningAction[]>>;
  // Why the last change of each provider failed, by its id, until its next change starts.
  readonly failures: Readonly<Ref<ReadonlyMap<string, ProviderFailure>>>;
  // What the status line says of the last change that worked, and how many times it said something.
  readonly status: Readonly<Ref<Text | null>>;
  readonly statusCount: Readonly<Ref<number>>;
  // The fields of the form of Vertex AI: what the settings hold, until the user types, then the typing until a save.
  readonly vertexProjectId: WritableComputedRef<string | undefined>;
  readonly vertexLocation: WritableComputedRef<string | undefined>;
  readonly isSavingVertex: Readonly<Ref<boolean>>;
  // These four are ignored while the same change of the same provider runs.
  readonly setEnabled: (providerId: string, isOn: boolean) => Promise<void>;
  readonly logOut: (provider: ModelProvider) => Promise<void>;
  readonly pasteKey: (provider: ModelProvider) => Promise<void>;
  readonly signInToOpenRouter: (provider: ModelProvider) => Promise<void>;
  readonly openKeyPage: (provider: ModelProvider) => void;
  readonly saveVertex: () => void;
  // Once a dialog connected a provider: the reason of its last failure goes, and the status line says it is connected.
  readonly endConnection: (provider: ModelProvider) => void;
  readonly readAgain: () => void;
}

// Vertex AI and the model providers of Settings → Model providers, which the settings view reads again each time it
// shows the section, and the changes the user makes there. Each provider is followed on its own: its switch, the changes
// that its buttons run, and why its last change failed. The status line says each key saved, sign-in, disconnection and
// save that worked; a switch says its own state. A change that fails reads its data again, the rule of every screen.
// onModelsChange runs once a change changed the models, such as to tell the screens of the old window, which list the
// models apart from the cache.
export function useModelProviders({ onModelsChange }: { onModelsChange: () => void }): ModelProviders {
  const agents = inject(AGENT_GATEWAY);
  const settings = inject(SETTINGS_GATEWAY);
  const desktop = inject(DESKTOP_GATEWAY);
  if (!agents || !settings || !desktop)
    throw new Error('The agents, settings and desktop gateways are not provided: createRendererApp() provides them.');
  const queryClient = useQueryClient();
  const data = { queryClient, agents };
  const { data: vertex, error: vertexReadError } = useQuery(vertexStatusQuery(agents));
  // The providers hold message keys: TypeScript gives up on useQuery() of their query options (TS2590), not on the same
  // options written out.
  const providersOptions = modelProvidersQuery(agents);
  const { data: providers, error: providersReadError } = useQuery({
    queryKey: providersOptions.queryKey,
    queryFn: () => agents.listModelProviders(),
  });
  const { data: savedSettings } = useQuery(settingsQuery(settings));
  const switching = shallowRef<ReadonlyMap<string, boolean>>(new Map());
  const running = shallowRef<readonly RunningAction[]>([]);
  const failures = shallowRef<ReadonlyMap<string, ProviderFailure>>(new Map());
  let failureCount = 0;
  const status = shallowRef<Text | null>(null);
  const statusCount = shallowRef(0);
  const vertexForm = useSettingsForm<VertexForm>({
    read: readVertexForm,
    toChanges: toVertexChanges,
    isSent: { projectId: (change, sent) => change === sent, location: (change, sent) => change === sent },
    // A new project or region has Vertex AI and the providers read again, as the settings change (connectAgents()).
    onSaved: () => {
      say(text('settings.providers.projectSavedStatus', { provider: VERTEX_LABEL }));
      onModelsChange();
      return false;
    },
  });

  watch(vertexForm.lastSave, (outcome) => {
    if (outcome && !outcome.isSaved) fail(VERTEX_PROVIDER_ID, outcome.error);
  });

  function say(message: Text | null): void {
    status.value = message;
    statusCount.value += 1;
  }

  function startChange(providerId: string): void {
    const others = new Map(failures.value);
    others.delete(providerId);
    failures.value = others;
    say(null);
  }

  function fail(providerId: string, error: unknown): void {
    failureCount += 1;
    failures.value = new Map(failures.value).set(providerId, { error, count: failureCount });
  }

  function changeSwitching(change: (switches: Map<string, boolean>) => void): void {
    const switches = new Map(switching.value);
    change(switches);
    switching.value = switches;
  }

  async function runAction(
    { id: providerId }: ModelProvider,
    action: ProviderAction,
    change: () => Promise<ModelProviderList>,
    describeOutcome: (list: ModelProviderList) => Text | null,
  ): Promise<void> {
    if (listRunningActions(running.value, providerId).includes(action)) return;
    const started: RunningAction = { providerId, action };
    running.value = [...running.value, started];
    startChange(providerId);
    try {
      say(describeOutcome(await change()));
      onModelsChange();
    } catch (error) {
      fail(providerId, error);
    } finally {
      running.value = running.value.filter((each) => each !== started);
    }
  }

  return {
    vertex,
    vertexReadError,
    providers,
    providersReadError,
    turnedOff: computed(() => savedSettings.value?.disabledProviderIds),
    switching,
    running,
    failures,
    status,
    statusCount,
    vertexProjectId: vertexForm.field('projectId'),
    vertexLocation: vertexForm.field('location'),
    isSavingVertex: vertexForm.isSaving,
    setEnabled: async (providerId, isOn) => {
      if (switching.value.has(providerId)) return;
      startChange(providerId);
      changeSwitching((switches) => switches.set(providerId, isOn));
      try {
        await setProviderEnabled(data, providerId, isOn);
        onModelsChange();
      } catch (error) {
        fail(providerId, error);
      } finally {
        changeSwitching((switches) => switches.delete(providerId));
      }
    },
    logOut: (provider) =>
      runAction(
        provider,
        'disconnect',
        () => logOutOfProvider(data, provider.id),
        (list) => (isDisconnected(list, provider.id) ? text('settings.providers.disconnectedStatus', { provider: provider.label }) : null),
      ),
    pasteKey: (provider) =>
      runAction(
        provider,
        'paste-key',
        () => saveProviderKeyFromClipboard(data, provider.id),
        () => describeConnected(provider),
      ),
    signInToOpenRouter: (provider) =>
      runAction(
        provider,
        'openrouter-sign-in',
        () => signInToOpenRouter(data),
        () => describeConnected(provider),
      ),
    // The main process opens web addresses only. A failure says nothing, as in the old section.
    openKeyPage: (provider) => {
      if (provider.keyPageUrl) void desktop.openExternal(provider.keyPageUrl);
    },
    saveVertex: () => {
      startChange(VERTEX_PROVIDER_ID);
      vertexForm.save();
    },
    endConnection: (provider) => {
      startChange(provider.id);
      say(describeConnected(provider));
    },
    readAgain: () => {
      void readModelProvidersAgain(queryClient);
    },
  };
}

function describeConnected({ label }: ModelProvider): Text {
  return text('settings.providers.connectedStatus', { provider: label });
}
