import { isProjectType } from '#main/projects/domain/project-types.ts';
import { DEVAIM_REPOSITORY } from '#main/shared/domain/devaim-repository.ts';
import type { CoreSkill, CoreSkillDraft, ProjectType, SkillSource, SkillUsage } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

export const SKILL_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const SKILL_FILE_NAME = 'SKILL.md';
export const SKILL_NAME_PATTERN = '[a-z0-9]+(?:-[a-z0-9]+)*';

const SKILL_NAME = new RegExp(`^${SKILL_NAME_PATTERN}$`);
const GITHUB_REPO = /^[\w.-]+\/[\w.-]+$/;
const GIT_REF = /^[\w./-]*$/;
const SOURCE_KINDS: Array<SkillSource['kind']> = ['repository', 'github', 'plugin'];
const USAGES: SkillUsage[] = ['brief', 'review'];

export const BUILT_IN_SKILLS: CoreSkill[] = [
  buildBuiltInSkill('bug', 'investigation-fundamentals', buildDevaimSkillSource('investigation-fundamentals'), 'brief'),
  buildBuiltInSkill('bug', 'investigate-bug', { kind: 'repository', path: buildRepositorySkillPath('investigate-bug') }, 'brief'),
  buildBuiltInSkill('dri', 'dri-fundamentals', buildDevaimSkillSource('dri-fundamentals'), 'brief'),
  buildBuiltInSkill('feature', 'feature-fundamentals', buildDevaimSkillSource('feature-fundamentals'), 'brief'),
  buildBuiltInSkill('feature', 'functional-review', { kind: 'repository', path: buildRepositorySkillPath('functional-review') }, 'review'),
  buildBuiltInSkill(
    'feature',
    'accessibility-check',
    { kind: 'repository', path: buildRepositorySkillPath('accessibility-check') },
    'review',
  ),
  buildBuiltInSkill('feature', 'fresh-review', { kind: 'plugin' }, 'review'),
  buildBuiltInSkill(
    'feature',
    'ui-regression-hunt',
    { kind: 'repository', path: buildRepositorySkillPath('ui-regression-hunt') },
    'review',
  ),
];

export function buildRepositorySkillPath(name: string): string {
  return `.claude/skills/${name}`;
}

export function buildCoreSkill(draft: CoreSkillDraft, skillsOfType: CoreSkill[]): CoreSkill {
  if (!isProjectType(draft.projectType) || !SOURCE_KINDS.includes(draft.source?.kind) || !USAGES.includes(draft.usage)) {
    throw new Error('The skill draft is not valid.');
  }
  const skill: CoreSkill = {
    id: buildCoreSkillId(draft),
    projectType: draft.projectType,
    name: draft.name,
    source: normalizeSource(draft.source, draft.name),
    usage: draft.projectType === 'feature' ? draft.usage : 'brief',
    isBuiltIn: false,
    isEnabled: true,
  };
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
  return first.id === second.id && first.isEnabled === second.isEnabled && JSON.stringify(first.source) === JSON.stringify(second.source);
}

function buildBuiltInSkill(projectType: ProjectType, name: string, source: SkillSource, usage: SkillUsage): CoreSkill {
  return { id: buildCoreSkillId({ projectType, name }), projectType, name, source, usage, isBuiltIn: true, isEnabled: true };
}

function buildDevaimSkillSource(name: string): SkillSource {
  return { kind: 'github', repo: DEVAIM_REPOSITORY, ref: '', path: `skills/${name}` };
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
