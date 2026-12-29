import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { InvokeApi } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateConnector } from '#test-support/generators/connectors.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { InvestigationDashboardView } from '../index.ts';

const FILE_NAME = 'investigation-status.json';
const COUNT = {
  id: 'count',
  title: 'Count the users of the month',
  summary: 'Add them before the check.',
  effort: 's',
  risk: 'low',
  details: '## Files\n\nSee [the limit](https://example.com/limit).',
};
const BATCH = { id: 'batch', title: 'Check each batch', summary: 'Stop at the first one.', effort: 'M', risk: 'high' };
const LAST = { id: 'last', title: 'Raise the limit' };
const STATUS = {
  confidence: 60,
  confidenceReason: 'The code shows it.',
  rootCause: 'The import counts one batch only.',
  fixes: [COUNT, BATCH, LAST],
};
const REMOVED = 'The agent removed this fix. Pick another one.';

let scrollIntoView = vi.fn();

beforeEach(() => {
  scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
});

async function openDashboard({
  status = STATUS,
  chosenFixId = null,
  calls = {},
  language = 'en',
}: { status?: object | null; chosenFixId?: string | null; calls?: Partial<InvokeApi>; language?: Language } = {}) {
  let project = generateProject({ type: 'bug', chosenFixId });
  const devaim = createFakeDevaim({
    readDevaimFile: () => Promise.resolve(status && JSON.stringify(status)),
    listConnectors: () => Promise.resolve([generateConnector({ name: 'GitHub CLI' })]),
    sendToAgent: () => Promise.resolve(),
    updateProject: (_projectId, changes) => {
      project = { ...project, ...changes };
      return Promise.resolve(project);
    },
    openExternal: () => Promise.resolve(),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [generateProject({ chosenFixId: 'batch' }), project]);
  const { host, mounted } = await app.mountScreen(InvestigationDashboardView, {
    projectId: project.id,
    isShown: true,
  });
  await settle();
  const writeFile = async (content: string | null) => {
    devaim.emit('devaimFileChanged', { projectId: project.id, fileName: FILE_NAME, content });
    await settle();
  };
  return {
    host,
    devaim,
    project,
    writeFile,
    write: (changes: object) => writeFile(JSON.stringify({ ...STATUS, ...changes })),
    // The user goes to another tab, then comes back.
    showAgain: async () => {
      for (const isShown of [false, true]) {
        mounted.update({ projectId: project.id, isShown });
        await settle();
      }
    },
  };
}

// Lets what was answered reach the screen.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();
}

const findFix = (title: string) => {
  const card = screen.getByRole('heading', { level: 3, name: title }).closest('article');
  if (!card) throw new Error(`There is no fix ${title}.`);
  return within(card);
};
const listFixes = () => screen.queryAllByRole('heading', { level: 3 }).map((title) => title.textContent);
const findButton = (name: string) => screen.getByRole('button', { name });
const findDialog = () => within(screen.getByRole('dialog'));
const readAlerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent);
const isBusy = (button: HTMLElement) => button.getAttribute('aria-disabled') === 'true';

async function click(button: HTMLElement): Promise<void> {
  await userEvent.click(button);
  await settle();
}

function describeHtml(html: string) {
  const template = document.createElement('div');
  template.innerHTML = html;
  return describeMarkup(template);
}

