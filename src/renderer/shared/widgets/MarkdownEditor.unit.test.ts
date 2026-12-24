import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import type { MarkdownEditorHandle } from './handles.ts';
import MarkdownEditor from './MarkdownEditor.vue';

// Milkdown writes this heading as "# Notes": its own rewrite, which is no change of the user.
const NOTES = 'Notes\n=====\n\nThe import stops at 500 users.\n';
// Milkdown reports a change a moment after it: longer than this, the change would have come.
const MILKDOWN_DELAY_MS = 400;

describe('MarkdownEditor', () => {
  it('is a text box named by its label, showing its Markdown, under a toolbar named in the window language', async () => {
    const { ready } = renderEditor({ markdown: NOTES, language: 'fr' });
    await ready();

    const textbox = screen.getByRole('textbox', { name: 'Investigation' });
    expect({
      heading: within(textbox).getByRole('heading', { level: 1 }).textContent,
      text: within(textbox).getByText('The import stops at 500 users.').tagName,
      buttons: ['Gras', 'Italique', 'Liste à puces', 'Lien', 'Tableau', 'Bloc de code', 'Citation'].filter(
        (name) => !screen.queryByRole('button', { name }),
      ),
    }).toEqual({ heading: 'Notes', text: 'P', buttons: [] });
  });

  it('shows its placeholder while empty, in the window language', async () => {
    const { ready } = renderEditor({ markdown: '', language: 'fr' });
    await ready();

    expect(
      screen.getByRole('textbox', { name: 'Investigation' }).querySelector('[data-placeholder]')?.getAttribute('data-placeholder'),
    ).toBe("Rédigez l'investigation, ou tapez / pour insérer un bloc");
  });

  it('reports no change for its own rewrite of the Markdown it is given', async () => {
    const { ready, editor, onUpdate } = renderEditor({ markdown: NOTES });
    await ready();

    editor().flush();
    await wait(MILKDOWN_DELAY_MS);

    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('reports what the user writes a moment later, as Milkdown does', async () => {
    const { ready, onUpdate } = renderEditor({ markdown: NOTES });
    await ready();

    await paste('Draft ');
    const atOnce = onUpdate.mock.calls.length;
    await wait(MILKDOWN_DELAY_MS);

    expect({ atOnce, later: onUpdate.mock.calls }).toEqual({
      atOnce: 0,
      later: [['# DraftNotes\n\nThe import stops at 500 users.\n']],
    });
  });

  it('reports what the user writes at once when flushed, and not again later', async () => {
    const { ready, editor, onUpdate } = renderEditor({ markdown: NOTES });
    await ready();

    await paste('Draft ');
    editor().flush();
    const afterFlush = [...onUpdate.mock.calls];
    await wait(MILKDOWN_DELAY_MS);

    expect({ afterFlush, later: onUpdate.mock.calls }).toEqual({
      afterFlush: [['# DraftNotes\n\nThe import stops at 500 users.\n']],
      later: [['# DraftNotes\n\nThe import stops at 500 users.\n']],
    });
  });

  it('reports the last change of the user before it goes', async () => {
    const view = renderEditor({ markdown: NOTES });
    await view.ready();

    await paste('Draft ');
    view.unmount();

    expect(view.onUpdate.mock.calls).toEqual([['# DraftNotes\n\nThe import stops at 500 users.\n']]);
  });

  it('shows a new Markdown from outside without reporting it back, then reports the changes made to it', async () => {
    const { ready, editor, model, onUpdate } = renderEditor({ markdown: NOTES });
    await ready();

    model.value = 'Agent version\n=============\n\nRewritten by the agent.\n';
    await nextTick();
    editor().flush();
    await wait(MILKDOWN_DELAY_MS);
    const shown = screen.getByRole('heading', { level: 1 }).textContent;
    const reportedBack = onUpdate.mock.calls.length;
    await paste('Draft ');
    editor().flush();

    expect({ shown, reportedBack, reported: onUpdate.mock.calls }).toEqual({
      shown: 'Agent version',
      reportedBack: 0,
      // The cursor stays where it was, at the start.
      reported: [['# DraftAgent version\n\nRewritten by the agent.\n']],
    });
  });

  it('shows the Markdown given while Milkdown was drawing it, without reporting it back', async () => {
    const { ready, editor, model, onUpdate } = renderEditor({ markdown: NOTES });

    model.value = 'Agent version\n=============\n';
    await ready();
    editor().flush();
    await wait(MILKDOWN_DELAY_MS);

    expect({ shown: screen.getByRole('heading', { level: 1 }).textContent, reported: onUpdate.mock.calls }).toEqual({
      shown: 'Agent version',
      reported: [],
    });
  });

  it('keeps the blocks that a new Markdown from outside leaves as they are', async () => {
    const { ready, model } = renderEditor({ markdown: '# Notes\n\nFirst.\n\nLast.\n' });
    await ready();
    const kept = [screen.getByRole('heading', { level: 1 }), screen.getByText('First.'), screen.getByText('Last.')];

    model.value = '# Notes\n\nFirst.\n\nBetween.\n\nLast.\n';
    await nextTick();

    expect({ isKept: kept.map((element) => element.isConnected), isAdded: screen.queryByText('Between.') !== null }).toEqual({
      isKept: [true, true, true],
      isAdded: true,
    });
  });

  it('reports a change that takes back by hand what came from outside', async () => {
    const { ready, editor, model, onUpdate } = renderEditor({ markdown: 'Notes.\n' });
    await ready();
    model.value = 'DraftNotes.\n';
    await nextTick();

    await eraseFirst('Draft');
    editor().flush();

    expect(onUpdate.mock.calls).toEqual([['Notes.\n']]);
  });

  it('undoes what the user did only, and not a new Markdown from outside', async () => {
    const { ready, editor, model, onUpdate } = renderEditor({ markdown: 'First.\n\nLast.\n' });
    await ready();
    await paste('Draft ');
    editor().flush();

    model.value = 'DraftFirst.\n\nLast.\n\nFrom the agent.\n';
    await nextTick();
    undo();
    editor().flush();

    expect(onUpdate.mock.calls.at(-1)).toEqual(['First.\n\nLast.\n\nFrom the agent.\n']);
  });

  it('loads a Markdown without reporting it back, and undoes it, even at once', async () => {
    const { ready, editor, model, onUpdate } = renderEditor({ markdown: 'Mine.\n' });
    await ready();

    editor().load('From the agent.\n');
    model.value = 'From the agent.\n';
    await nextTick();
    const loaded = textbox().textContent;
    editor().flush();
    const reportedBack = onUpdate.mock.calls.length;
    undo();
    editor().flush();

    expect({ loaded, reportedBack, reported: onUpdate.mock.calls }).toEqual({
      loaded: 'From the agent.',
      reportedBack: 0,
      reported: [['Mine.\n']],
    });
  });

  it('leaves the blocks that the user does not edit as they were given', async () => {
    const rest = '---\ntitle: x\n---\n\n* one\n* two\n\n|a|b|\n|-|-|\n|1|2|\n';
    const { ready, editor, onUpdate } = renderEditor({ markdown: `Notes\n=====\n\n${rest}` });
    await ready();

    await paste('Draft ');
    editor().flush();

    expect(onUpdate.mock.calls).toEqual([[`# DraftNotes\n\n${rest}`]]);
  });

  it.each([
    { markdown: 'One\n\n![Shot](a.png)\n\nThree\n', expected: 'One\n\n![Shot](a.png)\n\nNewThree\n', place: 'the text after it' },
    { markdown: 'One\n\n![Shot](a.png)\n', expected: 'OneNew\n\n![Shot](a.png)\n', place: 'the text before it, with none after' },
  ])('puts the cursor in $place when it shows an image, which the next key would replace', async ({ markdown, expected }) => {
    const { ready, editor, onUpdate } = renderEditor({ markdown });
    await ready();

    editor().showPlace({ block: 1, progress: 0 });
    await paste('New ');
    editor().flush();

    expect(onUpdate.mock.calls).toEqual([[expected]]);
  });

  it('gives the focus to its text box', async () => {
    const { ready, editor } = renderEditor({ markdown: NOTES });
    await ready();

    editor().focus();

    expect(document.activeElement).toBe(textbox());
  });

  it('stays silent when removed before Milkdown is drawn, and does not follow the color scheme', async () => {
    const listeners = followColorSchemeListeners();
    const view = renderEditor({ markdown: NOTES });

    view.unmount();
    await wait(MILKDOWN_DELAY_MS);

    expect({ ready: view.onReady.mock.calls.length, reported: view.onUpdate.mock.calls, following: listeners.size }).toEqual({
      ready: 0,
      reported: [],
      following: 0,
    });
  });

  it('stops following the color scheme once removed', async () => {
    const listeners = followColorSchemeListeners();
    const view = renderEditor({ markdown: NOTES });
    await view.ready();
    const following = listeners.size;

    view.unmount();

    expect({ following, after: listeners.size }).toEqual({ following: 1, after: 0 });
  });

  it('has no accessibility violation', async () => {
    const { ready } = renderEditor({ markdown: NOTES });
    await ready();

    expect(await listAxeViolations(document.body)).toEqual([]);
  });
});

const textbox = () => screen.getByRole('textbox', { name: 'Investigation' });

function undo(): void {
  textbox().dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
}

// Selects the first letters of the document, and deletes them.
async function eraseFirst(letters: string): Promise<void> {
  textbox().focus();
  const start = textbox().querySelector('p')?.firstChild;
  if (!start) throw new Error('The document is empty.');
  document.getSelection()?.setBaseAndExtent(start, 0, start, letters.length);
  document.dispatchEvent(new Event('selectionchange'));
  await userEvent.keyboard('{Backspace}');
}

// happy-dom does not write typed text in an editable element, which ProseMirror reads back. ProseMirror handles a paste
// itself, at its selection: the start of the document at first, its end once the content was replaced.
async function paste(pasted: string): Promise<void> {
  screen.getByRole('textbox', { name: 'Investigation' }).focus();
  await userEvent.paste(pasted);
}

// The listeners of the color scheme, which the editor follows to paint its code blocks.
function followColorSchemeListeners(): Set<unknown> {
  const listeners = new Set<unknown>();
  const matchMedia = window.matchMedia.bind(window);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
    query === '(prefers-color-scheme: dark)'
      ? ({
          matches: false,
          media: query,
          addEventListener: (_type: string, listener: unknown) => listeners.add(listener),
          removeEventListener: (_type: string, listener: unknown) => listeners.delete(listener),
        } as unknown as MediaQueryList)
      : matchMedia(query),
  );
  return listeners;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function renderEditor({ markdown, language = 'en' }: { markdown: string; language?: Language }) {
  const editor = ref<MarkdownEditorHandle | null>(null);
  const model = ref(markdown);
  const onUpdate = vi.fn();
  const onReady = vi.fn();
  const Harness = defineComponent(
    () => () =>
      h('main', [
        h(MarkdownEditor, {
          ref: editor,
          modelValue: model.value,
          label: text('projects.workspace.investigation'),
          placeholder: text('projects.workspace.editorPlaceholder'),
          'onUpdate:modelValue': (value: string) => {
            onUpdate(value);
            model.value = value;
          },
          onReady,
        }),
      ]),
  );
  return {
    ...renderComponent(Harness, {}, { language }),
    model,
    onUpdate,
    onReady,
    ready: () =>
      vi.waitFor(() => {
        expect(onReady).toHaveBeenCalledOnce();
      }),
    editor: (): MarkdownEditorHandle => {
      if (!editor.value) throw new Error('The editor is not mounted.');
      return editor.value;
    },
  };
}
