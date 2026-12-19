import type { ProjectType } from './projects.ts';

// 'app' is the source of devaim's own skills, read from the copy shipped with the app. The user cannot add one.
export type SkillSource =
  | { kind: 'repository'; path: string }
  | { kind: 'github'; repo: string; ref: string; path: string }
  | { kind: 'plugin' }
  | { kind: 'app' };

export type SkillUsage = 'brief' | 'review';

export interface CoreSkill {
  id: string;
  projectType: ProjectType;
  name: string;
  source: SkillSource;
  usage: SkillUsage;
  isBuiltIn: boolean;
  isEnabled: boolean;
}

export type CoreSkillDraft = Pick<CoreSkill, 'projectType' | 'name' | 'source' | 'usage'>;

export interface SkillSync {
  id: string;
  commit: string | null;
  checkedAt: string;
  errorMessage: string | null;
}

export interface CoreSkillView extends CoreSkill {
  isFound: boolean;
  sync: SkillSync | null;
}
