import type { GitTree, StackNode } from '../../shared/contract/git.ts';
import type { Project } from '../../shared/contract/projects.ts';
import { devaim } from '../shared/api.ts';
import { type Tone, buildButton, buildCard, buildMutedText, buildPill, buildToolbar, h, renderLoaded } from '../shared/dom.ts';
import { t } from '../shared/i18n.ts';
import type { Panel } from '../shared/panel.ts';

const REVIEW_DECISIONS: Record<string, { label: string; tone: Tone }> = {
  APPROVED: { label: t('Approved'), tone: 'success' },
  CHANGES_REQUESTED: { label: t('Changes requested'), tone: 'danger' },
  REVIEW_REQUIRED: { label: t('Review required'), tone: 'warning' },
};
const GRAPH_LINE = /^([^0-9a-f]*?)([0-9a-f]{7,40})( \([^)]*\))?(.*)$/;

export function createGitTreePanel(project: Project): Panel {
  let isLoaded = false;
  const content = h('div', { class: 'panel-scroll' });
  const element = h(
    'div',
    { class: 'git-tree-panel' },
    buildToolbar(t('Git tree'), buildButton(t('Refresh'), refresh, { variant: 'quiet' })),
    content,
  );
  return {
    element,
    onShow: () => {
      if (!isLoaded) refresh();
    },
  };

  function refresh(): void {
    isLoaded = true;
    renderLoaded(content, () => devaim.fetchGitTree(project.id), renderTree, t('Loading the pull requests…'));
  }
}

function renderTree(tree: GitTree): HTMLElement[] {
  const graphLines = tree.graph.split('\n').filter(Boolean);
  const divergence = t(
    tree.ahead === 1
      ? 'This branch is 1 commit ahead of origin/{base}, and {behind} behind.'
      : 'This branch is {ahead} commits ahead of origin/{base}, and {behind} behind.',
    {
      ahead: tree.ahead,
      behind: tree.behind,
      base: tree.stack.baseBranch,
    },
  );
  return [
    buildCard(
      { title: t('Pull request stack') },
      h('div', { class: 'stack-base mono' }, tree.stack.baseBranch),
      h('ul', { class: 'stack-tree' }, buildStackItem(tree.stack.root)),
    ),
    buildCard(
      { title: t('Commits on the stack') },
      buildMutedText(divergence),
      h(
        'pre',
        { class: 'graph-view', tabindex: '0', 'aria-label': t('Commit graph') },
        graphLines.length === 0
          ? h('span', { class: 'muted' }, t('No commit on top of the base branch yet.'))
          : graphLines.map(buildGraphLine),
      ),
    ),
  ];
}

function buildStackItem(node: StackNode): HTMLLIElement {
  const { pullRequest } = node;
  const decision = REVIEW_DECISIONS[pullRequest?.reviewDecision ?? ''];
  return h(
    'li',
    {},
    h(
      'div',
      { class: `stack-node${node.isCurrent ? ' is-current' : ''}` },
      h('span', { class: 'mono stack-branch' }, node.branch),
      pullRequest
        ? h(
            'button',
            { class: 'link-button', type: 'button', onClick: () => devaim.openExternal(pullRequest.url) },
            `#${pullRequest.number} ${pullRequest.title}`,
          )
        : h('span', { class: 'muted' }, t('No pull request yet')),
      pullRequest?.isDraft ? buildPill(t('Draft')) : null,
      decision ? buildPill(decision.label, decision.tone) : null,
      node.isCurrent ? buildPill(t('This project'), 'accent') : null,
    ),
    node.children.length > 0 ? h('ul', {}, node.children.map(buildStackItem)) : null,
  );
}

function buildGraphLine(line: string): HTMLSpanElement {
  const match = line.match(GRAPH_LINE);
  if (!match) return h('span', { class: 'graph-edge' }, `${line}\n`);
  const [, edges, hash, decoration, subject] = match;
  return h(
    'span',
    {},
    h('span', { class: 'graph-edge' }, edges),
    h('span', { class: 'graph-hash' }, hash),
    decoration ? h('span', { class: 'graph-decoration' }, decoration) : null,
    h('span', {}, `${subject}\n`),
  );
}
