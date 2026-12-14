import { Crepe } from '@milkdown/crepe';
import { replaceAll } from '@milkdown/kit/utils';
import { devaim } from './api.ts';
import { buildCodeBlockTheme, followCodeBlockTheme } from './code-block-theme.ts';
import { onDevaimFileChanged, watchDevaimFile } from './devaim-file-feed.ts';
import { type Child, buildButton, buildMutedText, buildToolbar, h, setChildren } from './dom.ts';
import { formatError } from './format.ts';
import { t } from './i18n.ts';
import { renderMarkdown, routeLinksToBrowser } from './markdown.ts';
import type { Panel } from './panel.ts';

const SAVE_DELAY_MS = 600;

export function createMarkdownFilePanel({
  projectId,
  fileName,
  title,
  emptyText,
  actions = [],
}: {
  projectId: string;
  fileName: string;
  title: string;
  emptyText: string;
  actions?: Child[];
}): Panel {
  const article = h('article', { class: 'markdown-body' });
  routeLinksToBrowser(article);
  const element = h(
    'div',
    { class: 'doc-panel' },
    buildToolbar(title, actions),
    h('div', { class: 'doc-scroll' }, h('div', { class: 'doc-page' }, article)),
  );
  const dispose = watchDevaimFile(projectId, fileName, (content) => {
    if (content === null) setChildren(article, buildMutedText(emptyText));
    else renderMarkdown(article, content);
  });
  return { element, dispose };
}

export function createMarkdownEditor({
  projectId,
  fileName,
  placeholder,
  onSaved,
}: {
  projectId: string;
  fileName: string;
  placeholder: string;
  onSaved?: () => void;
}): Panel {
  const editorRoot = h('div', { class: 'doc-editor-root' });
  const saveState = h('span', { class: 'muted', role: 'status' }, t('Loading…'));
  const conflictBanner = h('div', { class: 'banner', hidden: true });
  const element = h(
    'div',
    { class: 'doc-panel' },
    buildToolbar(`.devaim/${fileName}`, saveState),
    conflictBanner,
    h('div', { class: 'doc-scroll' }, h('div', { class: 'doc-page doc-page-editable' }, editorRoot)),
  );
  let crepe: Crepe | null = null;
  let savedMarkdown = '';
  let editorMarkdown = '';
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | null = null;
  let stopFollowingTheme: (() => void) | null = null;
  mount().catch((error: unknown) => setSaveState(t('Could not open the file: {error}', { error: formatError(error) })));
  return { element, dispose };

  async function mount(): Promise<void> {
    savedMarkdown = (await devaim.readDevaimFile(projectId, fileName)) ?? '';
    editorMarkdown = savedMarkdown;
    crepe = new Crepe({
      root: editorRoot,
      defaultValue: savedMarkdown,
      features: { [Crepe.Feature.TopBar]: true, [Crepe.Feature.Latex]: false },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: placeholder },
        [Crepe.Feature.CodeMirror]: { theme: buildCodeBlockTheme() },
      },
    });
    crepe.on((listener) =>
      listener.markdownUpdated((_context, markdown) => {
        editorMarkdown = markdown;
        scheduleSave();
      }),
    );
    await crepe.create();
    stopFollowingTheme = followCodeBlockTheme(crepe);
    unsubscribe = onDevaimFileChanged(projectId, fileName, handleFileChange);
    setSaveState(t('Saved'));
  }

  async function dispose(): Promise<void> {
    clearTimeout(saveTimer);
    if (editorMarkdown !== savedMarkdown) await save();
    unsubscribe?.();
    stopFollowingTheme?.();
    await crepe?.destroy();
  }

  function scheduleSave(): void {
    if (editorMarkdown === savedMarkdown) return;
    setSaveState(t('Unsaved changes'));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DELAY_MS);
  }

  async function save(): Promise<void> {
    const markdown = editorMarkdown;
    try {
      await devaim.writeDevaimFile(projectId, fileName, markdown);
      savedMarkdown = markdown;
      setSaveState(editorMarkdown === savedMarkdown ? t('Saved') : t('Unsaved changes'));
      onSaved?.();
    } catch (error) {
      setSaveState(t('Not saved: {error}', { error: formatError(error) }));
    }
  }

  function handleFileChange(content: string | null): void {
    if (content === null || content === savedMarkdown || content === editorMarkdown) return;
    if (editorMarkdown === savedMarkdown) loadFileContent(content, t('Updated by the agent'));
    else showConflict(content);
  }

  function loadFileContent(content: string, state: string): void {
    if (!crepe) return;
    clearTimeout(saveTimer);
    conflictBanner.hidden = true;
    crepe.editor.action(replaceAll(content));
    savedMarkdown = crepe.getMarkdown();
    editorMarkdown = savedMarkdown;
    setSaveState(state);
  }

  function showConflict(content: string): void {
    setChildren(
      conflictBanner,
      h('span', {}, t('The agent changed this file while you were editing it.')),
      buildButton(t('Load the agent version'), () => loadFileContent(content, t('Loaded the agent version'))),
      buildButton(
        t('Keep my version'),
        () => {
          conflictBanner.hidden = true;
          save();
        },
        { variant: 'quiet' },
      ),
    );
    conflictBanner.hidden = false;
  }

  function setSaveState(state: string): void {
    saveState.textContent = state;
  }
}
