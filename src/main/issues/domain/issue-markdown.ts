import type { Issue } from '#shared/contract';

export function buildIssueMarkdown(issue: Issue): string {
  const lines = [`# ${issue.title}`, '', ...buildFactLines(issue), issue.body.trim() || '_No description._'];
  if (issue.comments.length > 0) lines.push('', '## Comments');
  for (const comment of issue.comments) {
    lines.push('', `**${comment.author}**, ${comment.createdAt}:`, '', comment.body.trim());
  }
  return `${lines.join('\n')}\n`;
}

function buildFactLines(issue: Issue): string[] {
  const facts = [];
  if (issue.source !== 'none') facts.push(`Source: ${issue.url}`);
  if (issue.labels.length > 0) facts.push(`Labels: ${issue.labels.join(', ')}`);
  return facts.length > 0 ? [...facts, ''] : [];
}
