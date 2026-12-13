import type { Issue } from '../../../shared/contract/issues.ts';

export function buildIssueMarkdown(issue: Issue): string {
  const lines = [`# ${issue.title}`, '', `Source: ${issue.url}`];
  if (issue.labels.length > 0) lines.push(`Labels: ${issue.labels.join(', ')}`);
  lines.push('', issue.body.trim() || '_No description._');
  if (issue.comments.length > 0) lines.push('', '## Comments');
  for (const comment of issue.comments) {
    lines.push('', `**${comment.author}**, ${comment.createdAt}:`, '', comment.body.trim());
  }
  return `${lines.join('\n')}\n`;
}
