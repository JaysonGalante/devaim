import { screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { writeSettings } from '#renderer/settings/index.ts';
import type { InvokeApi, OllamaStatus, PullResult, Settings } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type MessageKey, type TranslationParams, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { type Markup, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { readOllamaStatusAgain } from '../../application/queries.ts';
import LocalModelsView from './LocalModelsView.vue';

const QWEN = generateOllamaModel({ name: 'qwen3:4b', sizeBytes: 2_500_000_000, parameterSize: '4B', quantization: 'Q4_K_M' });
const LLAMA = generateOllamaModel({ name: 'llama3.2:3b', sizeBytes: 2_019_000_000, parameterSize: null, quantization: null });
const RUNNING: OllamaStatus = { isInstalled: true, isRunning: true, models: [QWEN, LLAMA], pullingModels: [] };
const EMPTY: OllamaStatus = { isInstalled: true, isRunning: true, models: [], pullingModels: [] };
const STOPPED: OllamaStatus = { isInstalled: true, isRunning: false, models: [], pullingModels: [] };
const MISSING: OllamaStatus = { isInstalled: false, isRunning: false, models: [], pullingModels: [] };
const ON = generateSettings({ disabledProviderIds: ['openai'] });
const OFF = generateSettings({ disabledProviderIds: ['openai', 'ollama'] });
const SUGGESTED = ['qwen3-coder:30b', 'gpt-oss:20b', 'qwen2.5-coder:7b', 'deepseek-r1:8b', 'llama3.2:3b'];

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.closest('[hidden]') ? 0 : 800;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.closest('[hidden]') ? 0 : 400;
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  // happy-dom does not hide [hidden] elements, as browsers do: axe would check what the page hides.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
});

afterEach(() => {
  document.head.replaceChildren();
  vi.unstubAllGlobals();
});

