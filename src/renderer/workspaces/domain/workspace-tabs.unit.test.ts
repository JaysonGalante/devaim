import { describe, expect, it } from 'vitest';
import type { ProjectType } from '#shared/contract';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { listDocumentTabs, listTerminalTabs } from './workspace-tabs.ts';

const render = createTextRenderer('en');

describe('listDocumentTabs', () => {
  it.each<{ type: ProjectType; expected: string[] }>([
    { type: 'bug', expected: ['Dashboard', 'Investigation', 'Issue', 'Changes'] },
    { type: 'dri', expected: ['Dashboard', 'Mockups', 'Issue', 'Changes'] },
    { type: 'feature', expected: ['Issue', 'Decisions', 'Git tree', 'Review', 'Changes'] },
    { type: 'free', expected: ['Issue', 'Changes', 'Git tree'] },
  ])('gives the documents of a $type project', ({ type, expected }) => {
    const tabs = listDocumentTabs(generateProject({ type }));

    expect(tabs.map(({ label }) => render(label))).toEqual(expected);
  });

  it('gives no issue for a project made from a title', () => {
    const { issue } = generateProject();

    const tabs = listDocumentTabs({ type: 'free', issue: { ...issue, source: 'none' } });

    expect(tabs.map(({ id }) => id)).toEqual(['changes', 'git-tree']);
  });
});

describe('listTerminalTabs', () => {
  it.each([
    { hasSetup: false, expected: ['Agent', 'Shell'] },
    { hasSetup: true, expected: ['Agent', 'Shell', 'Setup'] },
  ])('gives the terminals of a project, with the setup last when it has one: $hasSetup', ({ hasSetup, expected }) => {
    const tabs = listTerminalTabs({ hasSetup });

    expect(tabs.map(({ label }) => render(label))).toEqual(expected);
  });
});
