import fs from 'node:fs';
import path from 'node:path';
import type { GithubFolderSource } from '#main/skills/application/ports.ts';
import { createSyncedSkillFolders } from '#main/skills/infrastructure/synced-skill-folders.ts';

export const MIRRORED_SKILLS_FILE = 'mirrored-skills.json';

export interface MirroredSkill {
  name: string;
  repo: string;
  ref: string;
  folder: string;
  commit: string | null;
}

export async function mirrorSkills({ origin, mirrorDirectory }: { origin: GithubFolderSource; mirrorDirectory: string }) {
  const manifestPath = path.join(mirrorDirectory, MIRRORED_SKILLS_FILE);
  const skills = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as MirroredSkill[];
  const skillFolders = createSyncedSkillFolders({ directory: () => mirrorDirectory });
  const updatedSkills: Array<MirroredSkill & { commit: string }> = [];
  for (const skill of skills) {
    const { name, repo, folder } = skill;
    const commit = await origin.fetchFolderCommit(skill);
    if (commit === skill.commit && skillFolders.has(name)) continue;
    await skillFolders.replace(name, (directory) => origin.downloadFolder({ repo, commit, folder, directory }));
    updatedSkills.push({ ...skill, commit });
  }
  const mirroredSkills = skills.map((skill) => updatedSkills.find(({ name }) => name === skill.name) ?? skill);
  fs.writeFileSync(manifestPath, `${JSON.stringify(mirroredSkills, null, 2)}\n`);
  return updatedSkills;
}