async function drawLocalModels(
  calls: Partial<InvokeApi>,
  { settings = ON, language = 'en' }: { settings?: Settings; language?: Language } = {},
) {
  const devaim = createFakeDevaim({
    fetchOllamaStatus: () => Promise.resolve(RUNNING),
    cancelOllamaPull: () => Promise.resolve(),
    listModels: () => new Promise(() => undefined),
    startTerminal: (request) => Promise.resolve({ sessionId: `global:${request.kind}`, launchId: 1, replay: '' }),
    stopTerminal: () => Promise.resolve(),
    writeTerminal: () => undefined,
    resizeTerminal: () => undefined,
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  writeSettings(app.data.queryClient, settings);
  const onModelsChange = vi.fn();
  const { host } = await app.mountScreen(LocalModelsView, { onModelsChange });
  return { app, devaim, host, onModelsChange, section: () => host.firstElementChild as HTMLElement };
}

async function drawLocalModelsRead(calls: Partial<InvokeApi> = {}, options: { settings?: Settings; language?: Language } = {}) {
  const drawn = await drawLocalModels(calls, options);
  await screen.findByRole('heading', { name: 'Ollama' });
  return drawn;
}

function findField(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('textbox', { name: 'Model to download' });
}

async function askDownload(name: string): Promise<void> {
  await userEvent.clear(findField());
  await userEvent.type(findField(), name);
  await userEvent.click(screen.getByRole('button', { name: 'Download' }));
}

function findSwitch(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('switch', { name: 'Use Ollama' });
}

function emitProgress(devaim: FakeDevaim, name: string, status: string, completed: number | null, total: number | null): void {
  devaim.emit('ollamaPullProgress', { name, status, completed, total });
}

// The markup of the old section (settings/local-models-section.ts, deleted when the section moved to Vue), written from
// the old code and checked against the old section rendered in each state of this file. The old alerts kept their last
// text while hidden, which no one sees or hears: the builder draws them empty.
interface OldDownload {
  readonly name: string;
  readonly status: string;
  readonly isRunning: boolean;
  readonly valueNow?: number;
  readonly width?: number;
}

interface OldState {
  // The status of Ollama, undefined before the first read.
  readonly status?: OllamaStatus;
  readonly isOff?: boolean;
  readonly switchError?: string;
  readonly downloadError?: string;
  readonly announcement?: string;
  readonly downloads?: readonly OldDownload[];
}

function buildOldSection(
  language: Language,
  { status, isOff = false, switchError, downloadError, announcement = '', downloads = [] }: OldState,
): HTMLElement {
  const render = createTextRenderer(language);
  const t = (key: MessageKey, params?: TranslationParams) => render(text(key, params));
  const alert = (message: string | undefined) =>
    message === undefined
      ? element('p', { class: 'form-error', role: 'alert', hidden: '' })
      : element('p', { class: 'form-error', role: 'alert' }, message);
  const card = (title: string, ...children: Array<Node | null>) =>
    element(
      'section',
      { class: 'card' },
      element('div', { class: 'card-header' }, element('h3', { class: 'card-title' }, title)),
      ...children,
    );
  const disabled: Record<string, string> = isOff ? { disabled: '' } : {};
  const ollama =
    status &&
    element(
      'section',
      { class: 'card' },
      element(
        'div',
        { class: 'card-header' },
        element('h3', { class: 'card-title' }, 'Ollama'),
        element(
          'span',
          { class: status.isRunning ? 'pill tone-success' : 'pill tone-neutral' },
          status.isRunning
            ? t('common.running')
            : status.isInstalled
              ? t('settings.localModels.notRunning')
              : t('settings.localModels.notInstalled'),
        ),
        isOff ? element('span', { class: 'pill tone-neutral' }, t('settings.providers.off')) : null,
        status.isInstalled
          ? null
          : element('button', { class: 'button button-small', type: 'button', ...disabled }, t('settings.localModels.installOllama')),
        status.isInstalled && !status.isRunning
          ? element('button', { class: 'button button-small', type: 'button', ...disabled }, t('settings.localModels.startOllama'))
          : null,
        element('input', {
          class: 'switch',
          type: 'checkbox',
          role: 'switch',
          'aria-label': t('settings.providers.useProvider', { provider: 'Ollama' }),
          'data-focus-key': 'provider-switch-ollama',
        }),
      ),
      element(
        'p',
        { class: 'field-hint' },
        status.isRunning
          ? t('settings.localModels.ollamaAddress')
          : status.isInstalled
            ? t('settings.localModels.ollamaStopped')
            : t('settings.localModels.ollamaMissing'),
      ),
    );
  const hasModels = status !== undefined && status.isRunning && status.models.length > 0;
  return element(
    'div',
    { class: 'settings-section' },
    element('h2', { class: 'settings-section-title' }, t('settings.localModels.title')),
    element('p', { class: 'muted' }, t('settings.localModels.description')),
    element('div', {}, ollama ?? null),
    alert(switchError),
    card(
      t('settings.localModels.downloadTitle'),
      element(
        'form',
        { class: 'field' },
        element('label', { class: 'field-label', for: 'ollama-model' }, t('settings.localModels.modelToDownload')),
        element(
          'div',
          { class: 'input-row' },
          element('input', {
            id: 'ollama-model',
            class: 'input',
            type: 'text',
            placeholder: 'qwen3-coder:30b',
            autocomplete: 'off',
            spellcheck: 'false',
          }),
          element('button', { class: 'button button-primary', type: 'submit' }, t('settings.localModels.download')),
        ),
      ),
      element(
        'div',
        { class: 'label-row' },
        ...SUGGESTED.map((name) => element('button', { class: 'pill pill-button', type: 'button' }, name)),
      ),
      element('p', { class: 'field-hint' }, t('settings.localModels.modelHint')),
      alert(downloadError),
      element('p', { class: 'visually-hidden', role: 'status' }, announcement),
      element(
        'div',
        { class: 'download-list' },
        ...downloads.map(({ name, status: progress, isRunning, valueNow, width }) =>
          element(
            'div',
            { class: 'download-row', role: 'group', 'aria-label': t('settings.localModels.downloadLabel', { name }) },
            element(
              'div',
              { class: 'download-header' },
              element('span', { class: 'mono model-name' }, name),
              element('span', { class: 'muted download-status' }, progress),
              isRunning
                ? element(
                    'button',
                    {
                      class: 'button button-quiet button-small',
                      type: 'button',
                      'aria-label': t('settings.localModels.cancelDownload', { name }),
                    },
                    t('common.cancel'),
                  )
                : null,
            ),
            element(
              'div',
              {
                class: 'meter',
                role: 'progressbar',
                'aria-label': t('settings.localModels.downloadLabel', { name }),
                'aria-valuemin': '0',
                'aria-valuemax': '100',
                ...(valueNow === undefined ? {} : { 'aria-valuenow': String(valueNow) }),
              },
              element('div', { class: 'meter-fill tone-accent', ...(width === undefined ? {} : { style: `width: ${String(width)}%;` }) }),
            ),
          ),
        ),
      ),
    ),
    card(
      t('settings.localModels.installedModels'),
      hasModels
        ? element(
            'div',
            { class: 'model-list', role: 'list', 'aria-label': t('settings.localModels.installedModels') },
            ...status.models.map((model) =>
              element(
                'div',
                { class: 'model-row', role: 'listitem' },
                element('span', { class: 'mono model-name' }, model.name),
                element('span', { class: 'muted' }, model === QWEN ? '4B · Q4_K_M · 2.5 GB' : model === LLAMA ? '2.0 GB' : 'unknown'),
                element('button', { class: 'button button-danger-quiet button-small', type: 'button' }, t('common.delete')),
              ),
            ),
          )
        : element(
            'div',
            { class: 'model-list' },
            status === undefined
              ? null
              : element(
                  'p',
                  { class: 'muted' },
                  status.isRunning ? t('settings.localModels.empty') : t('settings.localModels.startOllamaToList'),
                ),
          ),
    ),
    element(
      'div',
      { class: 'inline-terminal-block', role: 'region', 'aria-label': t('shared.terminal.inlineLabel'), hidden: '' },
      element('p', { class: 'field-hint', hidden: '' }),
      element('div', { class: 'inline-terminal' }),
    ),
  );
}

function element(tag: string, attributes: Record<string, string> = {}, ...children: Array<Node | string | null>): HTMLElement {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  created.append(...children.filter((child): child is Node | string => child !== null && child !== ''));
  return created;
}

// What the Vue section changes that no one sees: the form holds the field of BaseField, with its hidden error line,
// rather than being the field itself, which keeps the same box; the switch no longer carries the key the old one found
// itself again by after its card was drawn afresh; the ids are generated.
function withInvisibleChanges(section: HTMLElement): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  const form = changed.querySelector('form.field');
  if (form) {
    form.removeAttribute('class');
    const field = element('div', { class: 'field' }, ...form.childNodes);
    field.append(element('p', { id: 'error', class: 'form-error', role: 'alert', hidden: '' }));
    form.replaceChildren(field);
  }
  changed.querySelector('input.switch')?.removeAttribute('data-focus-key');
  return changed;
}

// The ids of the old field were fixed, those of Vue are generated: the field still names its control, as the tests by
// label check. Vue writes the classes a component is given after or before its own: the order changes nothing.
function describeSection(section: Element): Markup | null {
  return describeMarkup(section, (name, value) => {
    if (name === 'id' || name === 'for') return '(id)';
    return name === 'class' ? value.split(' ').sort().join(' ') : value;
  });
}

function describeOld(state: OldState, language: Language = 'en') {
  return describeSection(withInvisibleChanges(buildOldSection(language, state)));
}

const done: OldDownload = { name: 'qwen3:4b', status: 'downloaded · 100%', isRunning: false, valueNow: 100, width: 100 };

describe('LocalModelsView', () => {
  it('draws the markup of the old section before Ollama is read, then with Ollama running and its models', async () => {
    const { call, answers } = answerWhenTold<[], OllamaStatus>();
    const { section } = await drawLocalModels({ fetchOllamaStatus: call });
    const before = describeSection(section());

    answers[0]?.resolve(RUNNING);
    await screen.findByRole('heading', { name: 'Ollama' });

    expect({ before, running: describeSection(section()), isOn: findSwitch().checked }).toEqual({
      before: describeOld({}),
      running: describeOld({ status: RUNNING }),
      isOn: true,
    });
  });

  it.each([
    { label: 'running with no model', status: EMPTY, settings: ON },
    { label: 'stopped', status: STOPPED, settings: ON },
    { label: 'not installed', status: MISSING, settings: ON },
    { label: 'running though not found installed', status: { ...RUNNING, isInstalled: false }, settings: ON },
    { label: 'running and turned off', status: RUNNING, settings: OFF },
    { label: 'stopped and turned off', status: STOPPED, settings: OFF },
    { label: 'not installed and turned off', status: MISSING, settings: OFF },
  ])('draws the markup of the old section with Ollama $label', async ({ status, settings }) => {
    const { section } = await drawLocalModelsRead({ fetchOllamaStatus: () => Promise.resolve(status) }, { settings });

    expect({ markup: describeSection(section()), isOn: findSwitch().checked }).toEqual({
      markup: describeOld({ status, isOff: settings === OFF }),
      isOn: settings === ON,
    });
  });

  it('draws the markup of the old section in French, with a download in progress', async () => {
    const french = createTextRenderer('fr');
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { devaim, section } = await drawLocalModels({ pullOllamaModel: call }, { language: 'fr' });
    await screen.findByRole('heading', { name: 'Ollama' });

    await userEvent.type(screen.getByRole('textbox', { name: french(text('settings.localModels.modelToDownload')) }), 'qwen3:4b');
    await userEvent.click(screen.getByRole('button', { name: french(text('settings.localModels.download')) }));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    emitProgress(devaim, 'qwen3:4b', 'pulling layer', 2, 5);
    await nextTick();

    expect(describeSection(section())).toEqual(
      describeOld(
        {
          status: RUNNING,
          announcement: french(text('settings.localModels.downloading', { name: 'qwen3:4b' })),
          downloads: [{ name: 'qwen3:4b', status: 'pulling layer · 40%', isRunning: true, valueNow: 40, width: 40 }],
        },
        'fr',
      ),
    );
  });

  it('downloads a model as the old section, starting, with its progress, then done, and has the old window list the models again', async () => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { devaim, section, onModelsChange } = await drawLocalModelsRead({ pullOllamaModel: call });

    await askDownload('qwen3:4b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const starting = describeSection(section());
    emitProgress(devaim, 'qwen3:4b', 'pulling layer', 2, 5);
    await nextTick();
    const progress = describeSection(section());
    emitProgress(devaim, 'qwen3:4b', 'verifying sha256 digest', null, null);
    await nextTick();
    const noTotal = describeSection(section());
    const changesWhileRunning = onModelsChange.mock.calls.length;
    answers[0]?.resolve('downloaded');
    await screen.findByText('downloaded · 100%');

    const downloading = 'Downloading qwen3:4b…';
    expect({
      starting,
      progress,
      noTotal,
      done: describeSection(section()),
      changesWhileRunning,
      changes: onModelsChange.mock.calls.length,
      reads: devaim.fetchOllamaStatus.mock.calls.length,
      pulls: call.mock.calls,
    }).toEqual({
      starting: describeOld({
        status: RUNNING,
        announcement: downloading,
        downloads: [{ name: 'qwen3:4b', status: 'starting', isRunning: true }],
      }),
      progress: describeOld({
        status: RUNNING,
        announcement: downloading,
        downloads: [{ name: 'qwen3:4b', status: 'pulling layer · 40%', isRunning: true, valueNow: 40, width: 40 }],
      }),
      noTotal: describeOld({
        status: RUNNING,
        announcement: downloading,
        downloads: [{ name: 'qwen3:4b', status: 'verifying sha256 digest', isRunning: true, width: 40 }],
      }),
      done: describeOld({ status: RUNNING, announcement: 'qwen3:4b is downloaded.', downloads: [done] }),
      changesWhileRunning: 0,
      changes: 1,
      reads: 2,
      pulls: [['qwen3:4b']],
    });
  });

  it('refuses a model already downloading, says so, and moves the focus to its Cancel, as the old section', async () => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { devaim, section } = await drawLocalModelsRead({ pullOllamaModel: call });
    await askDownload('qwen3:4b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    emitProgress(devaim, 'qwen3:4b', 'pulling layer', 2, 5);

    await askDownload(' qwen3:4b');

    await screen.findByText('qwen3:4b is already downloading.');
    expect({ markup: describeSection(section()), focused: document.activeElement, pulls: call.mock.calls.length }).toEqual({
      markup: describeOld({
        status: RUNNING,
        downloadError: 'qwen3:4b is already downloading.',
        announcement: 'Downloading qwen3:4b…',
        downloads: [{ name: 'qwen3:4b', status: 'pulling layer · 40%', isRunning: true, valueNow: 40, width: 40 }],
      }),
      focused: screen.getByRole('button', { name: 'Cancel the download of qwen3:4b' }),
      pulls: 1,
    });
  });

  it('cancels a download, takes it away, says it is cancelled, and gives the focus to the field, as the old section', async () => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { devaim, section, onModelsChange } = await drawLocalModelsRead({ pullOllamaModel: call });
    await askDownload('qwen3:4b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });

    await userEvent.click(screen.getByRole('button', { name: 'Cancel the download of qwen3:4b' }));
    screen.getByRole('button', { name: 'gpt-oss:20b' }).focus();
    answers[0]?.resolve('cancelled');

    await vi.waitFor(() => {
      expect(screen.queryByRole('group', { name: 'Download of qwen3:4b' })).toBeNull();
    });
    expect({
      markup: describeSection(section()),
      focused: document.activeElement,
      cancels: devaim.cancelOllamaPull.mock.calls,
      changes: onModelsChange.mock.calls.length,
    }).toEqual({
      markup: describeOld({ status: RUNNING, announcement: 'The download of qwen3:4b is cancelled.' }),
      focused: findField(),
      cancels: [['qwen3:4b']],
      changes: 0,
    });
  });

  it.each([
    { label: 'gives the focus to the field when a download ends while its Cancel holds it', focus: 'cancel', focused: 'field' },
    { label: 'leaves the focus where it is when a download ends while it is elsewhere', focus: 'pill', focused: 'pill' },
  ])('$label', async ({ focus, focused }) => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    await drawLocalModelsRead({ pullOllamaModel: call });
    await askDownload('qwen3:4b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const pill = screen.getByRole('button', { name: 'gpt-oss:20b' });
    if (focus === 'cancel') screen.getByRole('button', { name: 'Cancel the download of qwen3:4b' }).focus();
    else pill.focus();

    answers[0]?.resolve('downloaded');

    await screen.findByText('downloaded · 100%');
    expect(document.activeElement).toBe(focused === 'field' ? findField() : pill);
  });

  it('leaves the focus on the Cancel of a download that runs while its progress is drawn, or another download ends', async () => {
    const { call, answers } = answerWhenTold<[string], PullResult>();
    const { devaim } = await drawLocalModelsRead({ pullOllamaModel: call });
    await askDownload('qwen3:4b');
    await askDownload('llama3.2:3b');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    const cancel = screen.getByRole('button', { name: 'Cancel the download of qwen3:4b' });
    cancel.focus();

    emitProgress(devaim, 'qwen3:4b', 'pulling layer', 2, 5);
    await screen.findByText('pulling layer · 40%');
    const whileProgressing = document.activeElement;
    answers[1]?.resolve('downloaded');
    await screen.findByText('llama3.2:3b is downloaded.');

    expect({ whileProgressing, once: document.activeElement }).toEqual({ whileProgressing: cancel, once: cancel });
  });

  it.each([
    { label: 'the switch', status: STOPPED, next: RUNNING, find: () => findSwitch() },
    // A read that changes a field the section does not show, so that the section is drawn again.
    {
      label: 'Start',
      status: STOPPED,
      next: { ...STOPPED, pullingModels: ['qwen3:4b'] },
      find: () => screen.getByRole('button', { name: 'Start Ollama' }),
    },
    {
      label: 'Install',
      status: MISSING,
      next: { ...MISSING, pullingModels: ['qwen3:4b'] },
      find: () => screen.getByRole('button', { name: 'Install Ollama' }),
    },
    {
      label: 'the Delete of a model',
      status: RUNNING,
      next: { ...RUNNING, models: [LLAMA, QWEN] },
      find: () =>
        within(screen.getAllByRole('listitem').find((item) => item.textContent.startsWith('qwen3:4b')) ?? document.body).getByRole(
          'button',
        ),
    },
  ])('keeps the focus on $label while the status is read again, as the user approved', async ({ status, next, find }) => {
    const fetchOllamaStatus = vi.fn<() => Promise<OllamaStatus>>().mockResolvedValueOnce(status).mockResolvedValue(next);
    const { app } = await drawLocalModelsRead({ fetchOllamaStatus });
    find().focus();

    await readOllamaStatusAgain(app.data.queryClient);
    await nextTick();

    expect(document.activeElement).toBe(find());
  });

  it('says why a download failed and takes it away, the status line still on its start, as the old section', async () => {
    const { section, onModelsChange } = await drawLocalModelsRead({
      pullOllamaModel: () => Promise.reject(new Error('pull model manifest: file does not exist')),
    });

    await askDownload('missing-model');

    await screen.findByText('pull model manifest: file does not exist');
    expect({ markup: describeSection(section()), changes: onModelsChange.mock.calls.length, focused: document.activeElement }).toEqual({
      markup: describeOld({
        status: RUNNING,
        downloadError: 'pull model manifest: file does not exist',
        announcement: 'Downloading missing-model…',
      }),
      changes: 0,
      focused: screen.getByRole('button', { name: 'Download' }),
    });
  });

  it.each([
    { label: 'stopped', status: STOPPED },
    { label: 'not installed', status: MISSING },
  ])('refuses a download while Ollama is $label, and says to start it first, as the old section', async ({ status }) => {
    const pullOllamaModel = vi.fn<InvokeApi['pullOllamaModel']>();
    const { section } = await drawLocalModelsRead({ fetchOllamaStatus: () => Promise.resolve(status), pullOllamaModel });

    await askDownload('qwen3:4b');

    await screen.findByText('Start Ollama first.');
    expect({ markup: describeSection(section()), pulls: pullOllamaModel.mock.calls, focused: document.activeElement }).toEqual({
      markup: describeOld({ status, downloadError: 'Start Ollama first.' }),
      pulls: [],
      focused: screen.getByRole('button', { name: 'Download' }),
    });
  });

  it('refuses a download before Ollama is read, as the old section', async () => {
    const { call: fetchOllamaStatus } = answerWhenTold<[], OllamaStatus>();
    const pullOllamaModel = vi.fn<InvokeApi['pullOllamaModel']>();
    const { section } = await drawLocalModels({ fetchOllamaStatus, pullOllamaModel });

    await askDownload('qwen3:4b');

    await screen.findByText('Start Ollama first.');
    expect({ markup: describeSection(section()), pulls: pullOllamaModel.mock.calls }).toEqual({
      markup: describeOld({ downloadError: 'Start Ollama first.' }),
      pulls: [],
    });
  });

  it('replaces what the field holds with a suggested model, and keeps the name in the field once downloaded', async () => {
    await drawLocalModelsRead({ pullOllamaModel: () => Promise.resolve('downloaded') });
    await userEvent.type(findField(), 'typed');

    await userEvent.click(screen.getByRole('button', { name: 'qwen3-coder:30b' }));
    const filled = findField().value;
    await userEvent.click(screen.getByRole('button', { name: 'Download' }));
    await screen.findByText('qwen3-coder:30b is downloaded.');

    expect({ filled, kept: findField().value }).toEqual({ filled: 'qwen3-coder:30b', kept: 'qwen3-coder:30b' });
  });

  it('fills the field with a suggested model, and downloads what the field holds, trimmed, on Enter', async () => {
    const pullOllamaModel = vi.fn<InvokeApi['pullOllamaModel']>(() => new Promise(() => undefined));
    await drawLocalModelsRead({ pullOllamaModel });

    await userEvent.click(screen.getByRole('button', { name: 'llama3.2:3b' }));
    const filled = findField().value;
    await userEvent.type(findField(), '  {Enter}');

    await vi.waitFor(() => {
      expect(pullOllamaModel).toHaveBeenCalledOnce();
    });
    expect({ filled, typed: findField().value, pulls: pullOllamaModel.mock.calls }).toEqual({
      filled: 'llama3.2:3b',
      typed: 'llama3.2:3b  ',
      pulls: [['llama3.2:3b']],
    });
  });

  it('asks nothing for a field of blanks, and keeps the error it shows, as the old section', async () => {
    const pullOllamaModel = vi.fn<InvokeApi['pullOllamaModel']>();
    await drawLocalModelsRead({ fetchOllamaStatus: () => Promise.resolve(STOPPED), pullOllamaModel });
    await askDownload('qwen3:4b');
    const alert = await screen.findByText('Start Ollama first.');

    await askDownload('   ');

    expect({ isShown: alert.isConnected && !alert.hidden, pulls: pullOllamaModel.mock.calls }).toEqual({ isShown: true, pulls: [] });
  });

  it('says each error again in an alert drawn afresh, even in the same words, as the old section wrote it again', async () => {
    await drawLocalModelsRead({ fetchOllamaStatus: () => Promise.resolve(STOPPED) });
    await askDownload('qwen3:4b');
    const first = await screen.findByRole('alert', { name: '' });

    await askDownload('qwen3:4b');

    const second = screen.getAllByRole('alert').find((alert) => alert.textContent === 'Start Ollama first.');
    expect({ isFirstGone: !first.isConnected, isSecondShown: second?.hidden === false }).toEqual({
      isFirstGone: true,
      isSecondShown: true,
    });
  });

  it('says each new status of the downloads again, even in the same words, as the old section wrote it again', async () => {
    const { section } = await drawLocalModelsRead({ pullOllamaModel: () => Promise.resolve('cancelled') });
    const findStatus = () => section().querySelector('.visually-hidden[role="status"]');
    await askDownload('qwen3:4b');
    await vi.waitFor(() => {
      expect(findStatus()?.textContent).toBe('The download of qwen3:4b is cancelled.');
    });
    const status = findStatus();
    const first = status?.firstChild;

    await askDownload('qwen3:4b');
    await vi.waitFor(() => {
      expect(findStatus()?.firstChild).not.toBe(first);
    });

    expect({ text: findStatus()?.textContent, isStatusKept: findStatus() === status }).toEqual({
      text: 'The download of qwen3:4b is cancelled.',
      isStatusKept: true,
    });
  });

  it('deletes a model once the main process confirms it, shows the models read again, and has the old window list the models again', async () => {
    const fetchOllamaStatus = vi
      .fn<() => Promise<OllamaStatus>>()
      .mockResolvedValueOnce(RUNNING)
      .mockResolvedValue({ ...RUNNING, models: [LLAMA] });
    const deleteOllamaModel = vi.fn(() => Promise.resolve(true));
    const { onModelsChange } = await drawLocalModelsRead({ fetchOllamaStatus, deleteOllamaModel });
    const qwen = within(screen.getByRole('list', { name: 'Models on this computer' })).getAllByRole('listitem')[0];

    await userEvent.click(within(qwen ?? document.body).getByRole('button', { name: 'Delete' }));

    await vi.waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
    });
    const focused = document.activeElement;
    expect({
      deletions: deleteOllamaModel.mock.calls,
      changes: onModelsChange.mock.calls.length,
      isFocusLost: focused === document.body || !focused?.isConnected,
    }).toEqual({
      deletions: [['qwen3:4b']],
      changes: 1,
      isFocusLost: true,
    });
  });

  it('keeps a model when its deletion is not confirmed: it reads nothing, and tells the old window nothing', async () => {
    const deleteOllamaModel = vi.fn(() => Promise.resolve(false));
    const { devaim, section, onModelsChange } = await drawLocalModelsRead({ deleteOllamaModel });

    const llama = screen.getAllByRole('button', { name: 'Delete' })[1];
    await userEvent.click(llama ?? document.body);

    await vi.waitFor(() => {
      expect(deleteOllamaModel).toHaveBeenCalledOnce();
    });
    await nextTick();
    expect({
      markup: describeSection(section()),
      deletions: deleteOllamaModel.mock.calls,
      reads: devaim.fetchOllamaStatus.mock.calls.length,
      changes: onModelsChange.mock.calls.length,
      isFocusKept: document.activeElement === llama,
    }).toEqual({ markup: describeOld({ status: RUNNING }), deletions: [['llama3.2:3b']], reads: 1, changes: 0, isFocusKept: true });
  });

  it('says why a deletion failed, as the old section, and shows the models read again, as every Vue screen after a failed change', async () => {
    const fetchOllamaStatus = vi
      .fn<() => Promise<OllamaStatus>>()
      .mockResolvedValueOnce(RUNNING)
      .mockResolvedValue({ ...RUNNING, models: [LLAMA] });
    const failure = new Error(`Ollama answered 404: {"error":"model 'qwen3:4b' not found"}`);
    const { section, onModelsChange } = await drawLocalModelsRead({ fetchOllamaStatus, deleteOllamaModel: () => Promise.reject(failure) });

    await userEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0] ?? document.body);

    await screen.findByText(failure.message);
    await vi.waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
    });
    const focused = document.activeElement;
    expect({
      markup: describeSection(section()),
      changes: onModelsChange.mock.calls.length,
      isFocusLost: focused === document.body || !focused?.isConnected,
    }).toEqual({
      markup: describeOld({ status: { ...RUNNING, models: [LLAMA] }, downloadError: failure.message }),
      changes: 0,
      isFocusLost: true,
    });
  });

  it('keeps the error of a download once a deletion is done, as the old section', async () => {
    const { section } = await drawLocalModelsRead({
      pullOllamaModel: () => Promise.reject(new Error('pull model manifest: file does not exist')),
      deleteOllamaModel: () => Promise.resolve(true),
    });
    await askDownload('missing-model');
    await screen.findByText('pull model manifest: file does not exist');

    await userEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0] ?? document.body);

    await vi.waitFor(() => {
      expect(describeSection(section())).toEqual(
        describeOld({
          status: RUNNING,
          downloadError: 'pull model manifest: file does not exist',
          announcement: 'Downloading missing-model…',
        }),
      );
    });
  });

  it('reads the status again each time the settings view shows the section, and shows what it reads', async () => {
    const fetchOllamaStatus = vi.fn<() => Promise<OllamaStatus>>().mockResolvedValueOnce(RUNNING).mockResolvedValue(STOPPED);
    const { app, section } = await drawLocalModelsRead({ fetchOllamaStatus });

    await readOllamaStatusAgain(app.data.queryClient);

    await screen.findByText('Not running');
    expect(describeSection(section())).toEqual(describeOld({ status: STOPPED }));
  });

  it('keeps what it shows when a read of the status fails, as the old section', async () => {
    const fetchOllamaStatus = vi
      .fn<() => Promise<OllamaStatus>>()
      .mockResolvedValueOnce(RUNNING)
      .mockRejectedValue(new Error('Ollama answered 500'));
    const { app, section } = await drawLocalModelsRead({ fetchOllamaStatus });

    await readOllamaStatusAgain(app.data.queryClient);

    expect({ reads: fetchOllamaStatus.mock.calls.length, markup: describeSection(section()) }).toEqual({
      reads: 2,
      markup: describeOld({ status: RUNNING }),
    });
  });
});

