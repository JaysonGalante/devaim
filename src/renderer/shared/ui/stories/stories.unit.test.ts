import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The design-system explorer shows a story for each component of shared/ui (docs/window/design-system.md#the-explorer).
const UI_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// The files of shared/ui with the suffix, by their path without it, such as actions/BaseButton.
function listFiles(suffix: string): string[] {
  return fs
    .readdirSync(UI_DIRECTORY, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith(suffix))
    .map((file) => file.slice(0, -suffix.length))
    .sort();
}

const listStories = () => listFiles('.story.vue');
const listComponents = () => listFiles('.vue').filter((file) => !file.endsWith('.story'));

describe('the stories of the design-system explorer', () => {
  it('show every component of shared/ui, each next to it', () => {
    const [stories, components] = [listStories(), listComponents()];

    expect(components).not.toEqual([]);
    expect(stories).toEqual(components);
  });

  it('each show a component under its name, in the group that its folder is named after', () => {
    const titles = listStories().map((file) => {
      const story = fs.readFileSync(path.join(UI_DIRECTORY, `${file}.story.vue`), 'utf8');
      return /<Story title="([^"]+)"/.exec(story)?.[1] ?? 'no title';
    });

    expect(titles).toEqual(
      listStories().map((file) => {
        const [folder = '', name = ''] = file.split(path.sep);
        return `${folder.charAt(0).toUpperCase()}${folder.slice(1)}/${name}`;
      }),
    );
  });
});
