import {
  discardConfluenceChanges,
  pushConfluencePage,
  readConfluencePage,
  readConfluenceTree,
  syncConfluence,
} from '#renderer/confluence/index.ts';
import { updateProject } from '#renderer/projects/index.ts';
import { devaim } from '#renderer/shared/api.ts';
import { type Tone, buildButton, buildCard, buildMutedText, buildPill, h, setChildren, setText } from '#renderer/shared/dom.ts';
import { formatError, formatRelativeTime } from '#renderer/shared/format.ts';
import { resolveArticleLocalImages, resolveLocalImageUrl } from '#renderer/shared/local-images.ts';
import { createMarkdownEditor } from '#renderer/shared/markdown-panels.ts';
import { renderMarkdown, routeLinksToBrowser } from '#renderer/shared/markdown.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { ConfluenceTree, PageNode, Project } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { findPageNode } from '#shared/page-tree.ts';

const STALE_AFTER_MS = 10 * 60 * 1000;
const LOCAL_STATE_PILLS: Record<string, { label: Text; tone: Tone }> = {
  changed: { label: text('dri.confluencePages.changed'), tone: 'accent' },
  conflict: { label: text('dri.confluencePages.conflict'), tone: 'danger' },
};

export function createConfluencePages(initialProject: Project): Panel {
  const data = windowData();
  let project = initialProject;
  let tree: ConfluenceTree | null = null;
  let selectedPageId: string | null = null;
  let editor: Panel | null = null;
  const syncState = h('span', { class: 'muted', role: 'status' });
  const actionError = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const treeView = h('nav', { class: 'page-tree', 'aria-label': text('dri.confluencePages.title') });
  const pageActions = h('div', { class: 'card-actions' });
  const reader = h('article', { class: 'markdown-body page-reader' });
  const pageArea = h('div', { class: 'page-reader-scroll' }, reader);
  const element = h('div');
  routeLinksToBrowser(reader);
  render();
  if (project.confluencePageId) loadTree();
  return { element };

  function render(): void {
    if (!project.confluencePageId) {
      setChildren(element, buildCard({ title: text('dri.confluencePages.title') }, buildLinkForm()));
      return;
    }
    setChildren(
      element,
      buildCard(
        {
          title: text('dri.confluencePages.title'),
          actions: [syncState, buildButton(text('dri.confluencePages.syncNow'), sync, { variant: 'quiet' })],
        },
        h('p', { class: 'field-hint' }, text('dri.confluencePages.editHint')),
        actionError,
        h('div', { class: 'page-browser' }, treeView, h('div', { class: 'page-pane' }, pageActions, pageArea)),
      ),
    );
  }

  function buildLinkForm(): HTMLElement {
    const input = h('input', {
      class: 'input',
      type: 'url',
      placeholder: 'https://….atlassian.net/wiki/spaces/KEY/pages/123456/Title',
      'aria-label': text('dri.confluencePages.pageUrlLabel'),
    });
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    return h(
      'form',
      {
        class: 'inline-form',
        onSubmit: async (event: Event) => {
          event.preventDefault();
          try {
            project = await updateProject(data, project.id, { confluencePageUrl: input.value });
            render();
            sync();
          } catch (linkError) {
            setText(error, formatError(linkError));
            error.hidden = false;
          }
        },
      },
      buildMutedText(text('dri.confluencePages.linkHint')),
      h(
        'div',
        { class: 'input-row' },
        input,
        buildButton(text('dri.confluencePages.linkPage'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
      ),
      error,
    );
  }

  async function loadTree(): Promise<void> {
    tree = await readConfluenceTree(data, project.id);
    renderTree();
    if (!tree || Date.now() - new Date(tree.syncedAt).getTime() > STALE_AFTER_MS) sync();
  }

  async function refreshTree(): Promise<void> {
    tree = await readConfluenceTree(data, project.id);
    renderTree();
  }

  async function sync(): Promise<void> {
    setText(syncState, text('dri.confluencePages.syncing'));
    try {
      tree = await syncConfluence(data, project.id);
      renderTree();
      if (selectedPageId && !editor) showPage(selectedPageId);
    } catch (error) {
      setText(syncState, text('dri.confluencePages.syncFailed', { error: formatError(error) }));
    }
  }

  function renderTree(): void {
    if (!tree) {
      setText(syncState, text('dri.confluencePages.notSyncedYet'));
      setChildren(treeView, buildMutedText(text('dri.confluencePages.noPageYet')));
      return;
    }
    setText(syncState, text('dri.confluencePages.synced', { time: formatRelativeTime(tree.syncedAt) }));
    setChildren(treeView, h('ul', { class: 'page-tree-list' }, buildPageItem(tree.root)));
    if (!selectedPageId) showPage(tree.root.id);
    else renderPageActions();
  }

  function buildPageItem(node: PageNode): HTMLLIElement {
    const pill = LOCAL_STATE_PILLS[node.localState ?? 'synced'];
    const isSelected = node.id === selectedPageId;
    return h(
      'li',
      {},
      h(
        'button',
        {
          class: `page-link${isSelected ? ' is-selected' : ''}`,
          type: 'button',
          'aria-current': isSelected ? 'page' : null,
          onClick: () => showPage(node.id),
        },
        h('span', { class: 'page-link-title' }, node.title),
        pill ? buildPill(pill.label, pill.tone) : null,
      ),
      node.children.length > 0 ? h('ul', {}, node.children.map(buildPageItem)) : null,
    );
  }

  async function showPage(pageId: string): Promise<void> {
    await closeEditor();
    selectedPageId = pageId;
    if (tree) setChildren(treeView, h('ul', { class: 'page-tree-list' }, buildPageItem(tree.root)));
    renderPageActions();
    setChildren(pageArea, reader);
    const content = await readConfluencePage(data, project.id, pageId);
    if (content === null) {
      setChildren(reader, buildMutedText(text('dri.confluencePages.pageNotCopied')));
      return;
    }
    renderMarkdown(reader, content);
    resolveArticleLocalImages(reader, `${project.worktreePath}/.devaim`, { baseSubpath: 'confluence/pages' });
  }

  function renderPageActions(): void {
    const node = tree && selectedPageId ? findPageNode(tree.root, selectedPageId) : null;
    if (!node) {
      setChildren(pageActions);
      return;
    }
    setChildren(
      pageActions,
      editor
        ? buildButton(text('dri.confluencePages.doneEditing'), () => showPage(node.id))
        : buildButton(text('common.edit'), () => editPage(node.id)),
      buildButton(text('dri.confluencePages.pushToConfluence'), () => runAction(() => pushPage(node.id)), {
        variant: 'primary',
        disabled: node.localState !== 'changed',
        title: node.localState === 'conflict' ? text('dri.confluencePages.conflictTitle') : null,
      }),
      node.localState !== 'synced'
        ? buildButton(text('dri.confluencePages.discardLocalChanges'), () => runAction(() => discardChanges(node.id)), {
            variant: 'danger-quiet',
          })
        : null,
      buildButton(text('dri.confluencePages.openInConfluence'), () => devaim.openExternal(node.url), { variant: 'quiet' }),
      node.localState === 'conflict' ? h('p', { class: 'form-error' }, text('dri.confluencePages.conflictHint')) : null,
    );
  }

  async function editPage(pageId: string): Promise<void> {
    await closeEditor();
    editor = createMarkdownEditor({
      projectId: project.id,
      fileName: `confluence/pages/${pageId}.md`,
      placeholder: text('dri.confluencePages.editorPlaceholder'),
      onSaved: refreshTree,
      resolveImageUrl: (url) => resolveLocalImageUrl(`${project.worktreePath}/.devaim`, url, { baseSubpath: 'confluence/pages' }) ?? '',
    });
    setChildren(pageArea, editor.element);
    renderPageActions();
  }

  async function closeEditor(): Promise<void> {
    if (!editor) return;
    const closingEditor = editor;
    editor = null;
    await closingEditor.dispose?.();
    await refreshTree();
  }

  async function pushPage(pageId: string): Promise<void> {
    await closeEditor();
    const pushedTree = await pushConfluencePage(data, project.id, pageId);
    if (!pushedTree) return;
    tree = pushedTree;
    renderTree();
    setText(syncState, text('dri.confluencePages.pushed'));
  }

  async function discardChanges(pageId: string): Promise<void> {
    await closeEditor();
    if (!(await discardConfluenceChanges(data, project.id, pageId))) return;
    await sync();
    showPage(pageId);
  }

  async function runAction(action: () => Promise<void>): Promise<void> {
    actionError.hidden = true;
    try {
      await action();
    } catch (error) {
      setText(actionError, formatError(error));
      actionError.hidden = false;
      await refreshTree();
    }
  }
}
