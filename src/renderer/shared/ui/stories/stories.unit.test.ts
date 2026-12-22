import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The design-system explorer shows a story for each component of shared/ui (docs/window/design-system.md#the-explorer).
const UI_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function listFiles(suffix: string): string[] {
  return fs
    .readdirSync(UI_DIRECTORY)
    .filter((name) => name.endsWith(suffix))
    .map((name) => name.slice(0, -suffix.length))
    .sort();
}

describe('the stories of the design-system explorer', () => {
  it('show every component of shared/ui', () => {
    const components = listFiles('.vue').filter((name) => !name.endsWith('.story'));

    const withoutStory = components.filter((name) => !fs.existsSync(path.join(UI_DIRECTORY, `${name}.story.vue`)));

    expect(withoutStory).toEqual([]);
  });

  it('each show a component that exists', () => {
    const stories = listFiles('.story.vue');

    const withoutComponent = stories.filter((name) => !fs.existsSync(path.join(UI_DIRECTORY, `${name}.vue`)));

    expect(withoutComponent).toEqual([]);
  });

  it('each name the component they show in their title', () => {
    const wrongTitles = listFiles('.story.vue').filter((name) => {
      const story = fs.readFileSync(path.join(UI_DIRECTORY, `${name}.story.vue`), 'utf8');
      return !new RegExp(`<Story title="[A-Za-z]+/${name}"`).test(story);
    });

    expect(wrongTitles).toEqual([]);
  });
});