describe('the dashboard of an investigation', () => {
  it('draws its markup, with a place for each reason and the names of the buttons', async () => {
    const { host } = await openDashboard({ status: { ...STATUS, fixes: [COUNT, LAST] }, chosenFixId: 'last' });

    const alert = '<p class="form-error" role="alert" hidden></p>';
    const actions = ({ id, title }: { id: string; title: string }, label: string, variant: string) =>
      `<div class="fix-actions"><button class="button button-quiet" type="button" aria-label="Details of ${title}" data-focus-key="${id} 1:details">Details</button>` +
      `<button class="button button-${variant}" type="button" aria-label="${label}: ${title}">${label}</button></div>`;
    host.querySelector('.connector-list')?.closest('.card')?.remove();
    expect(describeMarkup(host)).toEqual(
      describeHtml(
        `<div class="dashboard panel-scroll">${alert}<p class="visually-hidden dashboard-note" role="status"></p>` +
          '<div class="dashboard-row"><section class="card"><div class="card-header"><h2 class="card-title">Confidence</h2></div>' +
          '<div class="confidence-value"><span class="confidence-number">60%</span><span class="pill tone-warning">Medium</span></div>' +
          '<div class="meter" role="meter" aria-label="Confidence in the root cause" aria-valuemin="0" aria-valuemax="100" aria-valuenow="60">' +
          '<div class="meter-fill tone-warning" style="width: 60%;"></div></div><p>The code shows it.</p></section>' +
          '<section class="card"><div class="card-header"><h2 class="card-title">Root cause</h2></div><p>The import counts one batch only.</p></section></div>' +
          '<div><section class="card"><div class="card-header"><h2 class="card-title" tabindex="-1">Possible fixes<span class="card-count">2</span></h2></div>' +
          '<div class="fix-list"><article class="fix"><div class="fix-header"><h3 class="fix-title">Count the users of the month</h3>' +
          '<span class="pill">Effort S</span><span class="pill tone-success">Low risk</span></div><p>Add them before the check.</p>' +
          `${actions(COUNT, 'Implement this fix', 'primary')}${alert}</article>` +
          '<article class="fix is-chosen"><div class="fix-header"><h3 class="fix-title">Raise the limit</h3><span class="pill tone-accent">Chosen</span></div>' +
          `${actions(LAST, 'Send to the agent again', 'quiet')}${alert}</article></div></section></div><div></div></div>`,
      ),
    );
  });

  it.each([
    { state: 'with fixes', options: {} },
    { state: 'empty', options: { status: null } },
    { state: 'that cannot be read', options: { calls: { readDevaimFile: () => Promise.reject(new Error('EACCES')) } } },
  ])('has no accessibility violation: $state', async ({ options }) => {
    const { host } = await openDashboard(options);

    expect(await listAxeViolations(host)).toEqual([]);
  });

  it.each([
    {
      language: 'en',
      expected: ['The agent has not rated its confidence yet.', 'No hypothesis yet.', 'The agent has not proposed a fix yet.'],
    },
    {
      language: 'fr',
      expected: [
        "L'agent n'a pas encore évalué sa confiance.",
        "Aucune hypothèse pour l'instant.",
        "L'agent n'a pas encore proposé de correctif.",
      ],
    },
  ] as const)('says what the agent has not written yet, in the window language: $language', async ({ language, expected }) => {
    await openDashboard({ status: null, language });

    expect({
      texts: expected.map((line) => screen.queryAllByText(line).length),
      meter: screen.queryByRole('meter'),
      counts: document.querySelectorAll('.card-count').length,
    }).toEqual({ texts: [1, 1, 1], meter: null, counts: 0 });
  });

  it('shows a confidence of 0 as the rating that it is', async () => {
    await openDashboard({ status: { confidence: 0 } });

    expect([screen.getByRole('meter').getAttribute('aria-valuenow'), screen.getByText('0%').nextElementSibling?.textContent]).toEqual([
      '0',
      'Low',
    ]);
  });

  it('reads the status and the connectors each time the tab shows, and not while it is hidden', async () => {
    const { devaim, showAgain } = await openDashboard();
    const countReads = () => [devaim.readDevaimFile.mock.calls.length, devaim.listConnectors.mock.calls.length];
    const first = countReads();

    await showAgain();

    expect([first, countReads()]).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });

  it('says when the agent last wrote, once it rated its confidence', async () => {
    const { write } = await openDashboard({ status: { ...STATUS, updatedAt: new Date(Date.now() - 3 * 60 * 1000).toISOString() } });
    const first = screen.getByText(/^Updated/).textContent;

    await write({ updatedAt: new Date().toISOString() });

    expect([first, screen.getByText(/^Updated/).textContent]).toEqual(['Updated 3 minutes ago', 'Updated just now']);
  });

  it('says that the agent writes the status, above the last one, until it is written', async () => {
    const { write, writeFile } = await openDashboard();
    const read = () => ({
      note: screen.getByRole('status').textContent,
      isHidden: screen.getByRole('status').className.includes('visually-hidden'),
      fixes: listFixes().length,
    });

    await writeFile('{ "confidence": ');
    const whileWritten = read();
    await write({ fixes: [LAST] });

    expect([whileWritten, read()]).toEqual([
      { note: 'The agent is writing the status file. The dashboard shows the last valid version.', isHidden: false, fixes: 3 },
      { note: '', isHidden: true, fixes: 1 },
    ]);
  });

  it('says why the status cannot be read, above the last one, and again when a second read fails in the same words', async () => {
    const readDevaimFile = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockResolvedValueOnce(JSON.stringify(STATUS))
      .mockRejectedValue(new Error('EACCES'));
    const { showAgain } = await openDashboard({ calls: { readDevaimFile } });

    await showAgain();
    const first = { alerts: readAlerts(), alert: screen.getByRole('alert'), fixes: listFixes().length };
    await showAgain();

    expect({
      first: { alerts: first.alerts, fixes: first.fixes },
      second: readAlerts(),
      isSame: screen.getByRole('alert') === first.alert,
    }).toEqual({
      first: { alerts: ['EACCES'], fixes: 3 },
      second: ['EACCES'],
      isSame: false,
    });
  });

  it('says nothing of the investigation while its status was never read', async () => {
    await openDashboard({ calls: { readDevaimFile: () => Promise.reject(new Error('EACCES')) } });

    expect({ alerts: readAlerts(), titles: screen.getAllByRole('heading').map((title) => title.textContent) }).toEqual({
      alerts: ['EACCES'],
      titles: ['Connectors'],
    });
  });

  it('keeps the buttons, the texts and the focus of the fixes when the agent adds one before them', async () => {
    const { write } = await openDashboard();
    const button = findButton('Details of Check each batch');
    const summary = screen.getByText('Stop at the first one.').firstChild;
    button.focus();

    await write({ fixes: [{ id: 'new', title: 'A new fix' }, COUNT, { ...BATCH, title: 'Check every batch' }] });

    expect({
      fixes: listFixes(),
      isSameButton: findButton('Details of Check every batch') === button,
      isFocused: document.activeElement === button,
      isSameText: screen.getByText('Stop at the first one.').firstChild === summary,
    }).toEqual({
      fixes: ['A new fix', 'Count the users of the month', 'Check every batch'],
      isSameButton: true,
      isFocused: true,
      isSameText: true,
    });
  });

  it.each([
    { focused: 'the fix that the agent removes', button: 'Details of Check each batch', expected: 'Possible fixes2' },
    { focused: 'another fix', button: 'Details of Raise the limit', expected: 'Details' },
  ])('gives the focus of $focused to: $expected', async ({ button, expected }) => {
    const { write } = await openDashboard();
    findButton(button).focus();

    await write({ fixes: [COUNT, LAST] });

    expect(document.activeElement?.textContent).toBe(expected);
  });
});

