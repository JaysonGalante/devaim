import { PROJECT_TYPE_NAMES } from '#main/projects/domain/project-types.ts';
import { readJsonFile, writeJsonFile } from '#main/shared/infrastructure/json-file.ts';
import type { CoreSkill, ProjectType } from '#shared/contract';
import type { CoreSkillStore } from '../application/ports.ts';
import { BUILT_IN_SKILLS, filterSkillsOfType } from '../domain/core-skills.ts';

const LEGACY_BUILT_IN_SKILL_IDS = [
  'bug-investigate-bug',
  'feature-functional-review',
  'feature-accessibility-check',
  'feature-fresh-review',
  'feature-ui-regression-hunt',
];

type AddedSkill = Pick<CoreSkill, 'id' | 'projectType' | 'name' | 'source' | 'usage'>;

interface StoredSkillsOfType {
  addedSkills?: AddedSkill[];
  disabledSkillIds?: string[];
}

type StoredCoreSkills = Partial<Record<ProjectType, StoredSkillsOfType | AddedSkill[]>>;

export function createCoreSkillStore({ filePath }: { filePath: () => string }): CoreSkillStore {
  const fetchStoredType = (projectType: ProjectType) => readStoredType(readJsonFile<StoredCoreSkills>(filePath(), {}), projectType);
  const saveStoredType = (projectType: ProjectType, changes: StoredSkillsOfType) => {
    const stored = readJsonFile<StoredCoreSkills>(filePath(), {});
    writeJsonFile(filePath(), { ...stored, [projectType]: { ...readStoredType(stored, projectType), ...changes } });
  };
  return {
    fetchAll() {
      return PROJECT_TYPE_NAMES.flatMap((projectType) => {
        const { addedSkills = [], disabledSkillIds = [] } = fetchStoredType(projectType);
        const builtInSkills = filterSkillsOfType(BUILT_IN_SKILLS, projectType);
        return [
          ...builtInSkills.map((skill) => ({ ...skill, isEnabled: !disabledSkillIds.includes(skill.id) })),
          ...addedSkills
            .filter((addedSkill) => !builtInSkills.some((builtInSkill) => builtInSkill.id === addedSkill.id))
            .map((addedSkill) => ({ ...addedSkill, isBuiltIn: false, isEnabled: true })),
        ];
      });
    },
    saveAddedSkills: (projectType, skills) =>
      saveStoredType(projectType, { addedSkills: skills.map(({ id, name, source, usage }) => ({ id, projectType, name, source, usage })) }),
    saveDisabledSkillIds: (projectType, disabledSkillIds) => saveStoredType(projectType, { disabledSkillIds }),
  };
}

function readStoredType(stored: StoredCoreSkills, projectType: ProjectType): StoredSkillsOfType {
  const storedType = stored[projectType];
  if (!Array.isArray(storedType)) return storedType ?? {};
  const builtInSkills = filterSkillsOfType(BUILT_IN_SKILLS, projectType);
  return {
    addedSkills: storedType
      .filter((skill) => !builtInSkills.some((builtInSkill) => builtInSkill.id === skill.id))
      .map((skill) => ({ ...skill, usage: projectType === 'feature' ? 'review' : 'brief' })),
    disabledSkillIds: LEGACY_BUILT_IN_SKILL_IDS.filter(
      (skillId) => skillId.startsWith(`${projectType}-`) && !storedType.some((skill) => skill.id === skillId),
    ),
  };
}