describe('the switch of LocalModelsView', () => {
  it('turns Ollama off: the switch cannot be pressed while saved, the Off pill shows once saved, the switch takes the focus back, and the old window lists the models again', async () => {
    const { call, answers } = answerWhenTold<[string, boolean], Settings>();
    const { section, onModelsChange } = await drawLocalModelsRead({ setProviderEnabled: call });

    await userEvent.click(findSwitch());
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileSaved = {
      isOn: findSwitch().checked,
      disabled: findSwitch().disabled,
      off: screen.queryByText('Off'),
      changes: onModelsChange.mock.calls.length,
    };
    answers[0]?.resolve(OFF);

    await screen.findByText('Off');
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(findSwitch());
    });
    expect({
      whileSaved,
      markup: describeSection(section()),
      isOn: findSwitch().checked,
      changes: onModelsChange.mock.calls.length,
      calls: call.mock.calls,
    }).toEqual({
      whileSaved: { isOn: false, disabled: true, off: null, changes: 0 },
      markup: describeOld({ status: RUNNING, isOff: true }),
      isOn: false,
      changes: 1,
      calls: [['ollama', false]],
    });
  });

  it('turns the switch back, says why, and gives it the focus back when it cannot be saved, as the old section', async () => {
    const { section, onModelsChange } = await drawLocalModelsRead({
      setProviderEnabled: () => Promise.reject(new Error('EACCES: permission denied')),
      fetchSettings: () => Promise.resolve(ON),
    });

    await userEvent.click(findSwitch());

    await screen.findByText('EACCES: permission denied');
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(findSwitch());
    });
    expect({ markup: describeSection(section()), isOn: findSwitch().checked, changes: onModelsChange.mock.calls.length }).toEqual({
      markup: describeOld({ status: RUNNING, switchError: 'EACCES: permission denied' }),
      isOn: true,
      changes: 0,
    });
  });

  it('forgets why the switch was not saved once the user changes it again', async () => {
    const setProviderEnabled = vi
      .fn<InvokeApi['setProviderEnabled']>()
      .mockRejectedValueOnce(new Error('EACCES: permission denied'))
      .mockResolvedValue(OFF);
    await drawLocalModelsRead({ setProviderEnabled, fetchSettings: () => Promise.resolve(ON) });
    await userEvent.click(findSwitch());
    await screen.findByText('EACCES: permission denied');

    await userEvent.click(findSwitch());

    await screen.findByText('Off');
    expect(screen.queryByText('EACCES: permission denied')).toBeNull();
  });

  it('follows the settings another screen writes: the switch and the Off pill', async () => {
    const { app, section } = await drawLocalModelsRead({ fetchOllamaStatus: () => Promise.resolve(STOPPED) });

    writeSettings(app.data.queryClient, OFF);

    await screen.findByText('Off');
    expect({ markup: describeSection(section()), isOn: findSwitch().checked }).toEqual({
      markup: describeOld({ status: STOPPED, isOff: true }),
      isOn: false,
    });
  });
});

