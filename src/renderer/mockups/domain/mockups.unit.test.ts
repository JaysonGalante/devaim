import { describe, expect, it } from 'vitest';
import { generateFigmaFrame, generateFigmaLink } from '#test-support/generators/figma.ts';
import { groupByPage, nameLink } from './mockups.ts';

describe('the name of a Figma link', () => {
  it.each([
    { link: 'a file', nodeId: null, name: 'AbC123' },
    { link: 'a frame of a file', nodeId: '1:2', name: 'AbC123 · 1:2' },
  ])('tells $link', ({ nodeId, name }) => {
    expect(nameLink(generateFigmaLink({ fileKey: 'AbC123', nodeId }))).toBe(name);
  });
});

describe('the pages of a Figma file', () => {
  it('hold their frames, in the order of the file', () => {
    const [first, second, third] = ['Flow', 'Emails', 'Flow'].map((pageName) => generateFigmaFrame({ pageName }));

    const pages = groupByPage([first, second, third].filter((frame) => frame !== undefined));

    expect(pages).toEqual([
      { name: 'Flow', frames: [first, third] },
      { name: 'Emails', frames: [second] },
    ]);
  });
});
