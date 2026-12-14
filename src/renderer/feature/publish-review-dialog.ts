import { buildButton, h } from '#renderer/shared/dom.ts';
import { t } from '#renderer/shared/i18n.ts';
import { openModal } from '#renderer/shared/modal.ts';
import type { ReviewPublication } from '#shared/contract';

export async function openPublishReviewDialog(publication: ReviewPublication): Promise<boolean> {
  const issue = `${publication.repo}#${publication.issueNumber}`;
  const isUpdate = publication.comment !== null;
  const hasImages = publication.imageCount > 0;
  const title = isUpdate ? t('review.publish.updateConfirm', { issue }) : t('review.publish.publishConfirm', { issue });
  const result = await openModal<true>(
    title,
    (close) =>
      h(
        'div',
        { class: 'dialog-form' },
        h('h2', { class: 'dialog-title' }, title),
        h('p', {}, isUpdate ? t('review.publish.replacesComment', { issue }) : t('review.publish.postsComment', { issue })),
        hasImages
          ? h(
              'p',
              {},
              t(publication.imageCount === 1 ? 'review.publish.screenshotUpload' : 'review.publish.screenshotsUpload', {
                count: publication.imageCount,
                branch: publication.branch,
                repo: publication.repo,
              }),
            )
          : null,
        h('p', { class: 'muted' }, t('review.publish.audience')),
        hasImages ? h('p', { class: 'muted' }, t('review.publish.screenshotsStay')) : null,
        h(
          'div',
          { class: 'dialog-footer' },
          buildButton(t('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
          buildButton(isUpdate ? t('review.publish.update') : t('review.publish.publish'), () => close(true), {
            variant: 'primary',
            size: 'regular',
          }),
        ),
      ),
    { size: 'narrow' },
  );
  return result === true;
}
