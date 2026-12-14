import fs from 'node:fs';
import path from 'node:path';
import type { GithubFolderSource, SyncedSkillFolders } from '#main/skills/application/ports.ts';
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
    const commit = await mirrorSkill(skill, { origin, skillFolders }).catch((error: unknown) => {
      throw new Error(`Cannot mirror ${skill.name} from ${skill.repo} (${skill.ref}, ${skill.folder}): ${(error as Error).message}`);
    });
    if (commit !== null) updatedSkills.push({ ...skill, commit });
  }
  const mirroredSkills = skills.map((skill) => updatedSkills.find(({ name }) => name === skill.name) ?? skill);
  fs.writeFileSync(manifestPath, `${JSON.stringify(mirroredSkills, null, 2)}\n`);
  return updatedSkills;
}

async function mirrorSkill(
  { name, repo, ref, folder, commit: copiedCommit }: MirroredSkill,
  { origin, skillFolders }: { origin: GithubFolderSource; skillFolders: SyncedSkillFolders },
): Promise<string | null> {
  const commit = await origin.fetchFolderCommit({ repo, ref, folder });
  if (commit === copiedCommit && skillFolders.has(name)) return null;
  await skillFolders.replace(name, (directory) => origin.downloadFolder({ repo, commit, folder, directory }));
  return commit;
}
