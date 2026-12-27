import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Markup, describeMarkup } from './markup.ts';

const ICON_FOLDER = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/renderer/assets/icons');

// The files of the icons, without their extension. The file manager of the computer can add others, such as .DS_Store.
export function listIconFiles(): string[] {
  return fs
    .readdirSync(ICON_FOLDER)
    .filter((file) => file.endsWith('.svg'))
    .map((file) => path.basename(file, '.svg'))
    .sort();
}

export function readIconFile(name: string): string {
  return fs.readFileSync(path.join(ICON_FOLDER, `${name}.svg`), 'utf8');
}

export function parseIcon(svg: string): Element {
  return new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
}

// The icon that an element of the window shows, by the name of its file. A test that uses it goes on when a file is replaced.
export function findShownIcon(element: Element): string | undefined {
  const drawing = element.querySelector('.icon > svg');
  if (!drawing) return undefined;
  const shown = JSON.stringify(describeShapes(drawing));
  return listIconFiles().find((name) => JSON.stringify(describeShapes(parseIcon(readIconFile(name)))) === shown);
}

// What an icon draws, without the line breaks that drawing tools write in a long path or between the shapes.
function describeShapes(icon: Element): Array<Markup | null> {
  return [...icon.children].map((shape) => describeMarkup(shape, (_name, value) => value.replace(/\s+/g, ' ').trim()));
}
