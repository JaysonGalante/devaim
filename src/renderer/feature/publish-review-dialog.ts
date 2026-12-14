import { buildButton, h } from '#renderer/shared/dom.ts';
import { t } from '#renderer/shared/i18n.ts';
import { openModal } from '#renderer/shared/modal.ts';
import type { ReviewPublication } from '#shared/contract';

export async function openPublishReviewDialog(publication: ReviewPublication): Promise<boolean> {
  const issue = `${publication.repo}#${publication.issueNumber}`;
  const isUpdate = publication.comment !== null;
  const hasImages = publication.imageCount > 0;
  const title = isUpdate ? t('Update the comment on {issue}?', { issue }) : t('Publish the report on {issue}?', { issue });
  const result = await openModal<true>(
    title,
    (close) =>
      h(
        'div',
        { class: 'dialog-form' },
        h('h2', { class: 'dialog-title' }, title),
        h(
          'p',
          {},
          isUpdate
            ? t('devaim replaces the text of your comment on {issue} with the report.', { issue })
            : t('devaim posts the report as a comment on {issue}.', { issue }),
        ),
        hasImages
          ? h(
              'p',
              {},
              t(
                publication.imageCount === 1
                  ? 'The screenshot of the report goes to the branch {branch} of {repo}, so that GitHub shows it.'
                  : 'The {count} screenshots of the report go to the branch {branch} of {repo}, so that GitHub shows them.',
                { count: publication.imageCount, branch: publication.branch, repo: publication.repo },
              ),
            )
          : null,
        h('p', { class: 'muted' }, t('Everyone who can see the issue can read the comment.')),
        hasImages
          ? h(
              'p',
              { class: 'muted' },
              t(
                'The screenshots stay on that branch, readable by anyone who can read the repository, even if the comment is edited or deleted.',
              ),
            )
          : null,
        h(
          'div',
          { class: 'dialog-footer' },
          buildButton(t('Cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
          buildButton(isUpdate ? t('Update the comment') : t('Publish on the issue'), () => close(true), {
            variant: 'primary',
            size: 'regular',
          }),
        ),
      ),
    { size: 'narrow' },
  );
  return result === true;
}
