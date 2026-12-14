import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildErrorText, buildPill, buildToolbar, h, setChildren, setChildrenKeepingFocus } from '#renderer/shared/dom.ts';
import { t } from '#renderer/shared/i18n.ts';
import { createMarkdownFilePanel } from '#renderer/shared/markdown-panels.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { type TerminalPanel, createTerminalPanel } from '#renderer/shared/terminal-panel.ts';
import type { Project, ReviewSummary } from '#shared/contract';
import { FUNCTIONAL_REVIEW_ID } from '#shared/review-report.ts';
import { createFunctionalReviewReport } from './functional-review-report.ts';

export function createReviewPanel(project: Project): Panel {
  const terminals = new Map<string, TerminalPanel>();
  let reviews: ReviewSummary[] = [];
  let selectedReviewId: string | null = null;
  let disposeViewer: (() => void | Promise<void>) | undefined;
  const reviewsTitle = h('span', { class: 'review-list-title' }, t('Reviews'));
  const list = h('div', { class: 'review-list' });
  const viewer = h(
    'div',
    { class: 'review-viewer' },
    h('p', { class: 'empty-state' }, t('Run a review to follow its session here, or open its report.')),
  );
  const element = h(
    'div',
    { class: 'review-panel' },
    buildToolbar(
      reviewsTitle,
      h('span', { class: 'muted' }, t('Each review runs in its own OpenCode session, apart from the main agent.')),
    ),
    list,
    viewer,
  );
  loadReviews();
  return {
    element,
    onShow: (options) => {
      loadReviews();
      if (selectedReviewId) terminals.get(selectedReviewId)?.onShow(options);
    },
  };

  function loadReviews(): void {
    devaim
      .listReviews(project.id)
      .then((loadedReviews) => {
        reviews = loadedReviews;
        renderList();
      })
      .catch((error: unknown) => {
        reviewsTitle.textContent = t('Reviews');
        setChildren(list, buildErrorText(error));
      });
  }

  function renderList(): void {
    reviewsTitle.textContent = reviews.length > 0 ? t('Reviews ({count})', { count: reviews.length }) : t('Reviews');
    setChildrenKeepingFocus(
      list,
      reviews.length === 0
        ? h(
            'p',
            { class: 'empty-state' },
            t('No review yet. Turn on or add review skills under Feature implementation in Settings → Skills.'),
          )
        : reviews.map(buildReviewRow),
    );
  }

  function buildReviewRow(review: ReviewSummary): HTMLElement {
    const terminal = terminals.get(review.id);
    const isRunning = Boolean(terminal?.isRunning());
    const state = !terminal ? t('Not run') : isRunning ? t('Running') : t('Finished');
    return h(
      'article',
      { class: `review-row${review.id === selectedReviewId ? ' is-selected' : ''}` },
      h(
        'div',
        { class: 'review-text' },
        h('h4', { class: 'review-title' }, t(review.label)),
        h(
          'p',
          { class: 'muted' },
          review.isAvailable ? t(review.focus) : t('The skill is not found on this machine. Check it in Settings → Skills.'),
        ),
      ),
      buildPill(state, isRunning ? 'accent' : undefined),
      h(
        'div',
        { class: 'review-actions' },
        buildButton(terminal ? t('Run again') : t('Run'), () => runReview(review), {
          disabled: !review.isAvailable,
          focusKey: `${review.id}:run`,
        }),
        buildButton(t('Session'), () => showSession(review.id), {
          variant: 'quiet',
          disabled: !terminal,
          focusKey: `${review.id}:session`,
        }),
        buildButton(t('Report'), () => showReport(review), { variant: 'quiet', focusKey: `${review.id}:report` }),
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
    replaceViewer(reviewId, terminal.element);
    terminal.onShow();
  }

  function showReport(review: ReviewSummary): void {
    const title = t('{review} report', { review: t(review.label) });
    const report =
      review.id === FUNCTIONAL_REVIEW_ID
        ? createFunctionalReviewReport(project, { title })
        : createMarkdownFilePanel({
            projectId: project.id,
            fileName: `reviews/${review.id}.md`,
            title,
            emptyText: t('No report yet. Run the review first.'),
          });
    replaceViewer(review.id, report.element, report.dispose);
  }

  function findSessionButton(reviewId: string): HTMLElement | undefined {
    return list.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(`${reviewId}:session`)}"]`) ?? undefined;
  }

  function replaceViewer(reviewId: string, content: HTMLElement, dispose?: () => void | Promise<void>): void {
    disposeViewer?.();
    disposeViewer = dispose;
    selectedReviewId = reviewId;
    setChildren(viewer, content);
    renderList();
  }
}
