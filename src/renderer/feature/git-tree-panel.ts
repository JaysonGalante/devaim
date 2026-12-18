import { readGitTree } from '#renderer/git/index.ts';
import { removeTrackedBranch } from '#renderer/projects/index.ts';
import { devaim } from '#renderer/shared/api.ts';
import { type Tone, buildButton, buildCard, buildMutedText, buildPill, buildToolbar, h, renderLoaded } from '#renderer/shared/dom.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { GitTree, GitTreeGroup, Project, StackNode } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

const REVIEW_DECISIONS: Record<string, { label: Text; tone: Tone }> = {
  APPROVED: { label: text('feature.gitTree.approved'), tone: 'success' },
  CHANGES_REQUESTED: { label: text('feature.gitTree.changesRequested'), tone: 'danger' },
  REVIEW_REQUIRED: { label: text('feature.gitTree.reviewRequired'), tone: 'warning' },
};
const GRAPH_LINE = /^([^0-9a-f]*?)([0-9a-f]{7,40})( \([^)]*\))?(.*)$/;

export interface GitTreePanel extends Panel {
  update(project: Project): void;
}

export function createGitTreePanel(initialProject: Project): GitTreePanel {
  const data = windowData();
  let project = initialProject;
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
    update(nextProject) {
      const previousBranches = JSON.stringify(project.branches ?? []);
      project = nextProject;
      if (isLoaded && JSON.stringify(project.branches ?? []) !== previousBranches) refresh();
    },
  };

  function refresh(): void {
    isLoaded = true;
    renderLoaded(content, () => readGitTree(data, project.id), renderTree, text('feature.gitTree.loading'));
  }

  function renderTree(tree: GitTree): HTMLElement[] {
    const groups = tree.groups?.length
      ? tree.groups
      : [
          {
            repositoryId: project.repositoryId ?? 'default',
            repositoryName: tree.repo ?? '',
            repo: tree.repo,
            baseBranch: tree.stack.baseBranch,
            roots: [tree.stack.root],
            graph: tree.graph,
            ahead: tree.ahead,
            behind: tree.behind,
          },
        ];
    const hasMultipleBranches = groups.reduce((count, group) => count + countNodes(group.roots), 0) > 1;
    return groups.flatMap((group) => renderGroup(group, groups.length > 1, hasMultipleBranches));
  }

  function renderGroup(group: GitTreeGroup, showRepoHeader: boolean, hasMultipleBranches: boolean): HTMLElement[] {
    const graphLines = group.graph.split('\n').filter(Boolean);
    const divergence = text(group.ahead === 1 ? 'feature.gitTree.divergenceOneCommit' : 'feature.gitTree.divergence', {
      ahead: group.ahead,
      behind: group.behind,
      base: group.baseBranch,
    });
    const repoLabel = group.repo || group.repositoryName;
    const commitGraphLabel =
      showRepoHeader && repoLabel
        ? text('feature.gitTree.commitGraphRepoLabel', { repo: repoLabel })
        : text('feature.gitTree.commitGraphLabel');
    return [
      buildCard(
        {
          title: text('feature.gitTree.stack'),
          count: showRepoHeader && repoLabel ? repoLabel : null,
        },
        h('div', { class: 'stack-base mono' }, group.baseBranch),
        h(
          'ul',
          { class: 'stack-tree' },
          group.roots.map((root) => buildStackItem(root, hasMultipleBranches)),
        ),
      ),
      buildCard(
        {
          title: text('feature.gitTree.stackCommits'),
          count: showRepoHeader && repoLabel ? repoLabel : null,
        },
        buildMutedText(divergence),
        h(
          'pre',
          { class: 'graph-view', tabindex: '0', 'aria-label': commitGraphLabel },
          graphLines.length === 0 ? h('span', { class: 'muted' }, text('feature.gitTree.noCommitYet')) : graphLines.map(buildGraphLine),
        ),
      ),
    ];
  }

  function buildStackItem(node: StackNode, hasMultipleBranches: boolean): HTMLLIElement {
    const { pullRequest } = node;
    const decision = REVIEW_DECISIONS[pullRequest?.reviewDecision ?? ''];
    const canRemoveGone = Boolean(node.isGone && !node.isCurrent && node.worktreePath);
    let removeButton: HTMLButtonElement | null = null;
    if (canRemoveGone) {
      removeButton = buildButton(
        text('feature.gitTree.removeGoneBranch'),
        async () => {
          if (!removeButton || removeButton.disabled) return;
          removeButton.disabled = true;
          try {
            await removeTrackedBranch(data, project.id, node.worktreePath!);
          } catch {
            removeButton.disabled = false;
          }
        },
        { variant: 'quiet', ariaLabel: text('feature.gitTree.removeGoneBranchLabel', { branch: node.branch }) },
      );
    }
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
        node.isAgentActive && hasMultipleBranches ? buildPill(text('feature.gitTree.agentHere'), 'success') : null,
        node.isGone ? buildPill(text('feature.gitTree.worktreeGone'), 'warning') : null,
        removeButton,
      ),
      node.children.length > 0
        ? h(
            'ul',
            {},
            node.children.map((child) => buildStackItem(child, hasMultipleBranches)),
          )
        : null,
    );
  }
}

function countNodes(nodes: StackNode[]): number {
  return nodes.reduce((total, node) => total + 1 + countNodes(node.children), 0);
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
