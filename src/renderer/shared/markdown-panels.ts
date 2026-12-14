import { Crepe } from '@milkdown/crepe';
import type { ListenerManager } from '@milkdown/kit/plugin/listener';
import { replaceAll } from '@milkdown/kit/utils';
import { devaim } from './api.ts';
import { buildCodeBlockTheme, followCodeBlockTheme } from './code-block-theme.ts';
import { onDevaimFileChanged, watchDevaimFile } from './devaim-file-feed.ts';
import { type Child, buildButton, buildMutedText, buildToolbar, h, setChildren } from './dom.ts';
import { formatError } from './format.ts';
import { t } from './i18n.ts';
import { renderMarkdown, routeLinksToBrowser } from './markdown.ts';
import type { Panel } from './panel.ts';

export interface MarkdownEditor extends Panel {
  saveChanges(): Promise<void>;
}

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
  resolveImageUrl,
  uploadImage,
}: {
  projectId: string;
  fileName: string;
  placeholder: string;
  onSaved?: () => void;
  resolveImageUrl?: (url: string) => string;
  uploadImage?: (file: File) => Promise<string>;
}): MarkdownEditor {
  const editorRoot = h('div', { class: 'doc-editor-root' });
  const saveState = h('span', { class: 'muted', role: 'status' }, t('shared.markdown.loading'));
  const conflictBanner = h('div', { class: 'banner', hidden: true });
  const element = h(
    'div',
    { class: 'doc-panel' },
    buildToolbar(`.devaim/${fileName}`, saveState),
    conflictBanner,
    h('div', { class: 'doc-scroll' }, h('div', { class: 'doc-page doc-page-editable' }, editorRoot)),
  );
  let crepe: Crepe | null = null;
  let editorListener: ListenerManager | null = null;
  let savedMarkdown = '';
  let editorMarkdown = '';
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | null = null;
  let stopFollowingTheme: (() => void) | null = null;
  let agentContent: string | null = null;
  mount().catch((error: unknown) => setSaveState(t('shared.markdown.openFailed', { error: formatError(error) })));
  return { element, dispose, saveChanges };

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
        [Crepe.Feature.ImageBlock]: { proxyDomURL: resolveImageUrl, onUpload: uploadImage },
      },
    });
    crepe.on((listener) => {
      editorListener = listener;
      listener.markdownUpdated((_context, markdown) => {
        editorMarkdown = markdown;
        scheduleSave();
      });
    });
    await crepe.create();
    stopFollowingTheme = followCodeBlockTheme(crepe);
    unsubscribe = onDevaimFileChanged(projectId, fileName, handleFileChange);
    setSaveState(t('shared.markdown.saved'));
  }

  async function dispose(): Promise<void> {
    editorListener?.flush();
    clearTimeout(saveTimer);
    if (editorMarkdown !== savedMarkdown) await save();
    unsubscribe?.();
    stopFollowingTheme?.();
    await crepe?.destroy();
  }

  async function saveChanges(): Promise<void> {
    editorListener?.flush();
    if (agentContent !== null) throw new Error(t('shared.markdown.agentChangedHint'));
    clearTimeout(saveTimer);
    if (editorMarkdown !== savedMarkdown) await writeMarkdown();
  }

  function scheduleSave(): void {
    if (editorMarkdown === savedMarkdown) return;
    setSaveState(t('shared.markdown.unsaved'));
    clearTimeout(saveTimer);
    if (agentContent === null) saveTimer = setTimeout(save, SAVE_DELAY_MS);
  }

  async function save(): Promise<void> {
    await writeMarkdown().catch(() => {});
  }

  async function writeMarkdown(): Promise<void> {
    const markdown = editorMarkdown;
    try {
      await devaim.writeDevaimFile(projectId, fileName, markdown);
    } catch (error) {
      const message = t('shared.markdown.saveFailed', { error: formatError(error) });
      setSaveState(message);
      throw new Error(message);
    }
    savedMarkdown = markdown;
    setSaveState(editorMarkdown === savedMarkdown ? t('shared.markdown.saved') : t('shared.markdown.unsaved'));
    onSaved?.();
  }

  function handleFileChange(content: string | null): void {
    editorListener?.flush();
    if (content === null || content === savedMarkdown || content === editorMarkdown) return;
    if (editorMarkdown === savedMarkdown) loadFileContent(content, t('shared.markdown.updatedByAgent'));
    else showConflict(content);
  }

  function loadFileContent(content: string, state: string): void {
    if (!crepe) return;
    clearTimeout(saveTimer);
    agentContent = null;
    conflictBanner.hidden = true;
    crepe.editor.action(replaceAll(content));
    savedMarkdown = crepe.getMarkdown();
    editorMarkdown = savedMarkdown;
    setSaveState(state);
  }

  function showConflict(content: string): void {
    clearTimeout(saveTimer);
    agentContent = content;
    setChildren(
      conflictBanner,
      h('span', {}, t('shared.markdown.agentChanged')),
      buildButton(t('shared.markdown.loadAgentVersion'), () => loadFileContent(content, t('shared.markdown.agentVersionLoaded'))),
      buildButton(
        t('shared.markdown.keepMine'),
        () => {
          agentContent = null;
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
