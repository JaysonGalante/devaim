import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { ConnectorSummary, InvokeApi, Project, ProjectChanges } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateConnector } from '#test-support/generators/connectors.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { ProjectConnectorsView } from '../../index.ts';

const GITHUB = generateConnector({ id: 'cli:gh', name: 'GitHub CLI', description: 'domain.connectors.gh.description' });
const SENTRY = generateConnector({
  id: 'mcp:opencode:sentry',
  kind: 'mcp',
  name: 'sentry',
  origin: 'domain.connectors.fromOpencodeConfig',
  description: 'domain.connectors.mcpServer',
});
const CURL = generateConnector({ id: 'cli:curl', name: 'curl' });
const CONNECTORS = [GITHUB, SENTRY, CURL];

let scrollIntoView = vi.fn();

beforeEach(() => {
  scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
});

async function showConnectors({
  connectors = CONNECTORS,
  disabledConnectors = [],
  calls = {},
  language = 'en',
}: { connectors?: ConnectorSummary[]; disabledConnectors?: string[]; calls?: Partial<InvokeApi>; language?: Language } = {}) {
  let project = generateProject({ disabledConnectors });
  const save = (_projectId: string, changes: ProjectChanges) => {
    project = { ...project, ...changes };
    return Promise.resolve(project);
  };
  const devaim = createFakeDevaim({ listConnectors: () => Promise.resolve(connectors), updateProject: save, ...calls });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [generateProject({ disabledConnectors: ['cli:curl'] }), project]);
  const onChange = vi.fn();
  const { host, mounted } = await app.mountScreen(ProjectConnectorsView, { projectId: project.id, isShown: true, onChange });
  await settle();
  return {
    host,
    devaim,
    project,
    save,
    onChange,
    // The project moves, and its tab opens again.
    openAgain: async () => {
      mounted.unmount();
      await settle();
      await app.mountScreen(ProjectConnectorsView, { projectId: project.id, isShown: true, onChange });
      await settle();
    },
    // The user goes to another tab, then comes back.
    showAgain: async () => {
      mounted.update({ projectId: project.id, isShown: false, onChange });
      await settle();
      mounted.update({ projectId: project.id, isShown: true, onChange });
      await settle();
    },
  };
}

// Lets what was answered reach the screen.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();
}

const findSwitch = (name: string) => screen.getByRole<HTMLInputElement>('switch', { name });
const listOn = () => screen.queryAllByRole<HTMLInputElement>('switch').flatMap((toggle) => (toggle.checked ? [nameOf(toggle)] : []));
const nameOf = (toggle: HTMLInputElement) => toggle.labels?.[0]?.querySelector('.connector-name')?.textContent;
const listSaved = (devaim: { updateProject: { mock: { calls: Parameters<InvokeApi['updateProject']>[] } } }) =>
  devaim.updateProject.mock.calls.map(([, { disabledConnectors }]) => disabledConnectors);

async function turn(name: string): Promise<void> {
  await userEvent.click(findSwitch(name));
  await settle();
}

