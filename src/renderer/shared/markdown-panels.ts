import { Crepe } from '@milkdown/crepe';
import type { ListenerManager } from '@milkdown/kit/plugin/listener';
import { replaceAll } from '@milkdown/kit/utils';
import { UserFacingError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { devaim } from './api.ts';
import { buildCodeBlockTheme, followCodeBlockTheme } from './code-block-theme.ts';
import { onDevaimFileChanged, watchDevaimFile } from './devaim-file-feed.ts';
import { type Child, buildButton, buildMutedText, buildToolbar, h, setChildren, setText } from './dom.ts';
import { formatError } from './format.ts';
import { resolveArticleLocalImages } from './local-images.ts';
import { renderMarkdown, routeLinksToBrowser } from './markdown.ts';
import type { Panel } from './panel.ts';
import { renderText } from './render-text.ts';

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
  imageRootPath,
  imageBaseSubpath,
}: {
  projectId: string;
  fileName: string;
  title: Text | string;
  emptyText: Text | string;
  actions?: Child[];
  imageRootPath?: string;
  imageBaseSubpath?: string;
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
    if (content === null) {
      setChildren(article, buildMutedText(emptyText));
      return;
    }
    renderMarkdown(article, content);
    if (imageRootPath) resolveArticleLocalImages(article, imageRootPath, { baseSubpath: imageBaseSubpath });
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
  placeholder: Text | string;
  onSaved?: () => void;
  resolveImageUrl?: (url: string) => string;
  uploadImage?: (file: File) => Promise<string>;
}): MarkdownEditor {
  const editorRoot = h('div', { class: 'doc-editor-root' });
  const saveState = h('span', { class: 'muted', role: 'status' }, text('shared.markdown.loading'));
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
  mount().catch((error: unknown) => setSaveState(text('shared.markdown.openFailed', { error: formatError(error) })));
  return { element, dispose, saveChanges };

  async function mount(): Promise<void> {
    savedMarkdown = (await devaim.readDevaimFile(projectId, fileName)) ?? '';
    editorMarkdown = savedMarkdown;
    crepe = new Crepe({
      root: editorRoot,
      defaultValue: savedMarkdown,
      features: { [Crepe.Feature.TopBar]: true, [Crepe.Feature.Latex]: false },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: renderText(placeholder) },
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
    setSaveState(text('shared.markdown.saved'));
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
    if (agentContent !== null) throw new UserFacingError('shared.markdown.agentChangedHint');
    clearTimeout(saveTimer);
    if (editorMarkdown !== savedMarkdown) await writeMarkdown();
  }

  function scheduleSave(): void {
    if (editorMarkdown === savedMarkdown) return;
    setSaveState(text('shared.markdown.unsaved'));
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
      const failure = new UserFacingError('shared.markdown.saveFailed', { error: formatError(error) });
      setSaveState(failure.text);
      throw failure;
    }
    savedMarkdown = markdown;
    setSaveState(editorMarkdown === savedMarkdown ? text('shared.markdown.saved') : text('shared.markdown.unsaved'));
    onSaved?.();
  }

  function handleFileChange(content: string | null): void {
    editorListener?.flush();
    if (content === null || content === savedMarkdown || content === editorMarkdown) return;
    if (editorMarkdown === savedMarkdown) loadFileContent(content, text('shared.markdown.updatedByAgent'));
    else showConflict(content);
  }

  function loadFileContent(content: string, state: Text | string): void {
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
      h('span', {}, text('shared.markdown.agentChanged')),
      buildButton(text('shared.markdown.loadAgentVersion'), () => loadFileContent(content, text('shared.markdown.agentVersionLoaded'))),
      buildButton(
        text('shared.markdown.keepMine'),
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

  function setSaveState(state: Text | string): void {
    setText(saveState, state);
  }
}
