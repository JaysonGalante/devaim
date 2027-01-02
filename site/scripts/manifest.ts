// What build-content.ts leaves for the config of VitePress: the pages and where they come from, and the menus.
import fs from 'node:fs';
import path from 'node:path';
import type { Language } from './content-map.ts';
import { GENERATED_ROOT } from './paths.ts';

export interface Manifest {
  // Each page copied from the repository: its path in the content, and the file it comes from.
  pages: Record<string, string>;
  // The page that a link to a file of the repository opens. The help index opens the guide index that the site
  // writes in its place.
  targets: Record<string, string>;
  // Every file and folder of the repository that git tracks, for the links and the folder trees.
  files: string[];
  directories: string[];
  // The files the site copies under /repo/, such as the images of the docs.
  assets: string[];
  guide: Record<Language, { page: string; title: string }[]>;
  technical: { contentPath: string; title: string; group: string }[];
  texts: Record<Language, { tagline: string; intro: string }>;
}

export const MANIFEST_PATH = path.join(GENERATED_ROOT, 'manifest.json');
export const COMING_SOON_PATH = path.join(GENERATED_ROOT, 'coming-soon.json');
export const HOME_DATA_PATH = path.join(GENERATED_ROOT, 'home.json');

export function readManifest(): Manifest {
  if (!fs.existsSync(MANIFEST_PATH)) throw new Error('The content of the site is not built: run npm run content in site/ first.');
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;
}
