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
      reported: [['# Agent version\n\nRewritten by the agent.Draft\n']],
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
