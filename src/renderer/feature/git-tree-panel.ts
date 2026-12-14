import { devaim } from '#renderer/shared/api.ts';
import { type Tone, buildButton, buildCard, buildMutedText, buildPill, buildToolbar, h, renderLoaded } from '#renderer/shared/dom.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { GitTree, Project, StackNode } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

const REVIEW_DECISIONS: Record<string, { label: Text; tone: Tone }> = {
  APPROVED: { label: text('feature.gitTree.approved'), tone: 'success' },
  CHANGES_REQUESTED: { label: text('feature.gitTree.changesRequested'), tone: 'danger' },
  REVIEW_REQUIRED: { label: text('feature.gitTree.reviewRequired'), tone: 'warning' },
};
const GRAPH_LINE = /^([^0-9a-f]*?)([0-9a-f]{7,40})( \([^)]*\))?(.*)$/;

export function createGitTreePanel(project: Project): Panel {
  let isLoaded = false;
  const content = h('div', { class: 'panel-scroll' });
  const element = h(
    'div',
    { class: 'git-tree-panel' },
    buildToolbar(text('feature.gitTree.title'), buildButton(text('common.refresh'), refresh, { variant: 'quiet' })),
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
    renderLoaded(content, () => devaim.fetchGitTree(project.id), renderTree, text('feature.gitTree.loading'));
  }
}

function renderTree(tree: GitTree): HTMLElement[] {
  const graphLines = tree.graph.split('\n').filter(Boolean);
  const divergence = text(tree.ahead === 1 ? 'feature.gitTree.divergenceOneCommit' : 'feature.gitTree.divergence', {
    ahead: tree.ahead,
    behind: tree.behind,
    base: tree.stack.baseBranch,
  });
  return [
    buildCard(
      { title: text('feature.gitTree.stack') },
      h('div', { class: 'stack-base mono' }, tree.stack.baseBranch),
      h('ul', { class: 'stack-tree' }, buildStackItem(tree.stack.root)),
    ),
    buildCard(
      { title: text('feature.gitTree.stackCommits') },
      buildMutedText(divergence),
      h(
        'pre',
        { class: 'graph-view', tabindex: '0', 'aria-label': text('feature.gitTree.commitGraphLabel') },
        graphLines.length === 0 ? h('span', { class: 'muted' }, text('feature.gitTree.noCommitYet')) : graphLines.map(buildGraphLine),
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
        : h('span', { class: 'muted' }, text('feature.gitTree.noPullRequestYet')),
      pullRequest?.isDraft ? buildPill(text('feature.gitTree.draft')) : null,
      decision ? buildPill(decision.label, decision.tone) : null,
      node.isCurrent ? buildPill(text('feature.gitTree.thisProject'), 'accent') : null,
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
