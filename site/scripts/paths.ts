// The folders that the build of the site reads and writes.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPOSITORY_ROOT = path.resolve(SITE_ROOT, '..');
// The pages, as VitePress reads them: copies of the files of the repository, and the pages the site generates.
export const CONTENT_ROOT = path.join(SITE_ROOT, '.content');
// What the build of the content leaves for the config and the theme: the map of the pages, the data of Coming soon.
export const GENERATED_ROOT = path.join(SITE_ROOT, '.generated');
