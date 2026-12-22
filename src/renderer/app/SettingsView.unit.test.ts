import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { type Mock, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { writeSettings } from '#renderer/settings/index.ts';
import type { InvokeApi } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateImportScan } from '#test-support/generators/import-scan.ts';
import { generateMemoryList } from '#test-support/generators/memory.ts';
import { generateModelList } from '#test-support/generators/model-list.ts';
import { generateClaudeSubscription, generateVertexStatus } from '#test-support/generators/model-providers.ts';
import { generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { generateAccounts, generateSettings } from '#test-support/generators/settings.ts';
import { generateUpdateState } from '#test-support/generators/update-state.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { SettingsView } from './index.ts';
import type { ViewShow } from './islands.ts';

// Each section, in the order of the navigation, with its name and what it reads from the main process on each show.
const SECTIONS: Array<{ id: string; name: string; reads: Array<keyof InvokeApi> }> = [
  { id: 'accounts', name: 'Accounts', reads: ['fetchAccounts'] },
  { id: 'providers', name: 'Model providers', reads: ['fetchVertexStatus', 'fetchClaudeSubscription', 'listModelProviders'] },
  { id: 'local-models', name: 'Local models', reads: ['fetchOllamaStatus'] },
  { id: 'connectors', name: 'Connectors', reads: ['listMcpServers', 'listRecommendedConnectors'] },
  { id: 'memories', name: 'Memories', reads: ['listMemories'] },
  { id: 'history', name: 'History', reads: ['listSessionHistory'] },
  { id: 'skills', name: 'Skills', reads: ['listCoreSkills'] },
  { id: 'notifications', name: 'Notifications', reads: [] },
  { id: 'agents', name: 'Language and agents', reads: [] },
  { id: 'appearance', name: 'Appearance', reads: [] },
  { id: 'repository', name: 'Repositories', reads: [] },
  { id: 'import', name: 'Import', reads: ['scanImport'] },
  { id: 'about', name: 'About', reads: ['fetchUpdateState'] },
];
const READS = SECTIONS.flatMap(({ reads }) => reads);

interface DrawnSettings {
  readonly host: HTMLElement;
  // The sections the user picked, as the view reports them.
  readonly picked: string[];
  readonly onModelsChange: Mock<() => void>;
  // Shows Settings again, on the section shown before or on another one.
  readonly show: (sectionId?: string, options?: ViewShow) => Promise<void>;
  readonly pick: (buttonName: string) => Promise<void>;
  // How many times each call was read, those never read left out.
  readonly countReads: () => Record<string, number>;
}

// Mounts Settings as the shell does: it keeps the section the user picks, and gives a new lastShow on each show. Each
// step waits until the sections have read what they show.
async function drawSettings({
  section = 'appearance',
  isNavigationFocused = false,
  language = 'en',
  calls = {},
}: {
  section?: string | null;
  isNavigationFocused?: boolean;
  language?: Language;
  calls?: Partial<InvokeApi>;
} = {}): Promise<DrawnSettings> {
  const devaim = createFakeDevaim({
    fetchAccounts: () => Promise.resolve(generateAccounts()),
    fetchVertexStatus: () => Promise.resolve(generateVertexStatus()),
    fetchClaudeSubscription: () => Promise.resolve(generateClaudeSubscription()),
    listModelProviders: () => Promise.resolve({ providers: [], warning: null }),
    fetchOllamaStatus: () => Promise.resolve({ isInstalled: true, isRunning: true, models: [], pullingModels: [] }),
    listMcpServers: () => Promise.resolve([]),
    listRecommendedConnectors: () => Promise.resolve([]),
    listMemories: () => Promise.resolve(generateMemoryList()),
    listSessionHistory: () => Promise.resolve([]),
    listCoreSkills: () => Promise.resolve([]),
    fetchProjectTypes: () => Promise.resolve(generateProjectTypeLabels()),
    listModels: () => Promise.resolve(generateModelList()),
    scanImport: () => Promise.resolve(generateImportScan()),
    fetchUpdateState: () => Promise.resolve(generateUpdateState()),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  writeSettings(app.data.queryClient, generateSettings());
  const picked: string[] = [];
  const onModelsChange = vi.fn<() => void>();
  let current = section;
  let lastShow = { isNavigationFocused };
  const buildProps = () => ({
    section: current,
    lastShow,
    'onUpdate:section': (sectionId: string) => {
      picked.push(sectionId);
      current = sectionId;
      island.update(buildProps());
    },
    onModelsChange,
  });
  const { host, island } = await app.mountScreen(SettingsView, buildProps());
  const waitForReads = () =>
    vi.waitFor(() => {
      expect(app.data.queryClient.isFetching()).toBe(0);
    });
  await waitForReads();
  return {
    host,
    picked,
    onModelsChange,
    show: async (sectionId, options = { isNavigationFocused: false }) => {
      current = sectionId ?? current;
      lastShow = options;
      island.update(buildProps());
      await nextTick();
      await waitForReads();
    },
    pick: async (name) => {
      await userEvent.click(screen.getByRole('button', { name }));
      await waitForReads();
    },
    countReads: () =>
      Object.fromEntries<number>(
        READS.map((method): [string, number] => [method, devaim[method].mock.calls.length]).filter(([, count]) => count !== 0),
      ),
  };
}

function readCurrentSections(): Array<string | null> {
  return screen.getAllByRole('button', { current: 'page' }).map((button) => button.textContent);
}

describe('SettingsView', () => {
  it('shows its title, the names of its sections in the navigation, and the section the shell gives', async () => {
    await drawSettings({ section: 'appearance', language: 'fr' });

    const navigation = screen.getByRole('navigation', { name: 'Sections des paramètres' });

    expect({
      title: screen.getByRole('heading', { level: 1 }).textContent,
      sections: within(navigation)
        .getAllByRole('button')
        .map((button) => button.textContent),
      current: readCurrentSections(),
      shown: screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
      // Unlike Help, Settings has controls for the keyboard to reach: its content is no stop of its own.
      contentStop: screen.queryByRole('region', { name: 'Apparence' }),
    }).toEqual({
      title: 'Paramètres',
      sections: [
        'Comptes',
        'Fournisseurs de modèles',
        'Modèles locaux',
        'Connecteurs',
        'Mémoires',
        'Historique',
        'Skills',
        'Notifications',
        'Langue et agents',
        'Apparence',
        'Dépôts',
        'Import',
        'À propos',
      ],
      current: ['Apparence'],
      shown: ['Apparence'],
      contentStop: null,
    });
  });

  it.each(SECTIONS)('shows the screen of $name under its name, and reports the section when the user picks it', async ({ id, name }) => {
    const { picked, pick } = await drawSettings({ section: id === 'appearance' ? 'about' : 'appearance' });

    await pick(name);

    expect({ picked, current: readCurrentSections(), shown: screen.getByRole('heading', { level: 2 }).textContent }).toEqual({
      picked: [id],
      current: [name],
      shown: name,
    });
  });

  it.each([
    { section: null, label: 'none yet' },
    { section: 'usage', label: 'one that no longer exists' },
  ])('shows its first section when the shell holds $label', async ({ section }) => {
    const { picked } = await drawSettings({ section });

    expect({ picked, current: readCurrentSections() }).toEqual({ picked: [], current: ['Accounts'] });
  });

  it.each(SECTIONS)(
    'reads what $name shows once each time it shows: first, when Settings shows again, when picked again, and after another section',
    async ({ id, name, reads }) => {
      const { show, pick, countReads } = await drawSettings({ section: id });
      const counts = [countReads()];

      await show();
      counts.push(countReads());
      await pick(name);
      counts.push(countReads());
      await show(id === 'appearance' ? 'notifications' : 'appearance');
      const awayCount = countReads();
      await show(id);
      counts.push(countReads());

      const readTimes = (times: number) => Object.fromEntries(reads.map((method) => [method, times]));
      expect({ counts, awayCount }).toEqual({
        counts: [readTimes(1), readTimes(2), readTimes(3), readTimes(4)],
        awayCount: readTimes(3),
      });
    },
  );

  it('reads only the section shown, not those the user opened before', async () => {
    const { show, pick, countReads } = await drawSettings({ section: 'history' });
    await pick('Memories');

    await show();

    expect(countReads()).toEqual({ listSessionHistory: 1, listMemories: 2 });
  });

  it('tells the shell that the models may have changed each time Model providers shows, and no other section', async () => {
    const { show, pick, onModelsChange } = await drawSettings({ section: 'providers' });
    const counts = [onModelsChange.mock.calls.length];

    await show();
    counts.push(onModelsChange.mock.calls.length);
    for (const { name } of SECTIONS.filter(({ id }) => id !== 'providers')) await pick(name);
    counts.push(onModelsChange.mock.calls.length);

    expect(counts).toEqual([1, 2, 2]);
  });

  it.each([
    { section: 'providers', switchName: 'OpenCode free models' },
    { section: 'local-models', switchName: 'Use Ollama' },
  ])('tells the shell each change of the models that $section reports', async ({ section, switchName }) => {
    const settings = generateSettings();
    const { onModelsChange } = await drawSettings({
      section,
      calls: {
        updateSettings: () => Promise.resolve({ ...settings, areFreeModelsEnabled: true }),
        setProviderEnabled: () => Promise.resolve({ ...settings, disabledProviderIds: ['ollama'] }),
      },
    });
    const modelsSwitch = screen.getByRole('switch', { name: switchName });
    onModelsChange.mockClear();

    await userEvent.click(modelsSwitch);

    await vi.waitFor(() => {
      expect(onModelsChange).toHaveBeenCalledOnce();
    });
  });

  it('shows Accounts from the link of the Claude plan, with the focus on its name in the navigation', async () => {
    const { picked, pick } = await drawSettings({ section: 'providers' });

    await pick('Log out of Claude Code in Accounts');

    expect({
      picked,
      shown: screen.getByRole('heading', { level: 2 }).textContent,
      isFocused: document.activeElement === screen.getByRole('button', { name: 'Accounts', current: 'page' }),
    }).toEqual({ picked: ['accounts'], shown: 'Accounts', isFocused: true });
  });

  it('gives the focus to the name of the section when the shell asks for it, on its first show and on a later one', async () => {
    const { show } = await drawSettings({ section: 'repository', isNavigationFocused: true });
    const first = document.activeElement?.textContent;

    await show('about', { isNavigationFocused: true });
    const other = document.activeElement?.textContent;
    (document.activeElement as HTMLElement).blur();
    await show('about', { isNavigationFocused: true });

    expect({ first, other, same: document.activeElement?.textContent }).toEqual({ first: 'Repositories', other: 'About', same: 'About' });
  });

  it('leaves the focus where it is when the shell does not ask for it', async () => {
    const { show } = await drawSettings({ section: 'about' });
    const first = document.activeElement;
    const focused = screen.getByRole('button', { name: 'Memories' });
    focused.focus();

    await show();
    await show('appearance');

    expect({ first: first === document.body, later: document.activeElement === focused }).toEqual({ first: true, later: true });
  });

  it('has no accessibility violations', async () => {
    const { host } = await drawSettings({ section: 'appearance' });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
