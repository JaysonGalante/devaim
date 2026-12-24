import { readReviews } from '#renderer/agents/index.ts';
import { FunctionalReviewReportView } from '#renderer/reviews/index.ts';
import {
  buildButton,
  buildErrorText,
  buildPill,
  buildToolbar,
  h,
  setChildren,
  setChildrenKeepingFocus,
  setText,
} from '#renderer/shared/dom.ts';
import { createIslandPanel } from '#renderer/shared/island-panel.ts';
import { createMarkdownFilePanel } from '#renderer/shared/markdown-panels.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { type TerminalPanel, createTerminalPanel } from '#renderer/shared/terminal-panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { Project, ReviewSummary } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { FUNCTIONAL_REVIEW_ID } from '#shared/review-report.ts';

export function createReviewPanel(project: Project): Panel {
  const terminals = new Map<string, TerminalPanel>();
  let reviews: ReviewSummary[] = [];
  let selectedReviewId: string | null = null;
  // What the viewer shows: a report, or a session, which goes on once another one takes its place.
  let shown: Panel | null = null;
  const reviewsTitleId = `reviews-title-${project.id}`;
  const reviewsTitle = h('span', { id: reviewsTitleId, class: 'review-list-title' }, text('review.panel.title'));
  const list = h('div', { class: 'review-list', role: 'region', 'aria-labelledby': reviewsTitleId });
  const viewer = h(
    'div',
    { class: 'review-viewer', role: 'region', 'aria-label': text('review.panel.viewerLabel') },
    h('p', { class: 'empty-state' }, text('review.panel.intro')),
  );
  const element = h(
    'div',
    { class: 'review-panel' },
    buildToolbar(reviewsTitle, h('span', { class: 'muted' }, text('review.panel.sessionHint'))),
    list,
    viewer,
  );
  loadReviews();
  return {
    element,
    onShow: (options) => {
      loadReviews();
      shown?.onShow?.(options);
    },
    onHide: () => shown?.onHide?.(),
    dispose: () => shown?.dispose?.(),
  };

  function loadReviews(): void {
    readReviews(windowData(), project.id)
      .then((loadedReviews) => {
        reviews = loadedReviews;
        renderList();
      })
      .catch((error: unknown) => {
        setText(reviewsTitle, text('review.panel.title'));
        setChildren(list, buildErrorText(error));
      });
  }

  function renderList(): void {
    setText(reviewsTitle, reviews.length > 0 ? text('review.panel.titleWithCount', { count: reviews.length }) : text('review.panel.title'));
    setChildrenKeepingFocus(
      list,
      reviews.length === 0 ? h('p', { class: 'empty-state' }, text('review.panel.empty')) : reviews.map(buildReviewRow),
    );
  }

  function buildReviewRow(review: ReviewSummary): HTMLElement {
    const terminal = terminals.get(review.id);
    const isRunning = Boolean(terminal?.isRunning());
    const state = !terminal ? text('review.panel.notRun') : isRunning ? text('common.running') : text('review.panel.finished');
    return h(
      'article',
      { class: `review-row${review.id === selectedReviewId ? ' is-selected' : ''}` },
      h(
        'div',
        { class: 'review-text' },
        h('h4', { class: 'review-title' }, review.label),
        h('p', { class: 'muted' }, review.isAvailable ? text(review.focus) : text('review.panel.skillMissing')),
      ),
      buildPill(state, isRunning ? 'accent' : undefined),
      h(
        'div',
        { class: 'review-actions' },
        buildButton(terminal ? text('review.panel.runAgain') : text('review.panel.run'), () => runReview(review), {
          disabled: !review.isAvailable,
          focusKey: `${review.id}:run`,
        }),
        buildButton(text('review.panel.session'), () => showSession(review.id), {
          variant: 'quiet',
          disabled: !terminal,
          focusKey: `${review.id}:session`,
        }),
        buildButton(text('review.panel.report'), () => showReport(review), { variant: 'quiet', focusKey: `${review.id}:report` }),
      ),
    );
  }

  async function runReview(review: ReviewSummary): Promise<void> {
    if (!terminals.has(review.id)) {
      const terminal = createTerminalPanel({
        projectId: project.id,
        kind: `review:${review.id}`,
        findPreviousControl: () => findSessionButton(review.id),
      });
      terminal.onExit(renderList);
      terminals.set(review.id, terminal);
    }
    showSession(review.id);
    await terminals.get(review.id)?.restart();
    renderList();
  }

  function showSession(reviewId: string): void {
    const terminal = terminals.get(reviewId);
    if (!terminal) return;
    replaceViewer(reviewId, { element: terminal.element, onShow: terminal.onShow });
  }

  function showReport(review: ReviewSummary): void {
    const title = text('review.panel.reportTitle', { review: review.label });
    const report =
      review.id === FUNCTIONAL_REVIEW_ID
        ? createFunctionalReviewReport(title)
        : createMarkdownFilePanel({
            projectId: project.id,
            fileName: `reviews/${review.id}.md`,
            title,
            emptyText: text('review.report.noReportYet'),
          });
    replaceViewer(review.id, report);
  }

  function createFunctionalReviewReport(title: Text): Panel {
    const report = createIslandPanel(FunctionalReviewReportView, ({ isShown }) => ({ projectId: project.id, title, isShown }));
    // The viewer lays out the report itself, not the element that holds it.
    report.element.className = 'island-view';
    return report;
  }

  function findSessionButton(reviewId: string): HTMLElement | undefined {
    return list.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(`${reviewId}:session`)}"]`) ?? undefined;
  }

  function replaceViewer(reviewId: string, content: Panel): void {
    shown?.dispose?.();
    shown = content;
    selectedReviewId = reviewId;
    setChildren(viewer, content.element);
    renderList();
    content.onShow?.();
  }
}
