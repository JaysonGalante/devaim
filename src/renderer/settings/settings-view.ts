import {
  LanguageAndAgentsView,
  LocalModelsView,
  ModelProvidersView,
  SessionHistoryView,
  readModelProvidersAgain,
  readOllamaStatusAgain,
  readSessionHistoryAgain,
} from '#renderer/agents/index.ts';
import { MemoriesView, readMemoriesAgain } from '#renderer/memories/index.ts';
import { ImportView, readImportScanAgain } from '#renderer/migration/index.ts';
import { AccountsView, AppearanceView, NotificationsView, RepositoriesView, readAccountsAgain } from '#renderer/settings/index.ts';
import { buildViewHeader } from '#renderer/shared/dom.ts';
import { createIslandPanel } from '#renderer/shared/island-panel.ts';
import { fetchModels } from '#renderer/shared/model-catalog.ts';
import { type View, createSectionedView } from '#renderer/shared/sectioned-view.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import { SkillsView, readCoreSkillsAgain } from '#renderer/skills/index.ts';
import { AboutView, readUpdateStateAgain } from '#renderer/updates/index.ts';
import type { ModelProvider } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { createConnectorsSection } from './connectors-section.ts';
import { openApiKeyModal, openProviderSignInModal } from './provider-sign-in-modal.ts';

export function createSettingsView(): View {
  const view = createSectionedView({
    header: buildViewHeader({ title: text('common.settings') }),
    navLabel: text('settings.view.navLabel'),
    storageKey: 'settingsSection',
    sections: [
      {
        id: 'accounts',
        label: text('settings.accounts.title'),
        create: () => createIslandPanel(AccountsView, {}, { onShow: readAccountsWhenShown }),
      },
      {
        id: 'providers',
        label: text('settings.providers.title'),
        create: () =>
          createIslandPanel(
            ModelProvidersView,
            { onModelsChange: listModelsAgain, onOpenAccounts: openAccounts, openSignInDialog, openKeyDialog },
            { onShow: readModelProvidersWhenShown },
          ),
      },
      {
        id: 'local-models',
        label: text('settings.localModels.title'),
        create: () => createIslandPanel(LocalModelsView, { onModelsChange: listModelsAgain }, { onShow: readOllamaWhenShown }),
      },
      { id: 'connectors', label: text('common.connectors'), create: createConnectorsSection },
      {
        id: 'memories',
        label: text('settings.memories.title'),
        create: () => createIslandPanel(MemoriesView, {}, { onShow: readMemoriesWhenShown }),
      },
      {
        id: 'history',
        label: text('settings.history.title'),
        create: () => createIslandPanel(SessionHistoryView, {}, { onShow: readSessionsWhenShown }),
      },
      {
        id: 'skills',
        label: text('settings.skills.title'),
        create: () => createIslandPanel(SkillsView, {}, { onShow: readSkillsWhenShown }),
      },
      { id: 'notifications', label: text('common.notifications'), create: () => createIslandPanel(NotificationsView, {}) },
      { id: 'agents', label: text('settings.agents.title'), create: () => createIslandPanel(LanguageAndAgentsView, {}) },
      { id: 'appearance', label: text('settings.appearance.title'), create: () => createIslandPanel(AppearanceView, {}) },
      { id: 'repository', label: text('settings.repositories.title'), create: () => createIslandPanel(RepositoriesView, {}) },
      {
        id: 'import',
        label: text('settings.import.title'),
        create: () => createIslandPanel(ImportView, {}, { onShow: scanClaudeCodeWhenShown }),
      },
      {
        id: 'about',
        label: text('settings.about.title'),
        create: () => createIslandPanel(AboutView, {}, { onShow: readUpdatesWhenShown }),
      },
    ],
  });
  return view;

  // The link of the Claude plan card shows Settings → Accounts, with the focus on its name in the navigation.
  function openAccounts(): void {
    view.show('accounts');
    view.element.querySelector<HTMLElement>('.settings-nav-item.is-selected')?.focus();
  }
}

// Settings → Model providers reads Vertex AI, the Claude plan and the providers again each time it is shown, as the old
// section did: the Google sign-in, Claude Code and the sign-ins of OpenCode change outside devaim. It also has the
// screens of the old window list the models again, as the old section did. On the first show, the island reads them as
// it mounts, as History does.
function readModelProvidersWhenShown(): void {
  const { queryClient } = windowData();
  void readModelProvidersAgain(queryClient);
  listModelsAgain();
}

// The dialogs of Settings → Model providers, which sign in to a provider or take its key, are still those of the old
// window: each answers whether the provider was connected, and writes the providers it changed.
async function openSignInDialog(provider: ModelProvider): Promise<boolean> {
  return (await openProviderSignInModal(provider)) === true;
}

async function openKeyDialog(provider: ModelProvider): Promise<boolean> {
  return (await openApiKeyModal(provider)) !== null;
}

// Accounts reads the accounts again each time it is shown, as the old section did: the tools and the services they are
// for change outside devaim. On the first show, the island reads them as it mounts, as History does.
function readAccountsWhenShown(): void {
  const { queryClient } = windowData();
  void readAccountsAgain(queryClient);
}

// Local models reads the status of Ollama again each time it is shown, as the old section did: Ollama starts, stops and
// gets models outside devaim. On the first show, the island reads it as it mounts, as History does.
function readOllamaWhenShown(): void {
  const { queryClient } = windowData();
  void readOllamaStatusAgain(queryClient);
}

// The screens of the old window that list the models apart from the cache, the model pickers of the new-project dialog,
// the workspace and the task dialog, and the scheduled tasks, which warn when the model of a task is turned off or
// missing: a download done, a deletion or the switch of Ollama in Local models has them list the models again, as the
// old section did, until they move to Vue.
function listModelsAgain(): void {
  fetchModels({ refresh: true }).catch(() => {});
}

// Memories reads the memories again each time it is shown, as the old section did: the agents write them outside
// devaim. On the first show, the island reads them as it mounts, as History does.
function readMemoriesWhenShown(): void {
  const { queryClient } = windowData();
  void readMemoriesAgain(queryClient);
}

// The History reads the sessions again each time it is shown, as the old section did. On the first show, the island
// draws on the next tick: this marks a key no screen reads yet, and the History reads it once as it mounts.
function readSessionsWhenShown(): void {
  const { queryClient } = windowData();
  void readSessionHistoryAgain(queryClient);
}

// Skills reads the core skills again each time it is shown, as the old section did: the skills of a repository and of
// a plugin change outside devaim. On the first show, the island reads them as it mounts, as History does.
function readSkillsWhenShown(): void {
  const { queryClient } = windowData();
  void readCoreSkillsAgain(queryClient);
}

// The Import scans Claude Code again each time it is shown, as the old section did, the first show as History does.
function scanClaudeCodeWhenShown(): void {
  const { queryClient } = windowData();
  void readImportScanAgain(queryClient);
}

// About reads the state of the updates again each time it is shown, so that "Checked 2 hours ago" counts from the show.
// On the first show, the island reads it as it mounts, as History does.
function readUpdatesWhenShown(): void {
  const { queryClient } = windowData();
  void readUpdateStateAgain(queryClient);
}
