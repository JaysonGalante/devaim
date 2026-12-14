import { type InvestigationFix, describeFixTitle } from '#renderer/shared/agent-status.ts';
import { buildButton, buildMutedText, h } from '#renderer/shared/dom.ts';
import { renderMarkdown, routeLinksToBrowser } from '#renderer/shared/markdown.ts';
import { openModal } from '#renderer/shared/modal.ts';
import { text } from '#shared/i18n/text.ts';
import { buildFixPills, buildImplementButton } from './fix-elements.ts';

export function openFixDetailsDialog(fix: InvestigationFix, { isChosen }: { isChosen: boolean }): Promise<'implement' | null> {
  return openModal<'implement'>(describeFixTitle(fix), (close) =>
    h(
      'div',
      { class: 'dialog-form' },
      h('h2', { class: 'dialog-title' }, describeFixTitle(fix)),
      fix.effort || fix.risk ? h('div', { class: 'fix-header' }, buildFixPills(fix)) : null,
      fix.details.trim()
        ? buildDetails(fix.details)
        : [fix.summary ? h('p', {}, fix.summary) : null, buildMutedText(text('bug.fixDetails.noDetails'))],
      h(
        'div',
        { class: 'dialog-footer' },
        buildButton(text('common.close'), () => close(null), { variant: 'quiet', size: 'regular' }),
        buildImplementButton({ isChosen, onClick: () => close('implement') }),
      ),
    ),
  );
}

function buildDetails(markdown: string): HTMLElement {
  const article = h('article', { class: 'markdown-body fix-details' });
  renderMarkdown(article, markdown, { headingOffset: 1 });
  routeLinksToBrowser(article);
  return article;
}
