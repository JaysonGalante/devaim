import type { CoreSkillView } from '#shared/contract';
import { generateNumber } from './sequence.ts';

// A core skill as Settings → Skills lists it: added by the user from the repository, turned on and found, never synced.
export function generateCoreSkill(overrides: Partial<CoreSkillView> = {}): CoreSkillView {
  const projectType = overrides.projectType ?? 'feature';
  const name = overrides.name ?? `skill-${generateNumber()}`;
  return {
    id: `${projectType}-${name}`,
    projectType,
    name,
    source: { kind: 'repository', path: `.claude/skills/${name}` },
    usage: 'review',
    isBuiltIn: false,
    isEnabled: true,
    isFound: true,
    sync: null,
    ...overrides,
  };
}
