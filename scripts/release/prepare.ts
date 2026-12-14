import fs from 'node:fs';
import path from 'node:path';
import { prepareRelease } from './changelog.ts';

const ROOT_DIRECTORY = path.join(import.meta.dirname, '..', '..');
const CHANGELOG_PATH = path.join(ROOT_DIRECTORY, 'CHANGELOG.md');
const { version: currentVersion } = JSON.parse(fs.readFileSync(path.join(ROOT_DIRECTORY, 'package.json'), 'utf8')) as { version: string };

const release = prepareRelease({
  changelog: fs.readFileSync(CHANGELOG_PATH, 'utf8'),
  currentVersion,
  date: new Date().toISOString().slice(0, 10),
});
if (release) {
  fs.writeFileSync(CHANGELOG_PATH, release.changelog);
  console.log(release.version);
}
