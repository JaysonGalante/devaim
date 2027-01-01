import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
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
import SettingsView from './SettingsView.vue';
import type { ViewShow } from './selection.ts';

// Each section, with its sidebar group name, optional in-page tab name, heading, and what it reads from the main process on each show.
const SECTIONS: Array<{ id: string; group: string; tab?: string; name: string; reads: Array<keyof InvokeApi> }> = [
  {
    id: 'providers',
    group: 'Models',
    tab: 'Model providers',
    name: 'Model providers',
    reads: ['fetchVertexStatus', 'fetchClaudeSubscription', 'listModelProviders'],
  },
  { id: 'local-models', group: 'Models', tab: 'Local models', name: 'Local models', reads: ['fetchOllamaStatus'] },
  { id: 'agents', group: 'Agent', tab: 'Language and agents', name: 'Language and agents', reads: [] },
  { id: 'connectors', group: 'Agent', tab: 'Connectors', name: 'Connectors', reads: ['listMcpServers', 'listRecommendedConnectors'] },
  { id: 'skills', group: 'Agent', tab: 'Skills', name: 'Skills', reads: ['listCoreSkills'] },
  { id: 'memories', group: 'Agent', tab: 'Memories', name: 'Memories', reads: ['listMemories'] },
  { id: 'history', group: 'Agent', tab: 'History', name: 'History', reads: ['listSessionHistory'] },
  { id: 'repository', group: 'Repositories', name: 'Repositories', reads: [] },
  { id: 'accounts', group: 'Accounts & Import', tab: 'Accounts', name: 'Accounts', reads: ['fetchAccounts'] },
  { id: 'import', group: 'Accounts & Import', tab: 'Import', name: 'Import', reads: ['scanImport'] },
  { id: 'appearance', group: 'Appearance', name: 'Appearance', reads: [] },
  { id: 'notifications', group: 'Notifications', name: 'Notifications', reads: [] },
  { id: 'about', group: 'About', name: 'About', reads: ['fetchUpdateState'] },
];
const READS = SECTIONS.flatMap(({ reads }) => reads);

interface DrawnSettings {
  readonly host: HTMLElement;
  // The sections the user picked, as the view reports them.
  readonly picked: string[];
  // Shows Settings again, on the section shown before or on another one.
  readonly show: (sectionId?: string, options?: ViewShow) => Promise<void>;
  readonly pick: (buttonName: string) => Promise<void>;
  readonly pickSection: (section: { group: string; tab?: string }) => Promise<void>;
  // How many times OpenCode was asked to list the models on a server that has just started.
  readonly countModelRefreshes: () => number;
  // How many times each call was read, those never read left out.
  readonly countReads: () => Record<string, number>;
}

