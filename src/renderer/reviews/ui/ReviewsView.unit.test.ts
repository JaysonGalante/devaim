import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen, within } from '@testing-library/vue';
import type { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { sessionHistoryQuery } from '#renderer/agents/index.ts';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { InvokeApi, ReviewSummary, TerminalStartRequest, TerminalStartResult } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateReview } from '#test-support/generators/review.ts';
import { describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { ReviewsView } from '../index.ts';

// happy-dom measures no character: every terminal fits 120 × 40, as in a tab of that size, unless a test changes it.
const fitSize = vi.hoisted(() => ({ cols: 120, rows: 40 }));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    terminal: Terminal | null = null;
    activate(terminal: Terminal): void {
      this.terminal = terminal;
    }
    fit(): void {
      this.terminal?.resize(fitSize.cols, fitSize.rows);
    }
    dispose(): void {}
  },
}));

const PROJECT = generateProject({ worktreePath: '/worktrees/one' });
const FUNCTIONAL = generateReview({
  id: 'functional-review',
  label: text('domain.reviews.functionalReview.label'),
  focus: 'domain.reviews.functionalReview.focus',
});
const FRESH = generateReview({
  id: 'fresh-review',
  label: text('domain.reviews.freshReview.label'),
  focus: 'domain.reviews.freshReview.focus',
});
const REVIEWS = [FUNCTIONAL, FRESH];
const [FUNCTIONAL_SESSION, FRESH_SESSION] = REVIEWS.map(({ id }) => `${PROJECT.id}:review:${id}`) as [string, string];

let resizeCallbacks: Array<() => void> = [];

