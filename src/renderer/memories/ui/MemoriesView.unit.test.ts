import { fireEvent, screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markSettingsStale, writeSettings } from '#renderer/settings/index.ts';
import type { InvokeApi, MemoryList, NewMemory, Settings, SettingsChanges } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type MessageKey, type TranslationParams, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateMemorySummary } from '#test-support/generators/memory.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { type Markup, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { readMemoriesAgain } from '../application/queries.ts';
import MemoriesView from './MemoriesView.vue';

const HOUR = 3_600_000;
const CI = generateMemorySummary({
  fileName: 'keep-ci-green.md',
  name: 'keep-ci-green',
  description: 'Run the checks first',
  type: 'feedback',
  modifiedAt: new Date(Date.now() - 5 * HOUR).toISOString(),
});
const NOTES = generateMemorySummary({
  fileName: 'notes.md',
  name: null,
  description: 'Loose notes',
  type: null,
  modifiedAt: new Date(Date.now() - 30 * HOUR).toISOString(),
});
const LIST: MemoryList = { directory: '/home/demo/.config/devaim/memories', memories: [CI, NOTES] };
const SHARED = generateSettings({ shareMemoriesWithAgents: true });
const READ_FAILURE = new Error('EACCES: permission denied, scandir');
const NAME_TAKEN = new UserFacingError('errors.memories.nameTaken', { name: 'keep-ci-green' });

beforeEach(() => {
  // happy-dom does not hide [hidden] elements, as browsers do: axe would check what the page hides.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
});

afterEach(() => {
  document.head.replaceChildren();
});

