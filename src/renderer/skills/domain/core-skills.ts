import type { CoreSkillDraft, CoreSkillView, ProjectType, SkillSource, SkillSync, SkillUsage } from '#shared/contract';
import { UnreachableCaseError, decodeErrorMessage, describeError } from '#shared/errors.ts';
import { type MessageKey, type Text, text } from '#shared/i18n/text.ts';

// The sources a user adds a skill from. devaim's own skills come with the app: no one adds them.
export type AddedSkillSourceKind = Exclude<SkillSource['kind'], 'app'>;

// What the form that adds a skill to a project type holds. Usage stays "As a review" for the types that do not ask,
// as the old section sent it.
export interface SkillFormValues {
  readonly name: string;
  readonly sourceKind: AddedSkillSourceKind;
  readonly usage: SkillUsage;
  readonly repo: string;
  readonly ref: string;
  readonly folder: string;
}

// Why the last add of a project type failed, null once its next add starts, and how many of its adds failed, so that
// a screen reader says each failure, even in the same words.
export interface SkillAddOutcome {
  readonly error: unknown;
  readonly failures: number;
}

// What the status line of Settings → Skills says: how the last check of the skills from GitHub went, or why the last
// read or change failed. Nothing says it until one of them happens.
export type SkillsStatus = { readonly kind: 'message'; readonly message: Text } | { readonly kind: 'error'; readonly error: unknown };

interface Choice<Value extends string> {
  readonly value: Value;
  readonly label: Text;
}

export const SKILL_SOURCE_CHOICES: readonly Choice<AddedSkillSourceKind>[] = [
  { value: 'repository', label: text('settings.skills.repositoryKind') },
  { value: 'github', label: text('settings.skills.githubKind') },
  { value: 'plugin', label: text('settings.skills.pluginSource') },
];

export const SKILL_USAGE_CHOICES: readonly Choice<SkillUsage>[] = [
  { value: 'review', label: text('settings.skills.asReview') },
  { value: 'brief', label: text('settings.skills.forBrief') },
];

export const EMPTY_SKILL_FORM: SkillFormValues = { name: '', sourceKind: 'repository', usage: 'review', repo: '', ref: '', folder: '' };

// What the fields of the form show while empty, as examples. The folder shows the folder of the name typed, or of the
// example name.
export const SKILL_FORM_EXAMPLES = { name: 'bug-triage', repo: 'acme/app', ref: 'dev' } as const;
const SHORT_COMMIT_LENGTH = 7;
const PROJECT_TYPE_HINTS: Record<ProjectType, MessageKey> = {
  bug: 'settings.skills.bugHint',
  dri: 'settings.skills.driHint',
  feature: 'settings.skills.featureHint',
  free: 'settings.skills.freeHint',
};

// What the agents of a project type do with its skills.
export function describeProjectTypeSkills(projectType: ProjectType): Text {
  return text(PROJECT_TYPE_HINTS[projectType]);
}

export function describeUsage(usage: SkillUsage): Text {
  switch (usage) {
    case 'review':
      return text('settings.skills.usedAsReview');
    case 'brief':
      return text('settings.skills.usedForBrief');
    default:
      throw new UnreachableCaseError(usage);
  }
}

// Where devaim takes the skill from. A built-in skill of the repository falls back on the copy that comes with devaim.
export function describeSource({ source, isBuiltIn }: CoreSkillView): Text {
  switch (source.kind) {
    case 'app':
      return text('settings.skills.appSource');
    case 'github':
      return source.ref
        ? text('settings.skills.githubSource', { repo: source.repo, ref: source.ref, folder: source.path })
        : text('settings.skills.githubSourceDefaultBranch', { repo: source.repo, folder: source.path });
    case 'repository':
      return text(isBuiltIn ? 'settings.skills.repositorySourceOrDevaim' : 'settings.skills.repositorySource', { folder: source.path });
    case 'plugin':
      return text('settings.skills.pluginSource');
    default:
      throw new UnreachableCaseError(source);
  }
}

// How to make a skill turned on, but not found, found: nothing for a skill from GitHub, whose check says why.
export function describeMissingSkill({ source, isEnabled, isFound }: CoreSkillView): Text | null {
  if (!isEnabled || isFound) return null;
  if (source.kind === 'plugin') return text('settings.skills.installPlugin');
  if (source.kind === 'repository') return text('settings.skills.notInMainClone');
  return null;
}

// The last check of a skill from GitHub, at the time given in the window language: the commit it found, if any.
export function describeLastCheck(sync: SkillSync, time: Text | string): Text {
  return sync.commit
    ? text('settings.skills.commitChecked', { commit: sync.commit.slice(0, SHORT_COMMIT_LENGTH), time })
    : text('settings.skills.checked', { time });
}

// Why the last check of a skill from GitHub failed, if it did.
export function describeLastCheckFailure(sync: SkillSync): Text | null {
  return sync.errorMessage ? text('settings.skills.lastCheckFailed', { message: decodeErrorMessage(sync.errorMessage) }) : null;
}

// How Sync now went, from the skills it answers: the skills from GitHub that are turned on, and their checks.
export function describeSyncResult(skills: readonly CoreSkillView[]): Text {
  const githubSkills = skills.filter((skill) => skill.source.kind === 'github' && skill.isEnabled);
  if (githubSkills.length === 0) return text('settings.skills.noGithubSkill');
  const failedCount = githubSkills.filter((skill) => skill.sync?.errorMessage).length;
  return failedCount > 0 ? text('settings.skills.checkFailedCount', { count: failedCount }) : text('settings.skills.upToDate');
}

export function describeSkillsStatus(status: SkillsStatus | null): Text | null {
  if (status === null) return null;
  return status.kind === 'message' ? status.message : describeError(status.error);
}

// What the folder field shows while empty, and its hint, as the user types the name: from GitHub, the folder that holds
// SKILL.md; from the repository, the folder devaim takes when it stays empty.
export function describeFolderField({ name, sourceKind }: Pick<SkillFormValues, 'name' | 'sourceKind'>): {
  placeholder: string;
  hint: Text;
} {
  const skillName = name.trim() || SKILL_FORM_EXAMPLES.name;
  if (sourceKind === 'github') return { placeholder: `skills/${skillName}`, hint: text('settings.skills.folderHint') };
  const folder = `.claude/skills/${skillName}`;
  return { placeholder: folder, hint: text('settings.skills.folderDefaultHint', { folder }) };
}

// The skill the form asks to add, as the old section sent it: the name trimmed, the rest as typed.
export function toCoreSkillDraft(projectType: ProjectType, values: SkillFormValues): CoreSkillDraft {
  return { projectType, name: values.name.trim(), source: toSource(values), usage: values.usage };
}

function toSource({ sourceKind, repo, ref, folder }: SkillFormValues): SkillSource {
  switch (sourceKind) {
    case 'github':
      return { kind: sourceKind, repo, ref, path: folder };
    case 'repository':
      return { kind: sourceKind, path: folder };
    case 'plugin':
      return { kind: sourceKind };
    default:
      throw new UnreachableCaseError(sourceKind);
  }
}

// The row that takes the focus once the row at that index is removed, from the rows left in its list: the one that
// takes its place, else the last one. None once the list is empty: the focus goes elsewhere.
export function chooseRowAfterRemoval(index: number, rowCount: number): number | null {
  return rowCount === 0 ? null : Math.min(index, rowCount - 1);
}