beforeEach(() => {
  fitSize.cols = 120;
  resizeCallbacks = [];
  // happy-dom never reports a change of size: the tests report it, as the browser would.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resizeCallbacks.push(callback);
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function openTab({
  reviews = REVIEWS,
  calls = {},
  language = 'en',
}: { reviews?: ReviewSummary[]; calls?: Partial<InvokeApi>; language?: Language } = {}) {
  let launchId = 0;
  const devaim = createFakeDevaim({
    listReviews: () => Promise.resolve(reviews),
    startTerminal: ({ projectId, kind }) =>
      Promise.resolve({
        sessionId: `${projectId ?? ''}:${kind}`,
        launchId: (launchId += 1),
        replay: `Output of launch ${String(launchId)}`,
      }),
    stopTerminal: () => Promise.resolve(),
    writeTerminal: () => undefined,
    resizeTerminal: () => undefined,
    readDevaimFile: () => Promise.resolve(null),
    fetchFunctionalReviewPublication: () => Promise.resolve(null),
    openExternal: () => Promise.resolve(),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  let lastShow: { isFocusKept?: boolean } = {};
  const { host, mounted } = await app.mountScreen(ReviewsView, { projectId: PROJECT.id, isShown: true, lastShow });
  await settle();
  const show = async (options: { isFocusKept?: boolean } = {}) => {
    lastShow = options;
    mounted.update({ projectId: PROJECT.id, isShown: true, lastShow });
    await settle();
  };
  return {
    app,
    host,
    devaim,
    mounted,
    // The user goes to another tab, then comes back.
    showAgain: async (options?: { isFocusKept?: boolean }) => {
      mounted.update({ projectId: PROJECT.id, isShown: false, lastShow });
      await settle();
      await show(options);
    },
    // The user clicks the tab that shows already.
    clickTab: () => show(),
    endSession: async (sessionId: string, launch: number) => {
      devaim.emit('terminalExit', { sessionId, launchId: launch, exitCode: 0 });
      await settle();
    },
    // The agent of a review starts or ends its work. The terminal of the review stays open.
    tellActivity: async (review: ReviewSummary, isWorking: boolean) => {
      devaim.emit('devaimFileChanged', { projectId: PROJECT.id, ...describeActivity(review, isWorking) });
      await settle();
    },
  };
}

type Tab = Awaited<ReturnType<typeof openTab>>;

// Lets what was answered reach the screen.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();
}

const describeActivity = ({ id }: ReviewSummary, isWorking: boolean) => ({
  fileName: `reviews/${id}.activity.json`,
  content: JSON.stringify({ isWorking }),
});

const findRow = (name: string) => {
  const row = screen.getByRole('heading', { name }).closest('article');
  if (!row) throw new Error(`There is no review ${name}.`);
  return row;
};
const findButton = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const readState = (name: string) => findRow(name).querySelector('.pill')?.textContent;
const isPillColored = (name: string) => findRow(name).querySelector('.pill')?.classList.contains('tone-accent');
const describeRow = (name: string) => ({
  state: readState(name),
  buttons: within(findRow(name))
    .getAllByRole<HTMLButtonElement>('button')
    .map((button) => `${button.textContent}${button.disabled ? ' (off)' : ''}${button.getAttribute('aria-disabled') ? ' (busy)' : ''}`),
});
const listShownTerminals = () =>
  [...document.querySelectorAll<HTMLElement>('.review-viewer .terminal-panel')].filter(({ style }) => style.display !== 'none');
const isSessionFocused = () => listShownTerminals()[0]?.contains(document.activeElement) ?? false;

async function click(name: string): Promise<void> {
  await userEvent.click(findButton(name));
  await settle();
}

async function answerDialog(name: string): Promise<void> {
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
  await settle();
}

function describeHtml(html: string) {
  const template = document.createElement('div');
  template.innerHTML = html;
  return describeMarkup(template);
}

describe('the list of the reviews', () => {
  it('draws the markup of the bar, the rows and the viewer, with a place for an error', async () => {
    const { host } = await openTab({ reviews: [FUNCTIONAL] });

    const title = host.querySelector('.panel-toolbar-title')?.id;
    expect(describeMarkup(host)).toEqual(
      describeHtml(
        `<div class="review-panel"><div class="panel-toolbar"><span id="${title ?? ''}" class="panel-toolbar-title">Reviews (1)</span>` +
          '<div class="toolbar-actions"><span class="muted">Each review runs in its own OpenCode session, apart from the main agent.</span></div></div>' +
          '<p class="form-error" role="alert" hidden></p>' +
          `<div class="review-list" role="region" aria-labelledby="${title ?? ''}"><article class="review-row"><div class="review-text">` +
          '<h2 class="review-title">Functional review</h2><p class="muted">Review the change in the running app, as a user would. Ask me before you create or change a test container.</p></div>' +
          '<span class="pill">Not run</span><div class="review-actions">' +
          '<button class="button button-small" type="button" aria-label="Run: Functional review">Run</button>' +
          '<button class="button button-quiet button-small" type="button" aria-label="Session: Functional review" disabled>Session</button>' +
          '<button class="button button-quiet button-small" type="button" aria-label="Report: Functional review">Report</button></div></article></div>' +
          '<div class="review-viewer" role="region" aria-label="Review output"><div class="empty-state"><p>Run a review to follow its session here, or open its report.</p></div></div></div>',
      ),
    );
  });

  it('is empty until the reviews are read', async () => {
    const reads = answerWhenTold<[string], ReviewSummary[]>();
    const { devaim } = await openTab({ calls: { listReviews: reads.call } });
    const list = screen.getByRole('region', { name: 'Reviews' });
    const whileRead = list.textContent;

    reads.answers[0]?.resolve([]);
    await settle();

    expect({ whileRead, reads: devaim.listReviews.mock.calls, empty: list.textContent }).toEqual({
      whileRead: '',
      reads: [[PROJECT.id]],
      empty: 'No review yet. Turn on or add review skills under Feature implementation in Settings → Skills.',
    });
  });

  it('names each button after its review, and has no accessibility issue, in French too', async () => {
    const { host } = await openTab({ language: 'fr' });

    expect({
      names: within(findRow('Revue à froid'))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
      issues: await listAxeViolations(host),
    }).toEqual({
      names: ['Lancer\u00a0: Revue à froid', 'Session\u00a0: Revue à froid', 'Rapport\u00a0: Revue à froid'],
      issues: [],
    });
  });

  it('runs no review whose skill is not on this computer, and says so', async () => {
    await openTab({ reviews: [{ ...FRESH, isAvailable: false }] });

    expect({ ...describeRow('Fresh review'), reason: findRow('Fresh review').querySelector('p')?.textContent }).toEqual({
      state: 'Not run',
      buttons: ['Run (off)', 'Session (off)', 'Report'],
      reason: 'The skill is not found on this machine. Check it in Settings → Skills.',
    });
  });

  it('is read again each time the tab shows, and stays with the reason above it when that fails, said again each time', async () => {
    const listReviews = vi
      .fn<InvokeApi['listReviews']>()
      .mockResolvedValueOnce(REVIEWS)
      .mockRejectedValueOnce(new Error('EACCES'))
      .mockRejectedValueOnce(new Error('EACCES'))
      .mockResolvedValue([FRESH]);
    const { host, showAgain } = await openTab({ calls: { listReviews } });
    const listTitles = () => screen.getAllByRole('heading').map(({ textContent }) => textContent);

    await showAgain();
    const alert = screen.getByRole('alert');
    const onceFailed = { reason: alert.textContent, titles: listTitles(), issues: await listAxeViolations(host) };
    await showAgain();
    const isDrawnAnew = screen.getByRole('alert') !== alert;
    await showAgain();

    expect({ onceFailed, isDrawnAnew, hasReason: screen.queryByRole('alert') !== null, titles: listTitles() }).toEqual({
      onceFailed: { reason: 'EACCES', titles: ['Functional review', 'Fresh review'], issues: [] },
      isDrawnAnew: true,
      hasReason: false,
      titles: ['Fresh review'],
    });
  });

  it('is read again once when the user clicks the open tab', async () => {
    const listReviews = vi.fn<InvokeApi['listReviews']>().mockResolvedValueOnce(REVIEWS).mockResolvedValue([FRESH]);
    const { clickTab } = await openTab({ calls: { listReviews } });

    await clickTab();

    expect({ titles: screen.getAllByRole('heading').map(({ textContent }) => textContent), reads: listReviews.mock.calls.length }).toEqual({
      titles: ['Fresh review'],
      reads: 2,
    });
  });

  it('keeps a review that the user ran when its skill is turned off, for its session and its report only', async () => {
    const listReviews = vi.fn<InvokeApi['listReviews']>().mockResolvedValueOnce(REVIEWS).mockResolvedValue([FUNCTIONAL]);
    const { showAgain } = await openTab({ calls: { listReviews } });
    await click('Run: Fresh review');

    await showAgain();
    await fireEvent.keyDown(document.activeElement as Element, { key: 'Tab', code: 'Tab', ctrlKey: true, shiftKey: true });
    const reached = document.activeElement?.getAttribute('aria-label');
    await click('Report: Functional review');
    await click('Session: Fresh review');

    expect({
      reached,
      title: screen.getByText(/^Reviews/).textContent,
      ...describeRow('Fresh review'),
      reason: findRow('Fresh review').querySelector('p')?.textContent,
      terminals: listShownTerminals().length,
    }).toEqual({
      reached: 'Session: Fresh review',
      title: 'Reviews (2)',
      state: 'Running',
      buttons: ['Run again (off)', 'Session', 'Report'],
      reason: 'Its skill is no longer turned on in Settings → Skills. Its session stays open here.',
      terminals: 1,
    });
  });
});

describe('the session of a review', () => {
  it('runs in a terminal of its own, which takes the focus, and marks the history of OpenCode', async () => {
    const starts = answerWhenTold<[TerminalStartRequest], TerminalStartResult>();
    const { app, devaim } = await openTab({ calls: { startTerminal: starts.call } });
    const history = sessionHistoryQuery(devaim).queryKey;
    app.data.queryClient.setQueryData(history, []);

    await click('Run: Fresh review');
    const whileItStarts = {
      ...describeRow('Fresh review'),
      isFocused: isSessionFocused(),
      isColored: isPillColored('Fresh review'),
      current: findButton('Session: Fresh review').getAttribute('aria-current'),
    };
    starts.answers[0]?.resolve({ sessionId: FRESH_SESSION, launchId: 1, replay: '' });
    await settle();

    expect({
      whileItStarts,
      onceStarted: describeRow('Fresh review'),
      other: describeRow('Functional review'),
      colored: ['Fresh review', 'Functional review'].map(isPillColored),
      starts: devaim.startTerminal.mock.calls,
      isHistoryStale: app.data.queryClient.getQueryState(history)?.isInvalidated,
    }).toEqual({
      whileItStarts: {
        state: 'Running',
        buttons: ['Run again (busy)', 'Session', 'Report'],
        isFocused: true,
        isColored: true,
        current: 'true',
      },
      onceStarted: { state: 'Running', buttons: ['Run again', 'Session', 'Report'] },
      other: { state: 'Not run', buttons: ['Run', 'Session (off)', 'Report'] },
      colored: [true, false],
      starts: [[{ projectId: PROJECT.id, kind: 'review:fresh-review', cols: 120, rows: 40 }]],
      isHistoryStale: true,
    });
  });

  it('gets what the user types, and the new size of its terminal', async () => {
    const { devaim } = await openTab();
    await click('Run: Fresh review');

    await userEvent.keyboard('y');
    fitSize.cols = 90;
    for (const report of resizeCallbacks) report();

    expect({ typed: devaim.writeTerminal.mock.calls, sizes: devaim.resizeTerminal.mock.calls }).toEqual({
      typed: [[FRESH_SESSION, 'y']],
      sizes: [[FRESH_SESSION, 90, 40]],
    });
  });

  it('starts once on a double click on Run', async () => {
    const { devaim } = await openTab();
    const button = findButton('Run: Fresh review');

    button.click();
    button.click();
    await settle();

    expect(devaim.startTerminal).toHaveBeenCalledTimes(1);
  });

  it('was not run when it could not start, and says why', async () => {
    const { host } = await openTab({ calls: { startTerminal: () => Promise.reject(new Error('The model is off')) } });

    await click('Run: Fresh review');

    expect({
      ...describeRow('Fresh review'),
      reason: listShownTerminals()[0]?.querySelector('.terminal-status span')?.textContent,
      issues: await listAxeViolations(host),
    }).toEqual({
      state: 'Not run',
      buttons: ['Run', 'Session', 'Report'],
      reason: 'Could not start: The model is off',
      issues: [],
    });
  });

  it('shows alone, and reads no report', async () => {
    const { devaim } = await openTab();

    await click('Run: Fresh review');

    expect({ reports: document.querySelectorAll('.review-viewer .doc-panel').length, reads: devaim.readDevaimFile.mock.calls }).toEqual({
      reports: 0,
      reads: [[PROJECT.id, describeActivity(FRESH, true).fileName]],
    });
  });

  it('starts without a question after it could not start', async () => {
    const startTerminal = vi
      .fn<InvokeApi['startTerminal']>()
      .mockRejectedValueOnce(new Error('The model is off'))
      .mockResolvedValue({ sessionId: FRESH_SESSION, launchId: 1, replay: '' });
    await openTab({ calls: { startTerminal } });
    await click('Run: Fresh review');

    await click('Run: Fresh review');

    expect({ isAsked: screen.queryByRole('dialog') !== null, state: readState('Fresh review') }).toEqual({
      isAsked: false,
      state: 'Running',
    });
  });

  it('is told apart from the session of another review', async () => {
    const { endSession } = await openTab();
    await click('Run: Functional review');
    await click('Run: Fresh review');

    await endSession(FRESH_SESSION, 2);

    expect(['Functional review', 'Fresh review'].map(readState)).toEqual(['Running', 'Finished']);
  });

  it('says how it goes once it ended, and once Restart runs it again', async () => {
    const { devaim, endSession } = await openTab();
    await click('Run: Fresh review');
    await endSession(FRESH_SESSION, 1);
    const onceEnded = describeRow('Fresh review');

    await click('Restart');

    expect({
      onceEnded,
      state: readState('Fresh review'),
      starts: devaim.startTerminal.mock.calls.length,
      isFocused: isSessionFocused(),
    }).toEqual({
      onceEnded: { state: 'Finished', buttons: ['Run again', 'Session', 'Report'] },
      state: 'Running',
      starts: 2,
      isFocused: true,
    });
  });

  it('is finished once its agent is, with its terminal still open, and runs once the user writes to the agent again', async () => {
    const { devaim, tellActivity } = await openTab();
    await click('Run: Functional review');
    await click('Run: Fresh review');

    await tellActivity(FRESH, false);
    const onceDone = {
      ...describeRow('Fresh review'),
      isColored: isPillColored('Fresh review'),
      other: readState('Functional review'),
      hasRestart: screen.queryByRole('button', { name: 'Restart' }) !== null,
    };
    await userEvent.keyboard('y');
    await tellActivity(FRESH, true);

    expect({
      onceDone,
      typed: devaim.writeTerminal.mock.calls,
      onceWrittenTo: readState('Fresh review'),
      stops: devaim.stopTerminal.mock.calls,
    }).toEqual({
      onceDone: {
        state: 'Finished',
        buttons: ['Run again', 'Session', 'Report'],
        isColored: false,
        other: 'Running',
        hasRestart: false,
      },
      typed: [[FRESH_SESSION, 'y']],
      onceWrittenTo: 'Running',
      stops: [],
    });
  });

  it('goes on while it waits for the user to allow a command', async () => {
    const { devaim } = await openTab();
    await click('Run: Fresh review');
    const { fileName } = describeActivity(FRESH, true);

    devaim.emit('devaimFileChanged', { projectId: PROJECT.id, fileName, content: '{"isWorking":true,"isWaitingForUser":true}' });
    await settle();

    expect(readState('Fresh review')).toBe('Running');
  });

  it('runs again without a question once its agent finished, and never shows the end of the last run', async () => {
    const nextRead = Promise.withResolvers<undefined>();
    let file = describeActivity(FRESH, true).content;
    // Reads the file at once, as the main process does, and gives it once the test says so.
    const readFile = async (whenTold?: Promise<undefined>) => {
      const content = file;
      await whenTold;
      return content;
    };
    const readDevaimFile = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockImplementationOnce(() => readFile())
      .mockImplementationOnce(() => readFile(nextRead.promise));
    const startTerminal: InvokeApi['startTerminal'] = () => {
      file = describeActivity(FRESH, true).content;
      return Promise.resolve({ sessionId: FRESH_SESSION, launchId: 1, replay: '' });
    };
    const { devaim, tellActivity } = await openTab({ calls: { readDevaimFile, startTerminal } });
    await click('Run: Fresh review');
    file = describeActivity(FRESH, false).content;
    await tellActivity(FRESH, false);

    await click('Run again: Fresh review');
    const whileRead = readState('Fresh review');
    nextRead.resolve(undefined);
    await settle();

    expect({
      isAsked: screen.queryByRole('dialog') !== null,
      stops: devaim.stopTerminal.mock.calls,
      starts: devaim.startTerminal.mock.calls.length,
      whileRead,
      onceRead: readState('Fresh review'),
    }).toEqual({ isAsked: false, stops: [[FRESH_SESSION]], starts: 2, whileRead: 'Running', onceRead: 'Running' });
  });

  it('was not run when it cannot start again, although its agent finished the last time', async () => {
    const startTerminal = vi
      .fn<InvokeApi['startTerminal']>()
      .mockResolvedValueOnce({ sessionId: FRESH_SESSION, launchId: 1, replay: '' })
      .mockRejectedValueOnce(new Error('The model is off'));
    const { tellActivity } = await openTab({ calls: { startTerminal } });
    await click('Run: Fresh review');
    await tellActivity(FRESH, false);

    await click('Run again: Fresh review');

    expect(readState('Fresh review')).toBe('Not run');
  });

  it('runs from Restart on, even while the end of its last run is all that its file says', async () => {
    const starts = answerWhenTold<[TerminalStartRequest], TerminalStartResult>();
    const { endSession, tellActivity } = await openTab({ calls: { startTerminal: starts.call } });
    await click('Run: Fresh review');
    starts.answers[0]?.resolve({ sessionId: FRESH_SESSION, launchId: 1, replay: '' });
    await settle();
    await tellActivity(FRESH, false);
    await endSession(FRESH_SESSION, 1);

    await click('Restart');

    expect({ starts: starts.answers.length, state: readState('Fresh review') }).toEqual({ starts: 2, state: 'Running' });
  });

  it('runs again without a question once it ended', async () => {
    const { devaim, endSession } = await openTab();
    await click('Run: Fresh review');
    await endSession(FRESH_SESSION, 1);

    await click('Run again: Fresh review');

    expect({ isAsked: screen.queryByRole('dialog') !== null, starts: devaim.startTerminal.mock.calls.length }).toEqual({
      isAsked: false,
      starts: 2,
    });
  });

  it.each([
    {
      language: 'en',
      names: { run: 'Run: Fresh review', again: 'Run again: Fresh review', dialog: 'Run Fresh review again?', confirm: 'Run again' },
      lines: [
        'Its agent still works. devaim stops its session, then starts a new one.',
        'The stopped session stays in Settings → History.',
      ],
    },
    {
      language: 'fr',
      names: {
        run: 'Lancer\u00a0: Revue à froid',
        again: 'Relancer\u00a0: Revue à froid',
        dialog: 'Relancer Revue à froid\u00a0?',
        confirm: 'Relancer',
      },
      lines: [
        'Son agent travaille encore. devaim arrête sa session, puis en démarre une nouvelle.',
        'La session arrêtée reste dans Paramètres → Historique.',
      ],
    },
  ] as const)('is stopped for a new one only once the user agrees, in $language', async ({ language, names, lines }) => {
    const { devaim } = await openTab({ language });
    await click(names.run);

    await click(names.again);
    const dialog = screen.getByRole('dialog', { name: names.dialog });
    const asked = {
      lines: [...dialog.querySelectorAll('p')].map(({ textContent }) => textContent),
      issues: await listAxeViolations(dialog),
      stops: devaim.stopTerminal.mock.calls.length,
    };
    await answerDialog(names.confirm);

    expect({
      asked,
      isAsked: screen.queryByRole('dialog') !== null,
      stops: devaim.stopTerminal.mock.calls,
      starts: devaim.startTerminal.mock.calls.length,
      isFocused: isSessionFocused(),
    }).toEqual({ asked: { lines, issues: [], stops: 0 }, isAsked: false, stops: [[FRESH_SESSION]], starts: 2, isFocused: true });
  });

  it.each([
    {
      way: 'Cancel',
      leave: () => {
        within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }).click();
      },
    },
    // The browser closes the dialog itself.
    {
      way: 'Escape',
      leave: () => {
        screen.getByRole<HTMLDialogElement>('dialog').close();
      },
    },
  ])('goes on when the user leaves the question with $way, which can be asked again', async ({ leave }) => {
    const { devaim } = await openTab();
    await click('Run: Fresh review');
    await click('Run again: Fresh review');

    leave();
    await settle();
    const isFocused = document.activeElement === findButton('Run again: Fresh review');
    await click('Run again: Fresh review');

    expect({ isFocused, isAskedAgain: screen.queryByRole('dialog') !== null, stops: devaim.stopTerminal.mock.calls }).toEqual({
      isFocused: true,
      isAskedAgain: true,
      stops: [],
    });
  });

  it.each([
    { end: 'its program', act: ({ endSession }: Tab) => endSession(FRESH_SESSION, 1) },
    { end: 'the work of its agent', act: ({ tellActivity }: Tab) => tellActivity(FRESH, false) },
  ])('takes the question with it when $end ends meanwhile', async ({ act }) => {
    const tab = await openTab();
    await click('Run: Fresh review');
    await click('Run again: Fresh review');

    await act(tab);

    expect({
      isAsked: screen.queryByRole('dialog') !== null,
      isFocused: document.activeElement === findButton('Run again: Fresh review'),
    }).toEqual({
      isAsked: false,
      isFocused: true,
    });
  });

  it('leaves the question alone when the session of another review ends', async () => {
    const { endSession } = await openTab();
    await click('Run: Functional review');
    await click('Run: Fresh review');
    await click('Run again: Fresh review');

    await endSession(FUNCTIONAL_SESSION, 1);

    expect(screen.queryByRole('dialog', { name: 'Run Fresh review again?' })).not.toBeNull();
  });

  it('starts once on a double click on the confirmation', async () => {
    const { devaim } = await openTab();
    await click('Run: Fresh review');
    await click('Run again: Fresh review');
    const button = within(screen.getByRole('dialog')).getByRole('button', { name: 'Run again' });

    button.click();
    button.click();
    await settle();

    expect(devaim.startTerminal).toHaveBeenCalledTimes(2);
  });

  it('goes on, with its output, while the user looks at another one or at a report', async () => {
    const { devaim } = await openTab();
    await click('Run: Functional review');
    await click('Run: Fresh review');
    const [fresh] = listShownTerminals();
    await click('Report: Fresh review');
    const withReport = listShownTerminals().length;
    devaim.emit('terminalData', { sessionId: FUNCTIONAL_SESSION, launchId: 1, data: ' and more' });

    await click('Session: Functional review');
    const [functional] = listShownTerminals();
    await vi.waitFor(() => {
      expect(functional?.textContent).toContain('and more');
    });

    expect({
      withReport,
      shown: listShownTerminals().length,
      isAnother: functional !== fresh,
      isFocused: isSessionFocused(),
      output: [functional, fresh].map((terminal) => /Output of launch \d/.exec(terminal?.textContent ?? '')?.[0]),
      stops: devaim.stopTerminal.mock.calls,
    }).toEqual({
      withReport: 0,
      shown: 1,
      isAnother: true,
      isFocused: true,
      output: ['Output of launch 1', 'Output of launch 2'],
      stops: [],
    });
  });

  it('takes the focus as the tab shows or is clicked, but not when the focus is kept, nor under a report', async () => {
    const { showAgain, clickTab } = await openTab();
    await click('Run: Fresh review');
    const focused: boolean[] = [];

    for (const act of [() => showAgain(), () => clickTab(), () => showAgain({ isFocusKept: true })]) {
      findButton('Report: Functional review').focus();
      await act();
      focused.push(isSessionFocused());
    }
    await click('Report: Fresh review');
    await showAgain();

    expect({ focused, isKeptOnReport: document.activeElement === findButton('Report: Fresh review') }).toEqual({
      focused: [true, true, false],
      isKeptOnReport: true,
    });
  });

  it('takes the focus without waiting for the reviews to be read', async () => {
    const reads = answerWhenTold<[string], ReviewSummary[]>();
    const { clickTab } = await openTab({ calls: { listReviews: reads.call } });
    reads.answers[0]?.resolve(REVIEWS);
    await settle();
    await click('Run: Fresh review');
    findButton('Report: Functional review').focus();

    await clickTab();

    expect({ reads: reads.answers.length, isFocused: isSessionFocused() }).toEqual({ reads: 2, isFocused: true });
  });

  it('opens again, and its row stays marked, when a review before it left the project', async () => {
    const other = generateReview();
    // The main process gives new objects each time.
    const listReviews = vi
      .fn<InvokeApi['listReviews']>()
      .mockResolvedValueOnce([FUNCTIONAL, other, FRESH])
      .mockImplementation(() => Promise.resolve(structuredClone(REVIEWS)));
    const { showAgain } = await openTab({ calls: { listReviews } });
    await click('Run: Fresh review');

    await showAgain();
    const current = findButton('Session: Fresh review').getAttribute('aria-current');
    await click('Report: Functional review');
    await click('Session: Fresh review');

    expect({ current, terminals: listShownTerminals().length }).toEqual({ current: 'true', terminals: 1 });
  });

  // fireEvent, not userEvent: userEvent moves the focus on any Tab itself, where a browser does nothing on Ctrl+Tab.
  it('is left with Ctrl+Shift+Tab for the Session button of its review', async () => {
    await openTab();
    await click('Run: Functional review');
    await click('Run: Fresh review');
    const reached: Array<string | null | undefined> = [];

    for (const review of ['Functional review', 'Fresh review']) {
      await click(`Session: ${review}`);
      await fireEvent.keyDown(document.activeElement as Element, { key: 'Tab', code: 'Tab', ctrlKey: true, shiftKey: true });
      reached.push(document.activeElement?.getAttribute('aria-label'));
    }

    expect(reached).toEqual(['Session: Functional review', 'Session: Fresh review']);
  });

  it('stops when the project closes', async () => {
    const { devaim, mounted } = await openTab();
    await click('Run: Functional review');
    await click('Run: Fresh review');

    mounted.unmount();
    await settle();

    expect(devaim.stopTerminal.mock.calls).toEqual([[FUNCTIONAL_SESSION], [FRESH_SESSION]]);
  });
});

describe('the report of a review', () => {
  it('shows on its page, with the images next to it, and says which button opened it', async () => {
    const { devaim, host } = await openTab({
      calls: { readDevaimFile: () => Promise.resolve('# Findings\n\n![One](fresh-review/a.png)\n\n[The run](https://example.com/run)\n') },
    });

    await click('Report: Fresh review');
    await userEvent.click(screen.getByRole('link', { name: 'The run' }));

    const viewer = screen.getByRole('region', { name: 'Review output' });
    expect({
      title: viewer.querySelector('.panel-toolbar-title')?.textContent,
      address: within(viewer).getByRole('img', { name: 'One' }).getAttribute('src')?.replace(/\?.*$/, ''),
      opened: devaim.openExternal.mock.calls,
      reads: devaim.readDevaimFile.mock.calls,
      current: screen
        .getAllByRole('button')
        .flatMap((button) => (button.getAttribute('aria-current') === 'true' ? [button.getAttribute('aria-label')] : [])),
      selected: [...host.querySelectorAll('.is-selected h2')].map(({ textContent }) => textContent),
      hasIntro: screen.queryByText(/^Run a review to follow/) !== null,
      issues: await listAxeViolations(host),
    }).toEqual({
      title: 'Fresh review report',
      address: 'file:///worktrees/one/.devaim/reviews/fresh-review/a.png',
      opened: [['https://example.com/run']],
      reads: [[PROJECT.id, 'reviews/fresh-review.md']],
      current: ['Report: Fresh review'],
      selected: ['Fresh review'],
      hasIntro: false,
      issues: [],
    });
  });

  it('is that of the review that the user opens last', async () => {
    const readDevaimFile: InvokeApi['readDevaimFile'] = (_projectId, fileName) => Promise.resolve(`# ${fileName}`);
    const other = generateReview({ id: 'other-review' });
    await openTab({ reviews: [FRESH, other], calls: { readDevaimFile } });
    await click('Report: Fresh review');

    await click('Report: other-review');

    const viewer = screen.getByRole('region', { name: 'Review output' });
    expect(
      within(viewer)
        .getAllByRole('heading')
        .map(({ textContent }) => textContent),
    ).toEqual(['reviews/other-review.md']);
  });

  it('says that there is none yet', async () => {
    await openTab();

    await click('Report: Fresh review');

    expect(screen.queryByText('No report yet. Run the review first.')).not.toBeNull();
  });

  it('is the one to edit and publish for the functional review, and stays as it is when the user opens it again', async () => {
    await openTab({ calls: { readDevaimFile: () => Promise.resolve('# Report\n') } });
    await click('Report: Functional review');
    await click('Edit');

    await click('Report: Functional review');

    expect({
      canPreview: screen.queryByRole('button', { name: 'Preview' }) !== null,
      canPublish: screen.queryByRole('button', { name: 'Publish on the issue' }) !== null,
    }).toEqual({ canPreview: true, canPublish: true });
  });

  it('stays open when its review leaves the project', async () => {
    const listReviews = vi.fn<InvokeApi['listReviews']>().mockResolvedValueOnce(REVIEWS).mockResolvedValue([FUNCTIONAL]);
    const { showAgain } = await openTab({ calls: { listReviews, readDevaimFile: () => Promise.resolve('# Findings') } });
    await click('Report: Fresh review');

    await showAgain();

    const viewer = screen.getByRole('region', { name: 'Review output' });
    expect(viewer.textContent).toBe('Fresh review reportFindings\n');
  });

  it('says why it cannot be read, again at each read, and loads its images again as the tab shows', async () => {
    const readDevaimFile = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockResolvedValueOnce('![One](fresh-review/a.png)')
      .mockResolvedValueOnce('![One](fresh-review/a.png)')
      .mockRejectedValue(new Error('EACCES'));
    const { showAgain } = await openTab({ calls: { readDevaimFile } });
    await click('Report: Fresh review');
    const readAddress = () => screen.getByRole('img', { name: 'One' }).getAttribute('src');
    const address = readAddress();

    await showAgain();
    const isLoadedAgain = readAddress() !== address;
    await showAgain();
    const alert = screen.getByRole('alert');
    await showAgain();

    expect({ isLoadedAgain, reason: screen.getByRole('alert').textContent, isSaidAgain: screen.getByRole('alert') !== alert }).toEqual({
      isLoadedAgain: true,
      reason: 'EACCES',
      isSaidAgain: true,
    });
  });

  it('reads its file only while the tab shows', async () => {
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValue('# Findings');
    const { showAgain } = await openTab({ calls: { readDevaimFile } });
    await click('Report: Fresh review');

    await showAgain();

    expect(readDevaimFile).toHaveBeenCalledTimes(2);
  });
});