// Mounts Settings as the shell does: it keeps the section the user picks, and gives a new lastShow on each show. Each
// step waits until the sections have read what they show.
async function drawSettings({
  section = 'appearance',
  takesFocus = false,
  language = 'en',
  calls = {},
}: {
  section?: string | null;
  takesFocus?: boolean;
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
    listQuickPrompts: () => Promise.resolve([]),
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
  let current = section;
  let lastShow = { takesFocus };
  const buildProps = () => ({
    section: current,
    lastShow,
    'onUpdate:section': (sectionId: string) => {
      picked.push(sectionId);
      current = sectionId;
      lastShow = { takesFocus: false };
      mounted.update(buildProps());
    },
  });
  const { host, mounted } = await app.mountScreen(SettingsView, buildProps());
  const waitForReads = () =>
    vi.waitFor(() => {
      expect(app.data.queryClient.isFetching()).toBe(0);
    });
  await waitForReads();
  return {
    host,
    picked,
    show: async (sectionId, options = { takesFocus: false }) => {
      current = sectionId ?? current;
      lastShow = options;
      mounted.update(buildProps());
      await nextTick();
      await waitForReads();
    },
    pick: async (name) => {
      await userEvent.click(screen.getByRole('button', { name }));
      await waitForReads();
    },
    pickSection: async ({ group, tab }) => {
      const navigation = screen.getByRole('navigation');
      const groupButton = within(navigation).getByRole('button', { name: group });
      if (groupButton.getAttribute('aria-current') !== 'page' || !tab) {
        await userEvent.click(groupButton);
        await waitForReads();
      }
      if (tab) {
        const visibleTab = screen.getAllByRole('tab', { name: tab }).find((element) => !element.closest('[hidden]'));
        if (!visibleTab) throw new Error(`Tab ${tab} is not visible.`);
        await userEvent.click(visibleTab);
        await waitForReads();
      }
    },
    countModelRefreshes: () => devaim.listModels.mock.calls.filter(([isRefresh]) => isRefresh).length,
    countReads: () =>
      Object.fromEntries<number>(
        READS.map((method): [string, number] => [method, devaim[method].mock.calls.length]).filter(([, count]) => count !== 0),
      ),
  };
}

function readAccessibleName(button: HTMLElement): string | null {
  return button.getAttribute('aria-label') ?? button.textContent;
}

function readCurrentSections(): Array<string | null> {
  return screen.getAllByRole('button', { current: 'page' }).map(readAccessibleName);
}

function readVisibleHeadings(): Array<string | null> {
  return screen
    .getAllByRole('heading', { level: 2 })
    .filter((heading) => !heading.closest('[hidden]'))
    .map((heading) => heading.textContent);
}

describe('SettingsView', () => {
  it('shows its title, the 7 consolidated groups in the navigation, and the section the shell gives', async () => {
    await drawSettings({ section: 'appearance', language: 'fr' });

    const navigation = screen.getByRole('navigation', { name: 'Sections des paramètres' });

    expect({
      title: screen.getByRole('heading', { level: 1 }).textContent,
      sections: within(navigation).getAllByRole('button').map(readAccessibleName),
      current: readCurrentSections(),
      shown: readVisibleHeadings(),
      parts: screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
      // Unlike Help, Settings has controls for the keyboard to reach: its content is no stop of its own.
      contentStop: screen.queryByRole('region', { name: 'Apparence' }),
    }).toEqual({
      title: 'Paramètres',
      sections: ['Modèles', 'Agent', 'Dépôts', 'Comptes et import', 'Apparence', 'Notifications', 'À propos'],
      current: ['Apparence'],
      shown: ['Apparence'],
      parts: ['Thèmes du code'],
      contentStop: null,
    });
  });

  it.each(SECTIONS)('shows the screen of $name under $group, and reports the section when the user picks it', async (section) => {
    const { picked, pickSection } = await drawSettings({ section: section.id === 'appearance' ? 'about' : 'appearance' });

    await pickSection(section);

    expect({ picked: picked.at(-1), current: readCurrentSections(), shown: readVisibleHeadings() }).toEqual({
      picked: section.id,
      current: [section.group],
      shown: section.id === 'history' ? ['Quick prompts', section.name] : [section.name],
    });
  });

  it.each([
    { section: null, label: 'none yet' },
    { section: 'usage', label: 'one that no longer exists' },
  ])('shows its first section (Models → Model providers) when the shell holds $label', async ({ section }) => {
    const { picked } = await drawSettings({ section });

    expect({ picked, current: readCurrentSections(), shown: readVisibleHeadings() }).toEqual({
      picked: [],
      current: ['Models'],
      shown: ['Model providers'],
    });
  });

  it.each(SECTIONS)(
    'reads what $name shows once each time it shows: first, when Settings shows again, when picked again, and after another section',
    async ({ id, group, reads }) => {
      const { show, pick, countReads } = await drawSettings({ section: id });
      const counts = [countReads()];

      await show();
      counts.push(countReads());
      await pick(group);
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

  it('reads only the sub-tab shown, once on switching back and once on re-clicking the active tab', async () => {
    const { show, pickSection, countReads } = await drawSettings({ section: 'history' });
    await pickSection({ group: 'Agent', tab: 'Memories' });
    await pickSection({ group: 'Agent', tab: 'History' });
    const afterSwitchBack = countReads();
    await pickSection({ group: 'Agent', tab: 'History' });
    const afterReclick = countReads();

    await show();

    expect({ afterSwitchBack, afterReclick, afterShow: countReads() }).toEqual({
      afterSwitchBack: { listSessionHistory: 2, listMemories: 1 },
      afterReclick: { listSessionHistory: 3, listMemories: 1 },
      afterShow: { listSessionHistory: 4, listMemories: 1 },
    });
  });

  it('remembers the last sub-tab of a group when leaving and returning to that group', async () => {
    const { pick } = await drawSettings({ section: 'local-models' });

    await pick('Appearance');
    await pick('Models');

    expect({ current: readCurrentSections(), shown: readVisibleHeadings() }).toEqual({
      current: ['Models'],
      shown: ['Local models'],
    });
  });

  it('has OpenCode list the models again each time Model providers shows, and no other section', async () => {
    const { show, pickSection, countModelRefreshes } = await drawSettings({ section: 'providers' });
    const counts = [countModelRefreshes()];

    await show();
    counts.push(countModelRefreshes());
    for (const section of SECTIONS.filter(({ id }) => id !== 'providers')) await pickSection(section);
    counts.push(countModelRefreshes());

    expect(counts).toEqual([1, 2, 2]);
  });

  it('shows Accounts from the link of Claude Code (via OpenCode), even after Import was open, with focus on Accounts & Import', async () => {
    const { picked, pick, pickSection } = await drawSettings({ section: 'import' });
    await pickSection({ group: 'Models', tab: 'Model providers' });

    await pick('Log out of Claude Code in Accounts');

    expect({
      picked: picked.at(-1),
      shown: readVisibleHeadings(),
      isFocused: document.activeElement === screen.getByRole('button', { name: 'Accounts & Import', current: 'page' }),
    }).toEqual({ picked: 'accounts', shown: ['Accounts'], isFocused: true });
  });

  it('gives the focus to the sidebar group when the shell asks for it, on its first show and on a later one', async () => {
    const { show } = await drawSettings({ section: 'repository', takesFocus: true });
    const first = readAccessibleName(document.activeElement as HTMLElement);

    await show('about', { takesFocus: true });
    const other = readAccessibleName(document.activeElement as HTMLElement);
    (document.activeElement as HTMLElement).blur();
    await show('about', { takesFocus: true });

    expect({ first, other, same: readAccessibleName(document.activeElement as HTMLElement) }).toEqual({
      first: 'Repositories',
      other: 'About',
      same: 'About',
    });
  });

  it('leaves the focus where it is when the shell does not ask for it', async () => {
    const { show } = await drawSettings({ section: 'about' });
    const first = document.activeElement;
    const focused = screen.getByRole('button', { name: 'Agent' });
    focused.focus();

    await show();
    await show('appearance');

    expect({ first: first === document.body, later: document.activeElement === focused }).toEqual({ first: true, later: true });
  });

  it('has no accessibility violations on a tabbed group', async () => {
    const { host } = await drawSettings({ section: 'agents' });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
