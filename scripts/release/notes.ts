import fs from 'node:fs';
import path from 'node:path';
import { extractReleaseNotes } from './changelog.ts';

const ROOT_DIRECTORY = path.join(import.meta.dirname, '..', '..');
const [version] = process.argv.slice(2);
if (!version) throw new Error('Give the version: node scripts/release/notes.ts 0.2.0');

console.log(extractReleaseNotes(fs.readFileSync(path.join(ROOT_DIRECTORY, 'CHANGELOG.md'), 'utf8'), version));
