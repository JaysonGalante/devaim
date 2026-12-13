import { isProjectType } from '#main/projects/domain/project-types.ts';
import type { CoreSkill, CoreSkillDraft, ProjectType, SkillSource } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

export const SKILL_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const SKILL_FILE_NAME = 'SKILL.md';
export const SKILL_NAME_PATTERN = '[a-z0-9]+(?:-[a-z0-9]+)*';

const SKILL_NAME = new RegExp(`^${SKILL_NAME_PATTERN}$`);
const GITHUB_REPO = /^[\w.-]+\/[\w.-]+$/;
const GIT_REF = /^[\w./-]*$/;
const SOURCE_KINDS: Array<SkillSource['kind']> = ['repository', 'github', 'plugin'];

export const DEFAULT_CORE_SKILLS: CoreSkill[] = [
  buildDefaultSkill('bug', 'investigate-bug', { kind: 'repository', path: buildRepositorySkillPath('investigate-bug') }),
  buildDefaultSkill('feature', 'functional-review', { kind: 'repository', path: buildRepositorySkillPath('functional-review') }),
  buildDefaultSkill('feature', 'accessibility-check', { kind: 'repository', path: buildRepositorySkillPath('accessibility-check') }),
  buildDefaultSkill('feature', 'fresh-review', { kind: 'plugin' }),
  buildDefaultSkill('feature', 'ui-regression-hunt', { kind: 'repository', path: buildRepositorySkillPath('ui-regression-hunt') }),
];

export function buildRepositorySkillPath(name: string): string {
  return `.claude/skills/${name}`;
}

export function buildCoreSkill(draft: CoreSkillDraft, skillsOfType: CoreSkill[]): CoreSkill {
  if (!isProjectType(draft.projectType) || !SOURCE_KINDS.includes(draft.source?.kind)) throw new Error('The skill draft is not valid.');
  const skill = { ...draft, id: buildCoreSkillId(draft), source: normalizeSource(draft.source, draft.name) };
  if (!SKILL_NAME.test(skill.name)) {
    throw new UserFacingError('A skill name uses lowercase letters, digits and dashes, like investigate-bug.');
  }
  if (skillsOfType.some((existingSkill) => existingSkill.id === skill.id)) {
    throw new UserFacingError('This project type already has the {name} skill.', { name: skill.name });
  }
  assertSkillSource(skill.source);
  return skill;
}

export function filterSkillsOfType(skills: CoreSkill[], projectType: ProjectType): CoreSkill[] {
  return skills.filter((skill) => skill.projectType === projectType);
}

export function isSameSkill(first: CoreSkill, second: CoreSkill): boolean {
  return first.id === second.id && JSON.stringify(first.source) === JSON.stringify(second.source);
}

function buildDefaultSkill(projectType: ProjectType, name: string, source: SkillSource): CoreSkill {
  return { id: buildCoreSkillId({ projectType, name }), projectType, name, source };
}

function buildCoreSkillId({ projectType, name }: Pick<CoreSkillDraft, 'projectType' | 'name'>): string {
  return `${projectType}-${name}`;
}

function normalizeSource(source: SkillSource, name: string): SkillSource {
  if (source.kind === 'repository') return { kind: 'repository', path: trimFolder(source.path) || buildRepositorySkillPath(name) };
  if (source.kind === 'github') return { kind: 'github', repo: source.repo.trim(), ref: source.ref.trim(), path: trimFolder(source.path) };
  return { kind: 'plugin' };
}

function trimFolder(folder: string): string {
  return folder
    .trim()
    .replace(/^\.\/+/, '')
    .replace(/\/+$/, '');
}

function assertSkillSource(source: SkillSource): void {
  if (source.kind === 'plugin') return;
  if (!isRelativeFolder(source.path)) {
    throw new UserFacingError('The folder of a skill is a path inside the repository, like .claude/skills/investigate-bug.');
  }
  if (source.kind === 'github' && !GITHUB_REPO.test(source.repo)) {
    throw new UserFacingError('A GitHub repository is written owner/name, like acme/app.');
  }
  if (source.kind === 'github' && !GIT_REF.test(source.ref)) {
    throw new UserFacingError('Enter a branch, tag or commit, like main, or leave it empty for the default branch.');
  }
}

function isRelativeFolder(folder: string): boolean {
  return folder.length > 0 && !folder.startsWith('/') && !folder.split('/').some((part) => part === '..' || part === '');
}
