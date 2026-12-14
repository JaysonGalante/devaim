import { buildButton, h } from '#renderer/shared/dom.ts';
import { openModal } from '#renderer/shared/modal.ts';
import type { ReviewPublication } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

export async function openPublishReviewDialog(publication: ReviewPublication): Promise<boolean> {
  const issue = `${publication.repo}#${publication.issueNumber}`;
  const isUpdate = publication.comment !== null;
  const hasImages = publication.imageCount > 0;
  const title = isUpdate ? text('review.publish.updateConfirm', { issue }) : text('review.publish.publishConfirm', { issue });
  const result = await openModal<true>(
    title,
    (close) =>
      h(
        'div',
        { class: 'dialog-form' },
        h('h2', { class: 'dialog-title' }, title),
        h('p', {}, isUpdate ? text('review.publish.replacesComment', { issue }) : text('review.publish.postsComment', { issue })),
        hasImages
          ? h(
              'p',
              {},
              text(publication.imageCount === 1 ? 'review.publish.screenshotUpload' : 'review.publish.screenshotsUpload', {
                count: publication.imageCount,
                branch: publication.branch,
                repo: publication.repo,
              }),
            )
          : null,
        h('p', { class: 'muted' }, text('review.publish.audience')),
        hasImages ? h('p', { class: 'muted' }, text('review.publish.screenshotsStay')) : null,
        h(
          'div',
          { class: 'dialog-footer' },
          buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
          buildButton(isUpdate ? text('review.publish.update') : text('review.publish.publish'), () => close(true), {
            variant: 'primary',
            size: 'regular',
          }),
        ),
      ),
    { size: 'narrow' },
  );
  return result === true;
}