async function drawMemories(
  calls: Partial<InvokeApi>,
  {
    settings = SHARED,
    language = 'en',
    beforeMount,
  }: { settings?: Settings; language?: Language; beforeMount?: (app: ScreenApp) => Promise<void> } = {},
) {
  const devaim = createFakeDevaim({
    listMemories: () => Promise.resolve(LIST),
    readMemory: (fileName) => Promise.resolve(`# ${fileName}`),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  writeSettings(app.data.queryClient, settings);
  await beforeMount?.(app);
  const { host } = await app.mountScreen(MemoriesView, {});
  return { app, devaim, host, section: () => host.firstElementChild as HTMLElement };
}

async function drawMemoriesRead(calls: Partial<InvokeApi> = {}, options: { settings?: Settings; language?: Language } = {}) {
  const drawn = await drawMemories(calls, options);
  await screen.findByRole('button', { name: /^keep-ci-green / });
  return drawn;
}

function findMemory(title: string): HTMLElement {
  return within(screen.getByRole('list', { name: 'Memories' })).getByRole('button', { name: new RegExp(`^${title} `) });
}

async function openMemory(title: string, fileName: string): Promise<HTMLTextAreaElement> {
  await userEvent.click(findMemory(title));
  return screen.findByRole<HTMLTextAreaElement>('textbox', { name: `Content of ${fileName}` });
}

// The markup of the old section (settings/memories-section.ts, deleted when the section moved to Vue), written from the
// old code and checked against the old section rendered in each state of this file.
interface OldMemory {
  readonly fileName: string;
  readonly title: string;
  readonly type: string | null;
  readonly description: string;
}

interface OldState {
  // The memories shown: none while the first read runs, the error of the last read, or those the search finds.
  readonly list: 'loading' | { readonly error: string } | { readonly memories: readonly OldMemory[] };
  readonly selected?: string;
  readonly directory?: string;
  readonly editor:
    | 'pick'
    | 'deleted'
    | { readonly open: string; readonly status: string }
    // The form of a new memory, with why the last create failed.
    | { readonly form: string | null };
}

const OLD_CI: OldMemory = { fileName: 'keep-ci-green.md', title: 'keep-ci-green', type: 'feedback', description: 'Run the checks first' };
const OLD_NOTES: OldMemory = { fileName: 'notes.md', title: 'notes.md', type: null, description: 'Loose notes' };
const OLD_LIST = { memories: [OLD_CI, OLD_NOTES] };

function buildOldSection(language: Language, { list, selected, directory = LIST.directory, editor }: OldState): HTMLElement {
  const render = createTextRenderer(language);
  const t = (key: MessageKey, params?: TranslationParams) => render(text(key, params));
  return element(
    'div',
    { class: 'settings-section' },
    element(
      'div',
      { class: 'card-header' },
      element('h2', { class: 'settings-section-title' }, t('settings.memories.title')),
      element('button', { class: 'button button-small', type: 'button' }, t('settings.memories.newMemory')),
    ),
    element('p', { class: 'muted' }, t('settings.memories.intro')),
    element(
      'div',
      { class: 'card switch-row' },
      element(
        'label',
        { for: 'share-memories', class: 'connector-text' },
        element('span', { class: 'connector-name' }, t('settings.memories.share')),
        element('span', { class: 'muted' }, t('settings.memories.shareHint')),
      ),
      element('input', { id: 'share-memories', class: 'switch', type: 'checkbox', role: 'switch' }),
    ),
    element('p', { class: 'field-hint mono' }, list === 'loading' ? '' : directory),
    element(
      'div',
      { class: 'memory-browser' },
      element(
        'div',
        { class: 'memory-sidebar' },
        element('input', {
          class: 'input',
          type: 'search',
          placeholder: t('settings.memories.search'),
          'aria-label': t('settings.memories.search'),
        }),
        element('ul', { class: 'memory-list', 'aria-label': t('settings.memories.title') }, ...buildOldItems()),
      ),
      element('div', { class: 'memory-editor' }, ...buildOldEditor()),
    ),
  );

  function buildOldItems(): HTMLElement[] {
    if (list === 'loading') return [];
    if ('error' in list) return [element('li', {}, element('p', { class: 'form-error', role: 'alert' }, list.error))];
    if (list.memories.length === 0) return [element('li', { class: 'muted' }, t('settings.memories.empty'))];
    return list.memories.map((memory) =>
      element(
        'li',
        {},
        element(
          'button',
          { class: memory.fileName === selected ? 'memory-item is-selected' : 'memory-item', type: 'button' },
          element(
            'span',
            { class: 'memory-item-title' },
            memory.title,
            memory.type ? element('span', { class: 'pill' }, memory.type) : null,
          ),
          element('span', { class: 'muted memory-item-description' }, memory.description),
        ),
      ),
    );
  }

  function buildOldEditor(): HTMLElement[] {
    if (editor === 'pick') return [element('p', { class: 'empty-state' }, t('settings.memories.pickMemory'))];
    if (editor === 'deleted') return [element('p', { class: 'empty-state' }, t('settings.memories.deleted'))];
    if ('open' in editor) {
      return [
        element('div', { class: 'card-header' }, element('h3', { class: 'card-title mono' }, editor.open)),
        element('textarea', {
          class: 'input textarea memory-textarea mono',
          'aria-label': t('settings.memories.contentLabel', { file: editor.open }),
          spellcheck: 'false',
        }),
        element(
          'div',
          { class: 'form-actions' },
          element('button', { class: 'button button-primary', type: 'button' }, t('common.save')),
          element('button', { class: 'button button-danger-quiet', type: 'button' }, t('common.delete')),
          element('p', { class: 'field-hint', role: 'status' }, editor.status),
        ),
      ];
    }
    const field = (id: string, label: string, control: HTMLElement) =>
      element('div', { class: 'field' }, element('label', { class: 'field-label', for: id }, label), control);
    return [
      element(
        'form',
        { class: 'settings-form' },
        element('h3', { class: 'card-title' }, t('settings.memories.newMemory')),
        field(
          'memory-name',
          t('common.name'),
          element('input', { id: 'memory-name', class: 'input mono', type: 'text', placeholder: 'run-types-sync-at-end', required: '' }),
        ),
        field(
          'memory-type',
          t('settings.memories.typeLabel'),
          element(
            'select',
            { id: 'memory-type', class: 'select' },
            ...['user', 'feedback', 'project', 'reference'].map((type) => element('option', { value: type }, type)),
          ),
        ),
        field(
          'memory-description',
          t('settings.memories.descriptionLabel'),
          element('input', {
            id: 'memory-description',
            class: 'input',
            type: 'text',
            placeholder: t('settings.memories.descriptionPlaceholder'),
            required: '',
          }),
        ),
        field(
          'memory-body',
          t('settings.memories.memoryLabel'),
          element('textarea', {
            id: 'memory-body',
            class: 'input textarea',
            rows: '8',
            placeholder: t('settings.memories.contentPlaceholder'),
          }),
        ),
        editor.form === null
          ? element('div', { hidden: '' })
          : element('div', {}, element('p', { class: 'form-error', role: 'alert' }, editor.form)),
        element(
          'div',
          { class: 'form-actions' },
          element('button', { class: 'button button-primary', type: 'submit' }, t('settings.memories.create')),
        ),
      ),
    ];
  }
}

function element(tag: string, attributes: Record<string, string> = {}, ...children: Array<Node | string | null>): HTMLElement {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  created.append(...children.filter((child): child is Node | string => child !== null && child !== ''));
  return created;
}

// What the user approved: the switch is named by its label and described by its hint, and a line under it says why a
// change could not be saved.
function withApprovedChanges(section: HTMLElement, { shareStatus = '' }: { shareStatus?: string } = {}): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  const hint = changed.querySelector('.switch-row .muted');
  hint?.setAttribute('id', 'hint');
  hint?.setAttribute('aria-hidden', 'true');
  changed.querySelector('.switch-row input')?.setAttribute('aria-describedby', 'hint');
  changed.querySelector('.switch-row')?.after(element('p', { class: 'field-hint', role: 'status' }, shareStatus));
  return changed;
}

// What the Vue section changes that no one sees: the ids of the search field and of the text of the memory, which every
// control of shared/ui has, an empty state's text in a paragraph of its box, the font of the file
// name on its header rather than on the title, whose size comes from .card-title either way, the title of the form in
// a header, the hidden line of the error of each field, which BaseField draws, and the line of the error of the form
// without the box around it.
function withInvisibleChanges(section: HTMLElement): HTMLElement {
  const changed = section.cloneNode(true) as HTMLElement;
  for (const control of changed.querySelectorAll('.memory-sidebar > input, .memory-textarea')) control.setAttribute('id', 'control');
  for (const empty of changed.querySelectorAll('p.empty-state')) {
    empty.replaceWith(element('div', { class: 'empty-state' }, element('p', {}, empty.textContent)));
  }
  const fileName = changed.querySelector('.memory-editor > .card-header > .card-title.mono');
  fileName?.classList.remove('mono');
  fileName?.parentElement?.classList.add('mono');
  const formTitle = changed.querySelector('.memory-editor form > h3.card-title');
  formTitle?.replaceWith(element('div', { class: 'card-header' }, formTitle.cloneNode(true)));
  for (const control of changed.querySelectorAll('.memory-editor form .field > :is(input, select, textarea)')) {
    control.after(element('p', { id: 'error', class: 'form-error', role: 'alert', hidden: '' }));
  }
  const formError = changed.querySelector('.memory-editor form > div:not([class])');
  formError?.replaceWith(formError.firstElementChild ?? element('p', { class: 'form-error', role: 'alert', hidden: '' }));
  return changed;
}

// The ids of the old fields were fixed, those of Vue are generated: a field still names its control, as the tests by
// label check. Vue writes the classes a component is given after or before its own: the order changes nothing.
function describeSection(section: Element): Markup | null {
  return describeMarkup(section, (name, value) => {
    if (name === 'id' || name === 'for' || name === 'aria-describedby') return '(id)';
    return name === 'class' ? value.split(' ').sort().join(' ') : value;
  });
}

function describeOld(state: OldState, { language = 'en', shareStatus }: { language?: Language; shareStatus?: string } = {}) {
  return describeSection(withInvisibleChanges(withApprovedChanges(buildOldSection(language, state), { shareStatus })));
}

describe('MemoriesView', () => {
  it('draws the markup of the old section while the memories are read, then with them, with the approved and invisible changes', async () => {
    const { call: listMemories, answers } = answerWhenTold<[], MemoryList>();
    const { section } = await drawMemories({ listMemories });
    const loading = describeSection(section());

    answers[0]?.resolve(LIST);
    await screen.findByRole('button', { name: /^keep-ci-green / });

    expect({ loading, read: describeSection(section()) }).toEqual({
      loading: describeOld({ list: 'loading', editor: 'pick' }),
      read: describeOld({ list: OLD_LIST, editor: 'pick' }),
    });
  });

  it('draws the markup of the old section in French', async () => {
    const { section } = await drawMemoriesRead({}, { language: 'fr' });

    await userEvent.click(within(screen.getByRole('list', { name: 'Mémoires' })).getByRole('button', { name: /^keep-ci-green / }));
    await screen.findByRole('textbox', { name: 'Contenu de keep-ci-green.md' });

    expect(describeSection(section())).toEqual(
      describeOld(
        { list: OLD_LIST, selected: 'keep-ci-green.md', editor: { open: 'keep-ci-green.md', status: 'Modifiée il y a 5 heures' } },
        { language: 'fr' },
      ),
    );
  });

  it('finds the memories by their title or their description, and says when none is found, as the old section', async () => {
    const { section } = await drawMemoriesRead();
    const search = screen.getByRole('searchbox', { name: 'Search the memories' });

    await fireEvent.update(search, 'loose');
    const found = describeSection(section());
    await fireEvent.update(search, 'nothing like it');

    expect({ found, none: describeSection(section()) }).toEqual({
      found: describeOld({ list: { memories: [OLD_NOTES] }, editor: 'pick' }),
      none: describeOld({ list: { memories: [] }, editor: 'pick' }),
    });
  });

  it('says why the memories could not be read in their place, while the user searches and the next read runs, until a read succeeds', async () => {
    const { call: thirdRead, answers } = answerWhenTold<[], MemoryList>();
    const listMemories = vi
      .fn<() => Promise<MemoryList>>()
      .mockResolvedValueOnce(LIST)
      .mockRejectedValueOnce(READ_FAILURE)
      .mockImplementationOnce(thirdRead);
    const { app, section } = await drawMemoriesRead({ listMemories });

    await readMemoriesAgain(app.data.queryClient);
    await screen.findByRole('alert');
    const failed = describeSection(section());
    await fireEvent.update(screen.getByRole('searchbox', { name: 'Search the memories' }), 'keep');
    const searched = describeSection(section());
    void readMemoriesAgain(app.data.queryClient);
    await vi.waitUntil(() => answers.length === 1);
    const reading = describeSection(section());
    answers[0]?.resolve(LIST);

    await vi.waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    const error = describeOld({ list: { error: 'EACCES: permission denied, scandir' }, editor: 'pick' });
    expect({ failed, searched, reading }).toEqual({
      failed: error,
      // Approved: the old section showed the memories of the last read that worked again as the user searched.
      searched: error,
      reading: error,
    });
  });

  it('keeps the search when the memories are read again, and finds them among those read', async () => {
    const listMemories = vi
      .fn<() => Promise<MemoryList>>()
      .mockResolvedValueOnce(LIST)
      .mockResolvedValue({
        ...LIST,
        memories: [
          generateMemorySummary({ fileName: 'keep-going.md', name: 'keep-going', description: 'Do not stop', type: 'user' }),
          CI,
          NOTES,
        ],
      });
    const { app, section } = await drawMemoriesRead({ listMemories });
    await fireEvent.update(screen.getByRole('searchbox', { name: 'Search the memories' }), 'keep');

    await readMemoriesAgain(app.data.queryClient);
    await screen.findByRole('button', { name: /^keep-going / });

    expect({
      query: screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search the memories' }).value,
      markup: describeSection(section()),
    }).toEqual({
      query: 'keep',
      markup: describeOld({
        list: { memories: [{ fileName: 'keep-going.md', title: 'keep-going', type: 'user', description: 'Do not stop' }, OLD_CI] },
        editor: 'pick',
      }),
    });
  });

  it('opens a memory with its content, under its file name, saying when it changed, as the old section, and keeps the focus on it', async () => {
    const { section } = await drawMemoriesRead({ readMemory: () => Promise.resolve('Run npm test.\n') });

    const content = await openMemory('keep-ci-green', 'keep-ci-green.md');

    expect({
      markup: describeSection(section()),
      content: content.value,
      isFocusKept: document.activeElement === findMemory('keep-ci-green'),
    }).toEqual({
      markup: describeOld({
        list: OLD_LIST,
        selected: 'keep-ci-green.md',
        editor: { open: 'keep-ci-green.md', status: 'Changed 5 hours ago' },
      }),
      content: 'Run npm test.\n',
      // Approved: the old list was drawn again as the memory opened, and the focus fell to the page.
      isFocusKept: true,
    });
  });

  it('shows a memory with no name under its file name, with no type, and opens it', async () => {
    const { section } = await drawMemoriesRead();

    await openMemory('notes.md', 'notes.md');

    expect(describeSection(section())).toEqual(
      describeOld({ list: OLD_LIST, selected: 'notes.md', editor: { open: 'notes.md', status: 'Changed yesterday' } }),
    );
  });

  it('shows no type for a memory whose header gives an empty one, as the old section', async () => {
    const untyped = generateMemorySummary({ fileName: 'untyped.md', name: 'untyped', description: 'No type', type: '' });
    const { section } = await drawMemoriesRead({ listMemories: () => Promise.resolve({ ...LIST, memories: [CI, untyped] }) });

    expect(describeSection(section())).toEqual(
      describeOld({
        list: { memories: [OLD_CI, { fileName: 'untyped.md', title: 'untyped', type: null, description: 'No type' }] },
        editor: 'pick',
      }),
    );
  });

  it('draws each memory opened afresh, its text with no undo history and its status line new', async () => {
    await drawMemoriesRead();
    const first = await openMemory('keep-ci-green', 'keep-ci-green.md');
    const firstStatus = screen.getByText('Changed 5 hours ago');

    const second = await openMemory('notes.md', 'notes.md');

    expect({ isTextNew: second !== first, isStatusNew: screen.getByText('Changed yesterday') !== firstStatus }).toEqual({
      isTextNew: true,
      isStatusNew: true,
    });
  });

  it('saves what the user typed, busy until it ends, then says it is saved, as the old section', async () => {
    const { call: writeMemory, answers } = answerWhenTold<[string, string], undefined>();
    const { section } = await drawMemoriesRead({ writeMemory });
    const content = await openMemory('keep-ci-green', 'keep-ci-green.md');
    await fireEvent.update(content, '# keep-ci-green.md\nHow to apply: before each push.\n');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitUntil(() => answers.length === 1);
    const whileSaving = screen.getByRole('button', { name: 'Save' }).getAttribute('aria-disabled');
    answers[0]?.resolve(undefined);
    await screen.findByText('Saved.');
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('aria-disabled')).toBe(false);
    });

    expect({
      whileSaving,
      calls: writeMemory.mock.calls,
      markup: describeSection(section()),
      content: content.value,
    }).toEqual({
      // Approved: the old Save button was never busy.
      whileSaving: 'true',
      calls: [['keep-ci-green.md', '# keep-ci-green.md\nHow to apply: before each push.\n']],
      markup: describeOld({ list: OLD_LIST, selected: 'keep-ci-green.md', editor: { open: 'keep-ci-green.md', status: 'Saved.' } }),
      content: '# keep-ci-green.md\nHow to apply: before each push.\n',
    });
  });

  it('reads the memory open again when the user opens it again, which forgets what the user typed and how the save went, as the old section', async () => {
    const readMemory = vi.fn<InvokeApi['readMemory']>().mockResolvedValueOnce('First read.').mockResolvedValueOnce('Second read.');
    const { section } = await drawMemoriesRead({ readMemory, writeMemory: () => Promise.resolve() });
    const content = await openMemory('keep-ci-green', 'keep-ci-green.md');
    await fireEvent.update(content, 'Typed.');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved.');
    await fireEvent.update(screen.getByRole('textbox', { name: 'Content of keep-ci-green.md' }), 'Typed again.');

    await userEvent.click(findMemory('keep-ci-green'));
    await screen.findByText('Changed 5 hours ago');

    expect({
      content: screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Content of keep-ci-green.md' }).value,
      reads: readMemory.mock.calls.length,
      markup: describeSection(section()),
    }).toEqual({
      content: 'Second read.',
      reads: 2,
      markup: describeOld({
        list: OLD_LIST,
        selected: 'keep-ci-green.md',
        editor: { open: 'keep-ci-green.md', status: 'Changed 5 hours ago' },
      }),
    });
  });

  it('says each outcome of a save or a deletion again in the same status line, even in the same words, as the old section', async () => {
    const deleteMemory = vi.fn<InvokeApi['deleteMemory']>(() => Promise.reject(new Error('EACCES: permission denied, unlink')));
    await drawMemoriesRead({ writeMemory: () => Promise.resolve(), deleteMemory });
    await openMemory('keep-ci-green', 'keep-ci-green.md');
    const status = screen.getByText('Changed 5 hours ago');
    const said: Array<ChildNode | null> = [];

    for (const button of ['Save', 'Save', 'Delete', 'Delete']) {
      const calls = deleteMemory.mock.calls.length;
      const before = status.firstChild;
      await userEvent.click(screen.getByRole('button', { name: button }));
      await vi.waitFor(() => {
        expect(status.firstChild).not.toBe(before);
      });
      if (button === 'Delete') expect(deleteMemory.mock.calls.length).toBe(calls + 1);
      said.push(status.firstChild);
    }

    expect({
      isSameStatus: screen.getByText('EACCES: permission denied, unlink') === status,
      isEachWrittenAgain: new Set(said).size === said.length,
    }).toEqual({ isSameStatus: true, isEachWrittenAgain: true });
  });

  it('says again why the memories could not be read at each read that fails, even in the same words, as the old section', async () => {
    const listMemories = vi
      .fn<() => Promise<MemoryList>>()
      .mockResolvedValueOnce(LIST)
      .mockRejectedValue(new Error('EACCES: permission denied, scandir'));
    const { app } = await drawMemoriesRead({ listMemories });
    await readMemoriesAgain(app.data.queryClient);
    const first = await screen.findByRole('alert');

    await readMemoriesAgain(app.data.queryClient);

    await vi.waitFor(() => {
      expect(screen.getByRole('alert')).not.toBe(first);
    });
    expect(screen.getByRole('alert').textContent).toBe('EACCES: permission denied, scandir');
  });

  it('says again why a memory cannot be opened each time the user opens it, as the old section said nothing', async () => {
    await drawMemoriesRead({ readMemory: () => Promise.reject(new Error('EACCES: permission denied, open')) });
    await userEvent.click(findMemory('keep-ci-green'));
    const first = await screen.findByRole('alert');

    await userEvent.click(findMemory('keep-ci-green'));

    await vi.waitFor(() => {
      expect(screen.getByRole('alert')).not.toBe(first);
    });
    expect(screen.getByRole('alert').textContent).toBe('EACCES: permission denied, open');
  });

  it('says why a save failed in the status line, as the old section', async () => {
    const { section } = await drawMemoriesRead({
      writeMemory: () =>
        Promise.reject(new Error("Error invoking remote method 'writeMemory': Error: The memory notes.md does not exist.")),
    });
    await openMemory('notes.md', 'notes.md');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('The memory notes.md does not exist.');

    expect(describeSection(section())).toEqual(
      describeOld({ list: OLD_LIST, selected: 'notes.md', editor: { open: 'notes.md', status: 'The memory notes.md does not exist.' } }),
    );
  });

  it('says why a memory could not be opened, under its file name, as the user approved', async () => {
    await drawMemoriesRead({ readMemory: () => Promise.reject(new Error('EACCES: permission denied, open')) });

    await userEvent.click(findMemory('keep-ci-green'));
    const error = await screen.findByRole('alert');

    expect({
      heading: screen.getByRole('heading', { level: 3 }).textContent,
      error: error.textContent,
      content: screen.queryByRole('textbox', { name: /^Content of / }),
      isSelected: findMemory('keep-ci-green').classList.contains('is-selected'),
      // The file name takes the font of code, as when the memory opens.
      header: screen.getByRole('heading', { level: 3 }).parentElement?.className,
    }).toEqual({
      heading: 'keep-ci-green.md',
      error: 'EACCES: permission denied, open',
      content: null,
      isSelected: true,
      header: 'card-header mono',
    });
  });

  it('deletes the memory open once the main process confirms it, busy until then, and says so, as the old section', async () => {
    const { call: deleteMemory, answers } = answerWhenTold<[string], boolean>();
    const { section } = await drawMemoriesRead({ deleteMemory });
    await openMemory('keep-ci-green', 'keep-ci-green.md');

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await vi.waitUntil(() => answers.length === 1);
    const whileDeleting = screen.getByRole('button', { name: 'Delete' }).getAttribute('aria-disabled');
    answers[0]?.resolve(true);
    await screen.findByText('The memory was deleted.');

    expect({ whileDeleting, calls: deleteMemory.mock.calls, markup: describeSection(section()) }).toEqual({
      // Approved: the old Delete button was never busy.
      whileDeleting: 'true',
      calls: [['keep-ci-green.md']],
      markup: describeOld({ list: OLD_LIST, editor: 'deleted' }),
    });
  });

  it('keeps the memory open when its deletion is not confirmed, and says why a deletion failed, as the user approved', async () => {
    const deleteMemory = vi
      .fn<InvokeApi['deleteMemory']>()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('EACCES: permission denied, unlink'));
    const { section } = await drawMemoriesRead({ deleteMemory });
    await openMemory('keep-ci-green', 'keep-ci-green.md');

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: 'Delete' }).hasAttribute('aria-disabled')).toBe(false);
    });
    const notConfirmed = describeSection(section());
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await screen.findByText('EACCES: permission denied, unlink');

    expect({ notConfirmed, failed: describeSection(section()) }).toEqual({
      notConfirmed: describeOld({
        list: OLD_LIST,
        selected: 'keep-ci-green.md',
        editor: { open: 'keep-ci-green.md', status: 'Changed 5 hours ago' },
      }),
      failed: describeOld({
        list: OLD_LIST,
        selected: 'keep-ci-green.md',
        editor: { open: 'keep-ci-green.md', status: 'EACCES: permission denied, unlink' },
      }),
    });
  });

  it('shows the form of a new memory, with no memory selected, its Name field focused, as the old section', async () => {
    const { section } = await drawMemoriesRead();
    await openMemory('keep-ci-green', 'keep-ci-green.md');

    await userEvent.click(screen.getByRole('button', { name: 'New memory' }));
    const name = await screen.findByRole('textbox', { name: 'Name' });

    expect({
      markup: describeSection(section()),
      isNameFocused: document.activeElement === name,
      type: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Type' }).value,
    }).toEqual({
      markup: describeOld({ list: OLD_LIST, editor: { form: null } }),
      isNameFocused: true,
      type: 'user',
    });
  });

  it('draws the form afresh, empty and its Name field focused, each time the user asks for a new memory, as the old section', async () => {
    await drawMemoriesRead({ createMemory: () => Promise.reject(NAME_TAKEN) });
    await userEvent.click(screen.getByRole('button', { name: 'New memory' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'keep-ci-green');
    await userEvent.type(screen.getByRole('textbox', { name: 'Description' }), 'Again');
    await userEvent.click(screen.getByRole('button', { name: 'Create memory' }));
    await screen.findByRole('alert');

    await userEvent.click(screen.getByRole('button', { name: 'New memory' }));

    const name = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
    expect({
      name: name.value,
      description: screen.getByRole<HTMLInputElement>('textbox', { name: 'Description' }).value,
      alerts: screen.queryAllByRole('alert').map((alert) => alert.textContent),
      isNameFocused: document.activeElement === name,
    }).toEqual({ name: '', description: '', alerts: [], isNameFocused: true });
  });

  it('keeps the window where it is when the form of a new memory is sent', async () => {
    await drawMemoriesRead({ createMemory: () => Promise.reject(NAME_TAKEN) });
    await userEvent.click(screen.getByRole('button', { name: 'New memory' }));
    const sent = new Event('submit', { bubbles: true, cancelable: true });

    screen.getByRole('textbox', { name: 'Name' }).closest('form')?.dispatchEvent(sent);

    expect(sent.defaultPrevented).toBe(true);
  });

  it('creates the memory the user typed, busy until it ends, then opens it', async () => {
    const created = generateMemorySummary({
      fileName: 'release-day.md',
      name: 'release-day',
      description: 'When we release',
      type: 'project',
    });
    const { call: createMemory, answers } = answerWhenTold<[NewMemory], string>();
    const listMemories = vi
      .fn<() => Promise<MemoryList>>()
      .mockResolvedValueOnce(LIST)
      .mockResolvedValue({ ...LIST, memories: [created, CI, NOTES] });
    await drawMemoriesRead({ createMemory, listMemories, readMemory: () => Promise.resolve('On Mondays.') });
    await userEvent.click(screen.getByRole('button', { name: 'New memory' }));

    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), '  release-day ');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Type' }), 'project');
    await userEvent.type(screen.getByRole('textbox', { name: 'Description' }), ' When we release ');
    await userEvent.type(screen.getByRole('textbox', { name: 'Memory' }), ' On Mondays. ');
    await userEvent.click(screen.getByRole('button', { name: 'Create memory' }));
    await vi.waitUntil(() => answers.length === 1);
    const whileCreating = screen.getByRole('button', { name: 'Create memory' }).getAttribute('aria-disabled');
    answers[0]?.resolve('release-day.md');
    const content = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Content of release-day.md' });

    expect({
      whileCreating,
      calls: createMemory.mock.calls,
      content: content.value,
      isSelected: findMemory('release-day').classList.contains('is-selected'),
    }).toEqual({
      // Approved: the old Create button was never busy.
      whileCreating: 'true',
      // As the old form, the name only is trimmed: the main process trims what it checks of the description.
      calls: [[{ name: 'release-day', type: 'project', description: ' When we release ', body: ' On Mondays. ' }]],
      content: 'On Mondays.',
      isSelected: true,
    });
  });

  it('says why a memory could not be created, again at each failure, and keeps what the user typed, as the old section', async () => {
    const { section } = await drawMemoriesRead({ createMemory: () => Promise.reject(NAME_TAKEN) });
    await userEvent.click(screen.getByRole('button', { name: 'New memory' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'keep-ci-green');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Type' }), 'reference');
    await userEvent.type(screen.getByRole('textbox', { name: 'Description' }), 'Again');
    await userEvent.type(screen.getByRole('textbox', { name: 'Memory' }), 'Body.');

    await userEvent.click(screen.getByRole('button', { name: 'Create memory' }));
    const first = await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'Create memory' }));
    await vi.waitFor(() => {
      expect(screen.getByRole('alert')).not.toBe(first);
    });

    expect({
      markup: describeSection(section()),
      fields: ['Name', 'Description', 'Memory'].map((name) => screen.getByRole<HTMLInputElement>('textbox', { name }).value),
      type: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Type' }).value,
      isCreateFocused: document.activeElement === screen.getByRole('button', { name: 'Create memory' }),
    }).toEqual({
      markup: describeOld({ list: OLD_LIST, editor: { form: 'A memory named keep-ci-green already exists.' } }),
      fields: ['keep-ci-green', 'Again', 'Body.'],
      type: 'reference',
      isCreateFocused: true,
    });
  });

  it('creates nothing while a required field is empty, as the browser checks it', async () => {
    const createMemory = vi.fn<InvokeApi['createMemory']>();
    await drawMemoriesRead({ createMemory });
    await userEvent.click(screen.getByRole('button', { name: 'New memory' }));

    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'release-day');
    await userEvent.click(screen.getByRole('button', { name: 'Create memory' }));

    expect(createMemory).not.toHaveBeenCalled();
  });
});