describe('the terminal of LocalModelsView', () => {
  it('installs Ollama in the terminal under the section, under its steps, and reads the status again once it ends', async () => {
    const fetchOllamaStatus = vi.fn<() => Promise<OllamaStatus>>().mockResolvedValueOnce(MISSING).mockResolvedValue(STOPPED);
    const { devaim } = await drawLocalModelsRead({ fetchOllamaStatus });

    await userEvent.click(screen.getByRole('button', { name: 'Install Ollama' }));
    await vi.waitUntil(() => devaim.startTerminal.mock.calls.length === 1);
    const steps = screen.getByRole('region', { name: 'Terminal' }).querySelector('p')?.textContent;
    devaim.emit('terminalExit', { sessionId: 'global:ollama-install', launchId: 1, exitCode: 0 });

    await screen.findByRole('button', { name: 'Start Ollama' });
    expect({
      steps,
      starts: devaim.startTerminal.mock.calls.map(([{ projectId, kind }]) => ({ projectId, kind })),
      reads: fetchOllamaStatus.mock.calls.length,
    }).toEqual({
      steps: 'devaim installs Ollama. It may ask for your password.',
      starts: [{ projectId: null, kind: 'ollama-install' }],
      reads: 2,
    });
  });

  it('starts Ollama in the terminal under its steps, and reads the status again a moment later, then once it ends', async () => {
    const fetchOllamaStatus = vi.fn<() => Promise<OllamaStatus>>().mockResolvedValueOnce(STOPPED).mockResolvedValue(RUNNING);
    const { devaim } = await drawLocalModelsRead({ fetchOllamaStatus });
    const timeouts = vi.spyOn(globalThis, 'setTimeout');

    await userEvent.click(screen.getByRole('button', { name: 'Start Ollama' }));
    await vi.waitUntil(() => devaim.startTerminal.mock.calls.length === 1);
    const steps = screen.getByRole('region', { name: 'Terminal' }).querySelector('p')?.textContent;
    const check = timeouts.mock.calls.find(([, delay]) => delay === 2500);
    const readsBefore = fetchOllamaStatus.mock.calls.length;
    (check?.[0] as (() => void) | undefined)?.();
    await screen.findByText('Running');
    devaim.emit('terminalExit', { sessionId: 'global:ollama-serve', launchId: 1, exitCode: 1 });

    await vi.waitFor(() => {
      expect(fetchOllamaStatus).toHaveBeenCalledTimes(3);
    });
    expect({ steps, starts: devaim.startTerminal.mock.calls.map(([{ projectId, kind }]) => ({ projectId, kind })), readsBefore }).toEqual({
      steps: 'Ollama runs here while devaim is open.',
      starts: [{ projectId: null, kind: 'ollama-serve' }],
      readsBefore: 1,
    });
  });

  it('stops waiting to read the status again once the section goes', async () => {
    const { app } = await drawLocalModelsRead({ fetchOllamaStatus: () => Promise.resolve(STOPPED) });
    const timeouts = vi.spyOn(globalThis, 'setTimeout');
    const clears = vi.spyOn(globalThis, 'clearTimeout');
    await userEvent.click(screen.getByRole('button', { name: 'Start Ollama' }));
    const checkIndex = timeouts.mock.calls.findIndex(([, delay]) => delay === 2500);
    const check = timeouts.mock.results[checkIndex]?.value as unknown;

    app.app.unmount();

    expect(clears.mock.calls.some(([cleared]) => cleared === check)).toBe(true);
  });

  it.each([
    { label: 'install', status: MISSING, button: 'Install Ollama' },
    { label: 'start', status: STOPPED, button: 'Start Ollama' },
  ])('cannot $label Ollama while it is turned off', async ({ status, button }) => {
    const { devaim } = await drawLocalModelsRead({ fetchOllamaStatus: () => Promise.resolve(status) }, { settings: OFF });

    await userEvent.click(screen.getByRole('button', { name: button }));

    expect(devaim.startTerminal).not.toHaveBeenCalled();
  });
});

describe('the accessibility of LocalModelsView', () => {
  it('has no violation before Ollama is read, running with a download and errors, stopped, missing or turned off', async () => {
    const { call, answers } = answerWhenTold<[], OllamaStatus>();
    const { host } = await drawLocalModels({ fetchOllamaStatus: call, pullOllamaModel: () => new Promise(() => undefined) });
    const before = await listAxeViolations(host);
    answers[0]?.resolve(RUNNING);
    await screen.findByRole('heading', { name: 'Ollama' });
    await askDownload('qwen3:4b');
    await askDownload('qwen3:4b');
    await screen.findByText('qwen3:4b is already downloading.');
    const running = await listAxeViolations(host);

    const others: Record<string, unknown> = {};
    for (const [label, status, settings] of [
      ['stopped', STOPPED, ON],
      ['missing', MISSING, ON],
      ['off', STOPPED, OFF],
    ] as const) {
      document.body.replaceChildren();
      const drawn = await drawLocalModelsRead({ fetchOllamaStatus: () => Promise.resolve(status) }, { settings });
      others[label] = await listAxeViolations(drawn.host);
    }

    expect({ before, running, ...others }).toEqual({ before: [], running: [], stopped: [], missing: [], off: [] });
  });
});
