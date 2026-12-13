import type { Issue } from '../../../shared/contract/issues.ts';
import type { ProjectType } from '../../../shared/contract/projects.ts';

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'in',
  'is',
  'it',
  'its',
  'of',
  'on',
  'or',
  'the',
  'to',
  'when',
  'with',
]);
const MAX_TITLE_WORDS = 5;

export function buildBranchName({
  baseBranch,
  issue,
  projectType,
}: {
  baseBranch: string;
  issue: Pick<Issue, 'number' | 'title'>;
  projectType: ProjectType;
}): string {
  const titleWords = buildTitleWords(issue.title);
  const fixWords = projectType === 'bug' && titleWords[0] !== 'fix' ? ['fix'] : [];
  return [baseBranch, issue.number, ...fixWords, ...titleWords].filter(Boolean).join('-');
}

export function buildWorktreeName(branch: string, baseBranch: string): string {
  const basePrefix = `${baseBranch}-`;
  const name = branch.startsWith(basePrefix) ? branch.slice(basePrefix.length) : branch;
  return name.replaceAll('/', '-');
}

function buildTitleWords(title: string): string[] {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !STOP_WORDS.has(word))
    .slice(0, MAX_TITLE_WORDS);
}
