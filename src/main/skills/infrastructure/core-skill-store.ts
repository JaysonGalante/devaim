import { PROJECT_TYPE_NAMES } from '#main/projects/domain/project-types.ts';
import { readJsonFile, writeJsonFile } from '#main/shared/infrastructure/json-file.ts';
import type { CoreSkill, ProjectType } from '#shared/contract';
import type { CoreSkillStore } from '../application/ports.ts';
import { DEFAULT_CORE_SKILLS, filterSkillsOfType } from '../domain/core-skills.ts';

type StoredCoreSkills = Partial<Record<ProjectType, CoreSkill[]>>;

export function createCoreSkillStore({ filePath }: { filePath: () => string }): CoreSkillStore {
  const fetchStored = () => readJsonFile<StoredCoreSkills>(filePath(), {});
  return {
    fetchAll() {
      const stored = fetchStored();
      return PROJECT_TYPE_NAMES.flatMap((projectType) => stored[projectType] ?? filterSkillsOfType(DEFAULT_CORE_SKILLS, projectType));
    },
    saveSkillsOfType(projectType, skills) {
      const { [projectType]: _replacedSkills, ...otherTypes } = fetchStored();
      writeJsonFile(filePath(), skills === null ? otherTypes : { ...otherTypes, [projectType]: skills });
    },
  };
}