describe('a fix', () => {
  it('is sent to the agent, then kept as the chosen one, with the focus on its button', async () => {
    const { devaim, project } = await openDashboard({ chosenFixId: 'count' });

    await click(findButton('Implement this fix: Check each batch'));

    const again = findButton('Send to the agent again: Check each batch');
    expect({
      sent: devaim.sendToAgent.mock.calls,
      saved: devaim.updateProject.mock.calls,
      isChosen: findFix('Check each batch').queryByText('Chosen') !== null,
      wasChosen: findFix('Count the users of the month').queryByText('Chosen') !== null,
      isFocused: document.activeElement === again,
    }).toEqual({
      sent: [
        [
          project.id,
          expect.stringContaining('Implement the fix "Check each batch" (id batch)'),
          { kind: 'fix', subject: 'Check each batch' },
        ],
      ],
      saved: [[project.id, { chosenFixId: 'batch' }]],
      isChosen: true,
      wasChosen: false,
      isFocused: true,
    });
  });

  it('is sent with the keyboard', async () => {
    const { devaim } = await openDashboard();
    findButton('Implement this fix: Check each batch').focus();

    await userEvent.keyboard('{Enter}');
    await settle();

    expect(devaim.sendToAgent).toHaveBeenCalledTimes(1);
  });

  it('ignores the Enter key once it repeats', async () => {
    await openDashboard();
    const button = findButton('Implement this fix: Check each batch');

    const isKeyLeft = [{ key: 'Enter' }, { key: 'Enter', repeat: true }, { key: 'Tab', repeat: true }].map((options) =>
      button.dispatchEvent(new KeyboardEvent('keydown', { ...options, bubbles: true, cancelable: true })),
    );

    expect(isKeyLeft).toEqual([true, false, true]);
  });

  it('is sent once by a double click', async () => {
    const { devaim } = await openDashboard();

    await userEvent.dblClick(findButton('Implement this fix: Check each batch'));
    await settle();

    expect(devaim.sendToAgent).toHaveBeenCalledTimes(1);
  });

  it('waits for the one that is being sent, as every other', async () => {
    const sendings = answerWhenTold<Parameters<InvokeApi['sendToAgent']>, undefined>();
    const { devaim } = await openDashboard({ calls: { sendToAgent: sendings.call } });
    const listBusy = () => screen.getAllByRole('button', { name: /^(Implement|Send)/ }).map(isBusy);

    await click(findButton('Implement this fix: Check each batch'));
    const whileSent = listBusy();
    await click(findButton('Implement this fix: Raise the limit'));
    await click(findButton('Details of Raise the limit'));
    const isDialogBusy = isBusy(findDialog().getByRole('button', { name: 'Implement this fix' }));
    await click(findDialog().getByRole('button', { name: 'Close' }));
    sendings.answers[0]?.resolve(undefined);
    await settle();

    expect({ whileSent, isDialogBusy, onceSent: listBusy(), sent: devaim.sendToAgent.mock.calls.length }).toEqual({
      whileSent: [true, true, true],
      isDialogBusy: true,
      onceSent: [false, false, false],
      sent: 1,
    });
  });

  it('says why it was not sent, on itself and in view, until the user sends one again', async () => {
    const sendToAgent = vi
      .fn<InvokeApi['sendToAgent']>()
      .mockRejectedValueOnce(new Error('The agent is busy'))
      .mockResolvedValue(undefined);
    const { devaim, write } = await openDashboard({ calls: { sendToAgent } });

    await click(findButton('Implement this fix: Check each batch'));
    const alert = findFix('Check each batch').getByRole('alert');
    const onceFailed = {
      alerts: readAlerts(),
      text: alert.textContent,
      isInView: scrollIntoView.mock.contexts.at(-1) === alert,
      saves: devaim.updateProject.mock.calls.length,
    };
    await write({ confidence: 90 });
    const onceWritten = readAlerts();
    await click(findButton('Implement this fix: Raise the limit'));

    expect({ onceFailed, onceWritten, alerts: readAlerts() }).toEqual({
      onceFailed: { alerts: ['The agent is busy'], text: 'The agent is busy', isInView: true, saves: 0 },
      onceWritten: ['The agent is busy'],
      alerts: [],
    });
  });

  it('says why it could not be kept as the chosen one, though it was sent', async () => {
    await openDashboard({ calls: { updateProject: () => Promise.reject(new Error('Disk full')) } });

    await click(findButton('Implement this fix: Check each batch'));

    expect([findFix('Check each batch').getByRole('alert').textContent, screen.queryByText('Chosen')]).toEqual(['Disk full', null]);
  });

  it('is told from another one of the same id, even once its dialog is open', async () => {
    const twin = { ...BATCH, title: 'Check each file' };
    const { write } = await openDashboard({
      status: { ...STATUS, fixes: [BATCH, twin] },
      calls: { sendToAgent: () => Promise.reject(new Error('The agent is busy')) },
    });

    await click(findButton('Implement this fix: Check each file'));
    const alerts = [...readAlerts(), findFix('Check each file').getByRole('alert').textContent];
    await click(findButton('Details of Check each file'));
    await write({ fixes: [BATCH, { ...twin, summary: 'Stop at the last one.' }] });

    expect({
      alerts,
      dialog: findDialog().getByRole('heading', { level: 2 }).textContent,
      summary: findDialog().queryAllByText(/^Stop/).length,
    }).toEqual({
      alerts: ['The agent is busy', 'The agent is busy'],
      dialog: 'Check each file',
      summary: 1,
    });
  });
});