describe('the connectors of a project', () => {
  it('show their kind, what they are and where they come from, in the window language, in the look of the old window', async () => {
    const { host } = await showConnectors({ connectors: [SENTRY], language: 'fr' });

    const { id } = findSwitch('sentry');
    const expected = document.createElement('div');
    expected.innerHTML =
      '<section class="card"><div class="card-header"><h2 class="card-title">Connecteurs</h2></div>' +
      "<p class=\"muted\">Désactivez ce que l'agent ne doit pas utiliser. Les changements s'appliquent au redémarrage de l'agent.</p>" +
      '<p class="form-error" role="alert" hidden></p><p class="form-error" role="alert" hidden></p>' +
      '<ul class="connector-list"><li><div class="connector"><span class="pill kind-mcp">MCP</span>' +
      `<label class="connector-text" for="${id}"><span class="connector-name">sentry</span>` +
      `<span id="${id}-hint" class="muted" aria-hidden="true">Serveur MCP · Configuration OpenCode</span></label>` +
      `<input id="${id}" class="switch" type="checkbox" role="switch" aria-describedby="${id}-hint"></div></li></ul></section>`;
    expect(describeMarkup(host)).toEqual(describeMarkup(expected));
  });

  it.each([
    { state: 'read', calls: {} },
    { state: 'that cannot be read', calls: { listConnectors: () => Promise.reject(new Error('OpenCode is gone')) } },
  ])('have no accessibility violation: $state', async ({ calls }) => {
    const { host } = await showConnectors({ calls });

    expect(await listAxeViolations(host)).toEqual([]);
  });

  it.each([
    { state: 'while they are looked for', listConnectors: () => new Promise<never>(() => undefined), expected: 'Looking for connectors…' },
    { state: 'when there is none', listConnectors: () => Promise.resolve([]), expected: 'No MCP server or command-line tool found.' },
  ])('say so $state', async ({ listConnectors, expected }) => {
    await showConnectors({ calls: { listConnectors } });

    expect([screen.getAllByText(/connectors…|No MCP server/).map((line) => line.textContent), screen.queryByRole('list')]).toEqual([
      [expected],
      null,
    ]);
  });

  it('are off when their project turned them off, whatever they were as they were listed', async () => {
    await showConnectors({ disabledConnectors: ['cli:gh'], connectors: [GITHUB, SENTRY, { ...CURL, enabled: false }] });

    expect(listOn()).toEqual(['sentry', 'curl']);
  });

  it('are saved at once, keep those that are not listed now, and are not listed again', async () => {
    const { devaim, project, onChange } = await showConnectors({ disabledConnectors: ['mcp:opencode:gone'] });
    const seen = [];

    for (const name of ['GitHub CLI', 'sentry', 'GitHub CLI']) {
      await turn(name);
      seen.push(listOn());
    }

    expect({ seen, saved: listSaved(devaim), changes: onChange.mock.calls.length, reads: devaim.listConnectors.mock.calls }).toEqual({
      seen: [['sentry', 'curl'], ['curl'], ['GitHub CLI', 'curl']],
      saved: [
        ['mcp:opencode:gone', 'cli:gh'],
        ['mcp:opencode:gone', 'cli:gh', 'mcp:opencode:sentry'],
        ['mcp:opencode:gone', 'mcp:opencode:sentry'],
      ],
      changes: 3,
      reads: [[project.id]],
    });
  });

  it('are both saved when the user turns off a second one before the first is saved', async () => {
    const saves = answerWhenTold<Parameters<InvokeApi['updateProject']>, Project>();
    const { devaim, project, onChange } = await showConnectors({ calls: { updateProject: saves.call } });

    await turn('GitHub CLI');
    await turn('curl');
    const whileSaved = { on: listOn(), changes: onChange.mock.calls.length };
    saves.answers[0]?.resolve({ ...project, disabledConnectors: ['cli:gh'] });
    saves.answers[1]?.resolve({ ...project, disabledConnectors: ['cli:gh', 'cli:curl'] });
    await settle();

    expect({ whileSaved, saved: listSaved(devaim), on: listOn() }).toEqual({
      whileSaved: { on: ['sentry'], changes: 0 },
      saved: [['cli:gh'], ['cli:gh', 'cli:curl']],
      on: ['sentry'],
    });
  });

  it('go back to what is saved when a change fails, and say why in view until the next change', async () => {
    const save = vi.fn<InvokeApi['updateProject']>().mockRejectedValueOnce(new Error('Disk full'));
    const { devaim, onChange, save: saveInProject } = await showConnectors({ calls: { updateProject: save } });
    save.mockImplementation(saveInProject);

    await turn('sentry');
    const onceFailed = {
      on: listOn(),
      alert: screen.getByRole('alert').textContent,
      isInView: scrollIntoView.mock.contexts.at(-1) === screen.getByRole('alert'),
      changes: onChange.mock.calls.length,
    };
    await turn('sentry');

    expect({ onceFailed, on: listOn(), alert: screen.queryByRole('alert'), saved: listSaved(devaim) }).toEqual({
      onceFailed: { on: ['GitHub CLI', 'sentry', 'curl'], alert: 'Disk full', isInView: true, changes: 0 },
      on: ['GitHub CLI', 'curl'],
      alert: null,
      saved: [['mcp:opencode:sentry'], ['mcp:opencode:sentry']],
    });
  });

  it('are listed again each time the tab shows, and keep the focus, the switches and the reason when that fails', async () => {
    const listConnectors = vi
      .fn<InvokeApi['listConnectors']>()
      .mockResolvedValueOnce(CONNECTORS)
      .mockRejectedValueOnce(new Error('OpenCode is gone'))
      .mockResolvedValue([CURL, GITHUB]);
    const { showAgain } = await showConnectors({ calls: { listConnectors } });
    findSwitch('GitHub CLI').focus();

    await showAgain();
    const onceFailed = { on: listOn(), alert: screen.getByRole('alert').textContent, scrolls: scrollIntoView.mock.calls.length };
    await showAgain();

    expect({
      onceFailed,
      on: listOn(),
      alert: screen.queryByRole('alert'),
      focused: nameOf(document.activeElement as HTMLInputElement),
    }).toEqual({
      onceFailed: { on: ['GitHub CLI', 'sentry', 'curl'], alert: 'OpenCode is gone', scrolls: 0 },
      on: ['curl', 'GitHub CLI'],
      alert: null,
      focused: 'GitHub CLI',
    });
  });

  it('are looked for afresh when the tab opens again, as after a move of the project', async () => {
    const listConnectors = vi
      .fn<InvokeApi['listConnectors']>()
      .mockResolvedValueOnce(CONNECTORS)
      .mockReturnValue(new Promise(() => undefined));
    const { openAgain } = await showConnectors({ calls: { listConnectors } });

    await openAgain();

    expect([screen.queryByText('Looking for connectors…') !== null, screen.queryByRole('list')]).toEqual([true, null]);
  });

  it('say why they cannot be listed at first, and nothing else', async () => {
    await showConnectors({ calls: { listConnectors: () => Promise.reject(new Error('OpenCode is gone')) } });

    expect([screen.getByRole('alert').textContent, screen.queryByText('Looking for connectors…'), screen.queryByRole('list')]).toEqual([
      'OpenCode is gone',
      null,
      null,
    ]);
  });

  it('say the reason again when a second read fails in the same words', async () => {
    const { showAgain } = await showConnectors({ calls: { listConnectors: () => Promise.reject(new Error('OpenCode is gone')) } });
    const first = screen.getByRole('alert');

    await showAgain();

    expect([screen.getByRole('alert').textContent, screen.getByRole('alert') === first]).toEqual(['OpenCode is gone', false]);
  });
});
