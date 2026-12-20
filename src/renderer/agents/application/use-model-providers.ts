import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, type WritableComputedRef, computed, inject, shallowRef, watch } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { SETTINGS_GATEWAY, settingsQuery, useSettingsForm } from '#renderer/settings/index.ts';
import type { ModelProvider, ModelProviderList, VertexStatus } from '#shared/contract';
import {
  type AreaErrors,
  type AreaFailures,
  type ProviderArea,
  type VertexForm,
  findProviderArea,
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
  readonly errors: Readonly<Ref<AreaErrors>>;
  readonly failures: Readonly<Ref<AreaFailures>>;
  readonly isSigningInToOpenRouter: Readonly<Ref<boolean>>;
  // The fields of the form of Vertex AI: what the settings hold, until the user types, then the typing until a save.
  readonly vertexProjectId: WritableComputedRef<string | undefined>;
  readonly vertexLocation: WritableComputedRef<string | undefined>;
  readonly isSavingVertex: Readonly<Ref<boolean>>;
  // Ignored while the switch of the same provider saves. Its area says why a change failed.
  readonly setEnabled: (providerId: string, isOn: boolean) => Promise<void>;
  readonly logOut: (providerId: string) => Promise<void>;
  readonly pasteKey: (providerId: string) => Promise<void>;
  readonly signInToOpenRouter: () => Promise<void>;
  readonly openKeyPage: (provider: ModelProvider) => void;
  readonly saveVertex: () => void;
  // Once the user signed in to a provider elsewhere, such as in a dialog, the reason of the last failure goes.
  readonly forgetOthersError: () => void;
  readonly readAgain: () => void;
}

// Vertex AI and the model providers of Settings → Model providers, which the settings view reads again each time it
// shows the section, and the changes the user makes there, as the old section made them: the switch of each provider
// followed on its own, and the reason of a failure said in the area of its change. Under the card of Vertex AI, for its
// switch and its form; under the card of the Claude plan, for its switch; above the other providers, for their
// switches, their sign-ins, their keys and their disconnections. A change that fails reads its data again, the rule of
// every screen. onModelsChange runs once a change changed the models, such as to tell the screens of the old window,
// which list the models apart from the cache.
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
  const errors = shallowRef<AreaErrors>({ vertex: null, claude: null, others: null });
  const failures = shallowRef<AreaFailures>({ vertex: 0, claude: 0, others: 0 });
  const isSigningInToOpenRouter = shallowRef(false);
  const vertexForm = useSettingsForm<VertexForm>({
    read: readVertexForm,
    toChanges: toVertexChanges,
    isSent: { projectId: (change, sent) => change === sent, location: (change, sent) => change === sent },
    // A new project or region has Vertex AI and the providers read again, as the settings change (connectAgents()).
    onSaved: () => {
      onModelsChange();
      return false;
    },
  });

  watch(vertexForm.lastSave, (outcome) => {
    if (outcome && !outcome.isSaved) fail('vertex', outcome.error);
  });

  function forget(area: ProviderArea): void {
    if (errors.value[area] !== null) errors.value = { ...errors.value, [area]: null };
  }

  function fail(area: ProviderArea, error: unknown): void {
    errors.value = { ...errors.value, [area]: error };
    failures.value = { ...failures.value, [area]: failures.value[area] + 1 };
  }

  function changeSwitching(change: (switches: Map<string, boolean>) => void): void {
    const switches = new Map(switching.value);
    change(switches);
    switching.value = switches;
  }

  async function changeOthers(change: () => Promise<ModelProviderList>): Promise<void> {
    forget('others');
    try {
      await change();
      onModelsChange();
    } catch (error) {
      fail('others', error);
    }
  }

  return {
    vertex,
    vertexReadError,
    providers,
    providersReadError,
    turnedOff: computed(() => savedSettings.value?.disabledProviderIds),
    switching,
    errors,
    failures,
    isSigningInToOpenRouter,
    vertexProjectId: vertexForm.field('projectId'),
    vertexLocation: vertexForm.field('location'),
    isSavingVertex: vertexForm.isSaving,
    setEnabled: async (providerId, isOn) => {
      if (switching.value.has(providerId)) return;
      const area = findProviderArea(providerId);
      forget(area);
      changeSwitching((switches) => switches.set(providerId, isOn));
      try {
        await setProviderEnabled(data, providerId, isOn);
        onModelsChange();
      } catch (error) {
        fail(area, error);
      } finally {
        changeSwitching((switches) => switches.delete(providerId));
      }
    },
    logOut: (providerId) => changeOthers(() => logOutOfProvider(data, providerId)),
    pasteKey: (providerId) => changeOthers(() => saveProviderKeyFromClipboard(data, providerId)),
    signInToOpenRouter: async () => {
      if (isSigningInToOpenRouter.value) return;
      isSigningInToOpenRouter.value = true;
      try {
        await changeOthers(() => signInToOpenRouter(data));
      } finally {
        isSigningInToOpenRouter.value = false;
      }
    },
    // The main process opens web addresses only. A failure says nothing, as in the old section.
    openKeyPage: (provider) => {
      if (provider.keyPageUrl) void desktop.openExternal(provider.keyPageUrl);
    },
    saveVertex: () => {
      forget('vertex');
      vertexForm.save();
    },
    forgetOthersError: () => {
      forget('others');
    },
    readAgain: () => {
      void readModelProvidersAgain(queryClient);
    },
  };
}
