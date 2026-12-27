import { describe, expect, it } from 'vitest';
import { listIconFiles, parseIcon, readIconFile } from '#test-support/icons.ts';
import { ICONS } from './icons.ts';

const SHAPES = ['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'];
const TEXT_COLOR = 'currentColor';

describe('the files of the icons', () => {
  it('each have their name in icons.ts, so that a screen can use them', () => {
    expect(listIconFiles()).toEqual(Object.keys(ICONS).sort());
  });

  it.each(listIconFiles())('%s.svg takes the size and the color of the text around it', (name) => {
    expect(listFaults(readIconFile(name))).toEqual([]);
  });

  it('are different drawings, so that each icon tells one thing', () => {
    const drawings = listIconFiles().map((name) => parseIcon(readIconFile(name)).innerHTML);

    expect(new Set(drawings).size).toBe(drawings.length);
  });

  it.each([
    {
      from: 'Lucide',
      svg: '<svg class="lucide lucide-bell" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 4z"/></svg>',
      faults: [],
    },
    {
      from: 'Tabler',
      svg: '<svg class="icon icon-tabler" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path stroke="none" d="M0 0h24v24H0z" fill="none"/><path d="M4 4z"/></svg>',
      faults: ['<path> draws nothing: remove it'],
    },
    {
      from: 'Material Symbols',
      svg: '<svg viewBox="0 -960 960 960" fill="#e3e3e3"><path d="M4 4z"/><path d="M8 8z"/></svg>',
      faults: ['<svg> has the fixed color fill="#e3e3e3": write currentColor'],
    },
    {
      from: 'Octicons',
      svg: '<svg viewBox="0 0 16 16"><path d="M4 4z"/></svg>',
      faults: ['<path> is black: give it fill="currentColor", or fill="none"'],
    },
    {
      from: 'Figma',
      svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><g id="bell"><path d="M4 4z" stroke="#1E1E1E"/></g></svg>',
      faults: ['<path> has the fixed color stroke="#1E1E1E": write currentColor', '<g> has an id: remove it'],
    },
    {
      from: 'a file with a title and styles',
      svg: '<svg fill="currentColor" color="#000"><title>Bell</title><path class="a" style="fill: red" d="M4 4z"/></svg>',
      faults: [
        'it has no viewBox, so it cannot take another size',
        '<title> is not a shape: remove it',
        '<svg> has a color: remove it',
        '<path> has a class: remove it',
        '<path> has a style: remove it',
      ],
    },
  ])('say what to change in an icon of $from', ({ svg, faults }) => {
    expect(listFaults(svg)).toEqual(faults);
  });
});

// Why the window cannot draw an SVG file as an icon, in words that say what to change in the file.
function listFaults(svg: string): string[] {
  const icon = parseIcon(svg);
  const inside = [...icon.querySelectorAll('*')];
  return [
    ...(icon.hasAttribute('viewBox') ? [] : ['it has no viewBox, so it cannot take another size']),
    ...inside.filter(({ tagName }) => !SHAPES.includes(tagName)).map(({ tagName }) => `<${tagName}> is not a shape: remove it`),
    ...new Set(inside.filter(({ tagName }) => SHAPES.includes(tagName) && tagName !== 'g').flatMap(listColorFaults)),
    // The plugin of the icons leaves out the class of the <svg>.
    ...listExtraAttributes(icon, ['id', 'style', 'color']),
    ...inside.flatMap((element) => listExtraAttributes(element, ['id', 'class', 'style', 'color'])),
  ];
}

// A shape without a color takes the one of the elements around it. In SVG, a shape is filled with black by default.
function listColorFaults(shape: Element): string[] {
  const colors = ['fill', 'stroke'].map((attribute) => {
    const owner = shape.closest(`[${attribute}]`);
    return { attribute, owner, color: owner?.getAttribute(attribute) ?? (attribute === 'fill' ? 'black' : 'none') };
  });
  if (colors.every(({ color }) => color === 'none')) return [`<${shape.tagName}> draws nothing: remove it`];
  return colors
    .filter(({ color }) => color !== 'none' && color !== TEXT_COLOR)
    .map(({ attribute, owner, color }) =>
      owner
        ? `<${owner.tagName}> has the fixed color ${attribute}="${color}": write currentColor`
        : `<${shape.tagName}> is black: give it fill="currentColor", or fill="none"`,
    );
}

function listExtraAttributes({ tagName, attributes }: Element, extra: readonly string[]): string[] {
  return [...attributes]
    .filter(({ name }) => extra.includes(name))
    .map(({ name }) => `<${tagName}> has ${name === 'id' ? 'an' : 'a'} ${name}: remove it`);
}
