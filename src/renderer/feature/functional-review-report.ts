import { readDevaimFile } from '#renderer/projects/index.ts';
import { publishFunctionalReview, readPublication } from '#renderer/reviews/index.ts';
import { watchDevaimFile } from '#renderer/shared/devaim-file-feed.ts';
import { buildButton, buildMutedText, buildToolbar, h, setChildren, setText } from '#renderer/shared/dom.ts';
import { formatError, formatRelativeTime } from '#renderer/shared/format.ts';
import { type MarkdownEditor, createMarkdownEditor } from '#renderer/shared/markdown-panels.ts';
import { renderMarkdown, routeLinksToBrowser } from '#renderer/shared/markdown.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { Project, PublishedComment } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { FUNCTIONAL_REVIEW_ID } from '#shared/review-report.ts';
import { openPublishReviewDialog } from './publish-review-dialog.ts';
import { resolveReportImageUrl, showReportImages } from './report-images.ts';

const REPORT_FILE = `reviews/${FUNCTIONAL_REVIEW_ID}.md`;

export function createFunctionalReviewReport(project: Project, { title }: { title: Text | string }): Panel {
  let editor: MarkdownEditor | null = null;
  let publishedComment: PublishedComment | null = null;
  let isPublishing = false;
  const article = h('article', { class: 'markdown-body' });
  const preview = h(
    'div',
    { class: 'doc-scroll', tabindex: '0', role: 'region', 'aria-label': title },
    h('div', { class: 'doc-page' }, article),
  );
  const content = h('div', { class: 'doc-panel' }, preview);
  const modeButton = buildButton(text('common.edit'), toggleMode, { disabled: true });
  const publishButton =
    project.issue.source === 'github' ? buildButton(text('review.report.publish'), publish, { variant: 'primary', disabled: true }) : null;
  const publicationBanner = h('div', { class: 'banner', role: 'status', hidden: true });
  const errorBanner = h('div', { class: 'banner banner-danger', role: 'alert', hidden: true });
  routeLinksToBrowser(article);
  routeLinksToBrowser(publicationBanner);
  const element = h('div', { class: 'doc-panel' }, buildToolbar(title, modeButton, publishButton), publicationBanner, errorBanner, content);
  const stopWatching = watchDevaimFile(project.id, REPORT_FILE, renderReport);
  if (publishButton) loadPublishedComment();
  return { element, dispose };

  function renderReport(markdown: string | null): void {
    if (!editor) modeButton.disabled = markdown === null;
    if (publishButton) publishButton.disabled = markdown === null;
    if (markdown === null) {
      setChildren(article, buildMutedText(text('review.report.noReportYet')));
      return;
    }
    renderMarkdown(article, markdown);
    showReportImages(article, project.worktreePath);
  }

  async function toggleMode(): Promise<void> {
    if (isPublishing) return;
    if (editor) await showPreview();
    else showEditor();
  }

  function showEditor(): void {
    editor = createMarkdownEditor({
      projectId: project.id,
      fileName: REPORT_FILE,
      placeholder: text('review.report.editorPlaceholder'),
      resolveImageUrl: (url) => resolveReportImageUrl(project.worktreePath, url) ?? '',
      uploadImage: saveImage,
    });
    setText(modeButton, text('review.report.preview'));
    setChildren(content, editor.element);
  }

  async function saveImage(file: File): Promise<string> {
    errorBanner.hidden = true;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      return await windowData().reviews.createFunctionalReviewImage(project.id, { name: file.name, bytes });
    } catch (error) {
      showError(error);
      throw error;
    }
  }

  async function showPreview(): Promise<void> {
    if (!editor) return;
    const closingEditor = editor;
    editor = null;
    setText(modeButton, text('common.edit'));
    setChildren(content, preview);
    await closingEditor.dispose?.();
    renderReport(await readDevaimFile(windowData(), project.id, REPORT_FILE));
  }

  async function loadPublishedComment(): Promise<void> {
    try {
      publishedComment = (await readPublication(windowData(), project.id))?.comment ?? null;
      renderPublication();
    } catch (error) {
      showError(error);
    }
  }

  async function publish(): Promise<void> {
    if (isPublishing) return;
    errorBanner.hidden = true;
    try {
      await editor?.saveChanges();
      await showPreview();
      const publication = await readPublication(windowData(), project.id);
      if (!publication || !(await openPublishReviewDialog(publication))) return;
      setPublishing(true);
      publishedComment = await publishFunctionalReview(windowData(), project.id);
    } catch (error) {
      showError(error);
      await loadPublishedComment();
    } finally {
      setPublishing(false);
      renderPublication();
    }
  }

  function setPublishing(isOn: boolean): void {
    isPublishing = isOn;
    for (const button of [modeButton, publishButton]) {
      if (isOn) button?.setAttribute('aria-disabled', 'true');
      else button?.removeAttribute('aria-disabled');
    }
    if (isOn) publishButton?.setAttribute('aria-busy', 'true');
    else publishButton?.removeAttribute('aria-busy');
    if (isOn && publishButton) setText(publishButton, text('review.report.publishing'));
  }

  function renderPublication(): void {
    if (publishButton) setText(publishButton, publishedComment ? text('review.report.update') : text('review.report.publish'));
    publicationBanner.hidden = !publishedComment;
    if (!publishedComment) return;
    setChildren(
      publicationBanner,
      h('span', {}, text('review.report.lastPublished', { time: formatRelativeTime(publishedComment.publishedAt) })),
      h('a', { class: 'link-button', href: publishedComment.url }, text('review.report.openComment')),
    );
  }

  function showError(error: unknown): void {
    setChildren(errorBanner, h('span', {}, formatError(error)));
    errorBanner.hidden = false;
  }

  async function dispose(): Promise<void> {
    stopWatching();
    await editor?.dispose?.();
  }
}