describe('the switch of MemoriesView', () => {
  it.each([true, false])('shows whether the settings share the memories: %s', async (shareMemoriesWithAgents) => {
    await drawMemoriesRead({}, { settings: generateSettings({ shareMemoriesWithAgents }) });

    expect(screen.getByRole<HTMLInputElement>('switch', { name: 'Share my memories with the agents' }).checked).toBe(
      shareMemoriesWithAgents,
    );
  });

  // #183, case 2: an import that fails once it imported the memories, which turns on their sharing, only marks the
  // settings stale.
  it('follows the settings an import that failed marks stale while the section shows', async () => {
    const fetchSettings = vi.fn(() => Promise.resolve(SHARED));
    const { app } = await drawMemoriesRead({ fetchSettings }, { settings: { ...SHARED, shareMemoriesWithAgents: false } });
    const share = screen.getByRole<HTMLInputElement>('switch', { name: 'Share my memories with the agents' });
    const before = share.checked;

    await markSettingsStale(app.data.queryClient);

    await vi.waitFor(() => {
      expect(share.checked).toBe(true);
    });
    expect({ before, reads: fetchSettings.mock.calls.length }).toEqual({ before: false, reads: 1 });
  });

  it('shows the settings an import that failed marked stale before the section was first shown', async () => {
    const fetchSettings = vi.fn(() => Promise.resolve(SHARED));
    await drawMemories(
      { fetchSettings },
      { settings: { ...SHARED, shareMemoriesWithAgents: false }, beforeMount: (app) => markSettingsStale(app.data.queryClient) },
    );

    await vi.waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>('switch', { name: 'Share my memories with the agents' }).checked).toBe(true);
    });
    expect(fetchSettings).toHaveBeenCalledTimes(1);
  });

  it('saves the switch, and follows the settings another change writes', async () => {
    const updateSettings = vi.fn((changes: SettingsChanges) => Promise.resolve({ ...SHARED, ...changes } as Settings));
    const { app } = await drawMemoriesRead({ updateSettings });
    const share = screen.getByRole<HTMLInputElement>('switch', { name: 'Share my memories with the agents' });

    await userEvent.click(share);
    await vi.waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith({ shareMemoriesWithAgents: false });
    });
    const afterSave = share.checked;
    writeSettings(app.data.queryClient, { ...SHARED, shareMemoriesWithAgents: true });

    await vi.waitFor(() => {
      expect(share.checked).toBe(true);
    });
    expect(afterSave).toBe(false);
  });

  it('turns the switch back and says why when it cannot be saved, as the user approved', async () => {
    const { section } = await drawMemoriesRead({ updateSettings: () => Promise.reject(new Error('EACCES: permission denied, open')) });
    const share = screen.getByRole<HTMLInputElement>('switch', { name: 'Share my memories with the agents' });

    await userEvent.click(share);
    await screen.findByText('EACCES: permission denied, open');

    expect({ checked: share.checked, markup: describeSection(section()) }).toEqual({
      checked: true,
      markup: describeOld({ list: OLD_LIST, editor: 'pick' }, { shareStatus: 'EACCES: permission denied, open' }),
    });
  });

  it('names the switch by its label and describes it by its hint, as the user approved', async () => {
    await drawMemoriesRead();

    expect(
      screen.getByRole('switch', {
        name: 'Share my memories with the agents',
        description:
          'Agents on any model and any project read the memory index when they start, then the memories they need. It applies to agents started after the change.',
      }),
    ).toBeDefined();
  });
});

describe('the accessibility of MemoriesView', () => {
  it('has no violation while it reads, with the memories, a memory open, the form, or errors', async () => {
    const { call: firstRead, answers } = answerWhenTold<[], MemoryList>();
    const listMemories = vi.fn<() => Promise<MemoryList>>().mockImplementationOnce(firstRead).mockResolvedValue(LIST);
    const { host } = await drawMemories({ listMemories, createMemory: () => Promise.reject(NAME_TAKEN) });
    const loading = await listAxeViolations(host);
    answers[0]?.resolve(LIST);
    await screen.findByRole('button', { name: /^keep-ci-green / });
    const read = await listAxeViolations(host);
    await openMemory('keep-ci-green', 'keep-ci-green.md');
    const open = await listAxeViolations(host);
    await userEvent.click(screen.getByRole('button', { name: 'New memory' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'keep-ci-green');
    await userEvent.type(screen.getByRole('textbox', { name: 'Description' }), 'Again');
    await userEvent.click(screen.getByRole('button', { name: 'Create memory' }));
    await screen.findByRole('alert');

    expect({ loading, read, open, form: await listAxeViolations(host) }).toEqual({ loading: [], read: [], open: [], form: [] });
  });
});