describe('the dialog of a fix', () => {
  it('shows its effort, its risk and its details, and opens their links in the browser', async () => {
    const { devaim } = await openDashboard();

    await click(findButton('Details of Count the users of the month'));
    await click(findDialog().getByRole('link', { name: 'the limit' }));

    expect({
      name: screen.queryByRole('dialog', { name: 'Count the users of the month' }) !== null,
      pills: findDialog()
        .getAllByText(/^Effort|risk$/)
        .map((pill) => pill.textContent),
      heading: findDialog().getByRole('heading', { level: 3 }).textContent,
      look: findDialog().getByRole('article').className,
      opened: devaim.openExternal.mock.calls,
      violations: await listAxeViolations(screen.getByRole('dialog')),
    }).toEqual({
      name: true,
      pills: ['Effort S', 'Low risk'],
      heading: 'Files',
      look: 'markdown-body fix-details',
      opened: [['https://example.com/limit']],
      violations: [],
    });
  });

  it.each([
    { fix: BATCH, expected: ['Stop at the first one.', 'The agent gave no details for this fix.'], hasPills: true },
    { fix: { ...LAST, details: ' \n' }, expected: ['The agent gave no details for this fix.'], hasPills: false },
    { fix: { ...LAST, risk: 'high' }, expected: ['The agent gave no details for this fix.'], hasPills: true },
  ])('says that the agent gave no details, after the summary if there is one: $fix.title', async ({ fix, expected, hasPills }) => {
    await openDashboard({ status: { fixes: [fix] } });

    await click(findButton(`Details of ${fix.title}`));

    const dialog = screen.getByRole('dialog');
    expect({
      texts: [...dialog.querySelectorAll<HTMLElement>('p:not([hidden])')].map((line) => line.textContent),
      hasPills: dialog.querySelector('.fix-header') !== null,
    }).toEqual({ texts: expected, hasPills });
  });

  it.each([
    { button: 'Implement this fix', chosenFixId: null },
    { button: 'Send to the agent again', chosenFixId: 'count' },
  ])('sends the fix with "$button", closes, and gives the focus back', async ({ button, chosenFixId }) => {
    const { devaim } = await openDashboard({ chosenFixId });
    await click(findButton('Details of Count the users of the month'));

    await click(findDialog().getByRole('button', { name: button }));

    expect({
      dialog: screen.queryByRole('dialog'),
      sent: devaim.sendToAgent.mock.calls.length,
      saved: devaim.updateProject.mock.calls.map(([, changes]) => changes),
      isFocused: document.activeElement === findButton('Details of Count the users of the month'),
    }).toEqual({ dialog: null, sent: 1, saved: [{ chosenFixId: 'count' }], isFocused: true });
  });

  it.each([
    { with: 'Close', close: () => click(findDialog().getByRole('button', { name: 'Close' })) },
    {
      with: 'Escape, which closes the element itself',
      close: async () => {
        screen.getByRole<HTMLDialogElement>('dialog').close();
        await settle();
      },
    },
  ])('closes without sending with $with, and opens again', async ({ close }) => {
    const { devaim } = await openDashboard();
    await click(findButton('Details of Count the users of the month'));

    await close();

    const onceClosed = screen.queryByRole('dialog');
    await click(findButton('Details of Count the users of the month'));
    expect({ onceClosed, isOpen: screen.queryByRole('dialog') !== null, sent: devaim.sendToAgent.mock.calls }).toEqual({
      onceClosed: null,
      isOpen: true,
      sent: [],
    });
  });

  it('follows what the agent writes of the fix, and sends what shows', async () => {
    const { devaim, write } = await openDashboard();
    await click(findButton('Details of Count the users of the month'));

    await write({ fixes: [BATCH, { ...COUNT, title: 'Count the invitations', details: 'Read the table.', risk: 'medium' }] });
    const shown = {
      dialog: screen.queryByRole('dialog', { name: 'Count the invitations' }) !== null,
      details: findDialog().getByRole('article').textContent.trim(),
      risk: findDialog().getByText(/risk$/).textContent,
    };
    await click(findDialog().getByRole('button', { name: 'Implement this fix' }));

    expect({ shown, sent: devaim.sendToAgent.mock.calls.map(([, message]) => message) }).toEqual({
      shown: { dialog: true, details: 'Read the table.', risk: 'Medium risk' },
      sent: [expect.stringContaining('Implement the fix "Count the invitations" (id count)')],
    });
  });

  it('loads no image of the details, which the agent writes: it shows a link', async () => {
    const { write } = await openDashboard();
    await write({ fixes: [{ ...COUNT, details: '![Chart](https://example.com/chart.png)' }] });

    await click(findButton('Details of Count the users of the month'));

    expect({ image: findDialog().queryByRole('img'), link: findDialog().getByRole<HTMLAnchorElement>('link').href }).toEqual({
      image: null,
      link: 'https://example.com/chart.png',
    });
  });

  it('says that the agent removed the fix, keeps what it was to read, and sends nothing until the fix is back', async () => {
    const { devaim, write } = await openDashboard();
    await click(findButton('Details of Count the users of the month'));
    const button = findDialog().getByRole('button', { name: 'Implement this fix' });
    const alert = findDialog().getByRole('alert', { hidden: true });
    button.focus();

    await write({ fixes: [BATCH] });
    await userEvent.keyboard('{Enter}');
    const onceRemoved = {
      alerts: readAlerts(),
      heading: findDialog().getByRole('heading', { level: 3 }).textContent,
      isSameAlert: findDialog().getByRole('alert') === alert,
      isBusy: isBusy(button),
      isFocused: document.activeElement === button,
      sent: devaim.sendToAgent.mock.calls.length,
    };
    await write({ fixes: [BATCH, { ...COUNT, details: '## Tests' }] });

    expect({
      onceRemoved,
      alerts: readAlerts(),
      heading: findDialog().getByRole('heading', { level: 3 }).textContent,
      isBusy: isBusy(button),
    }).toEqual({
      onceRemoved: { alerts: [REMOVED], heading: 'Files', isSameAlert: true, isBusy: true, isFocused: true, sent: 0 },
      alerts: [],
      heading: 'Tests',
      isBusy: false,
    });
  });

  it('gives the focus back to Details when the agent removed the fix, then wrote it back', async () => {
    const { write } = await openDashboard();
    await click(findButton('Details of Count the users of the month'));
    await write({ fixes: [BATCH] });
    await write({ fixes: [BATCH, COUNT] });

    await click(findDialog().getByRole('button', { name: 'Close' }));

    expect(document.activeElement).toBe(findButton('Details of Count the users of the month'));
  });

  it('names a fix without a title, as its card does', async () => {
    await openDashboard({ status: { fixes: [{ id: 'bare' }] } });

    await click(findButton('Details of Untitled fix'));

    expect([listFixes(), findDialog().getByRole('heading', { level: 2 }).textContent]).toEqual([['Untitled fix'], 'Untitled fix']);
  });

  it('gives the focus to the title of the fixes when it closes on a fix that the agent removed', async () => {
    const { write } = await openDashboard();
    await click(findButton('Details of Count the users of the month'));
    await write({ fixes: [BATCH] });

    await click(findDialog().getByRole('button', { name: 'Close' }));

    expect(document.activeElement?.textContent).toBe('Possible fixes1');
  });
});
