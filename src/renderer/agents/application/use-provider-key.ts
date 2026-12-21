import { useQueryClient } from '@tanstack/vue-query';
import { type Ref, inject, onScopeDispose, shallowRef } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import type { ModelProvider } from '#shared/contract';
import { AGENT_GATEWAY } from './ports.ts';
import { saveProviderKey } from './queries.ts';

export interface ProviderKey {
  readonly apiKey: Ref<string>;
  // Why the last save failed, until the next one starts; null while none failed.
  readonly error: Readonly<Ref<unknown>>;
  // How many saves failed, so that a screen reader says each failure, even in the same words.
  readonly failures: Readonly<Ref<number>>;
  readonly isSaving: Readonly<Ref<boolean>>;
  readonly save: () => Promise<void>;
  readonly openKeyPage: () => void;
}

// The key of a provider, which the user types in a dialog of Settings → Model providers, as the old dialog took it. The
// main process keeps it in the keychain of the system, and refuses a key that cannot be one. onSaved runs once the key
// is saved; the change wrote the providers. A save that ends after the dialog closed changes nothing more.
export function useProviderKey(provider: ModelProvider, { onSaved }: { onSaved: () => void }): ProviderKey {
  const agents = inject(AGENT_GATEWAY);
  const desktop = inject(DESKTOP_GATEWAY);
  if (!agents || !desktop) throw new Error('The agents and desktop gateways are not provided: createRendererApp() provides them.');
  const data = { queryClient: useQueryClient(), agents };
  const apiKey = shallowRef('');
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);
  const isSaving = shallowRef(false);
  let isClosed = false;

  onScopeDispose(() => {
    isClosed = true;
  });

  // Read through a function: TypeScript would keep what it learnt of the flag before an await.
  const isGone = () => isClosed;

  return {
    apiKey,
    error,
    failures,
    isSaving,
    save: async () => {
      if (isSaving.value) return;
      isSaving.value = true;
      error.value = null;
      try {
        await saveProviderKey(data, provider.id, apiKey.value);
        if (!isGone()) onSaved();
      } catch (failure) {
        if (isGone()) return;
        error.value = failure;
        failures.value += 1;
      } finally {
        isSaving.value = false;
      }
    },
    // The main process opens web pages only. A failure says nothing, as in the old dialog.
    openKeyPage: () => {
      if (provider.keyPageUrl) void desktop.openExternal(provider.keyPageUrl);
    },
  };
}
