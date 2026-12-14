import path from 'node:path';
import { createGithubCli } from '#main/integrations/github-cli.ts';
import { mirrorSkills } from './mirror-skills.ts';

const MIRROR_DIRECTORY = path.join(import.meta.dirname, '..', '..', 'skills', 'mirrored');

const updatedSkills = await mirrorSkills({ origin: createGithubCli(), mirrorDirectory: MIRROR_DIRECTORY });
for (const { name, repo, folder, commit } of updatedSkills) {
  console.log(`- \`${name}\`: [${repo}@${commit.slice(0, 7)}](https://github.com/${repo}/tree/${commit}/${folder})`);
}
