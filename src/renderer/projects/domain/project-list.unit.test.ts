import { describe, expect, it } from 'vitest';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { addProject, listRemovedProjectIds, removeProject, replaceFolder, replaceProject, upsertProject } from './project-list.ts';

describe('upsertProject', () => {
  it('replaces the project with the same id, in its place', () => {
    const [first, second] = [generateProject(), generateProject()];
    const updated = { ...second, status: 'setup-failed' as const };

    expect(upsertProject([first, second], updated)).toEqual([first, updated]);
  });

  it('puts a project the list does not have first', () => {
    const [known, sent] = [generateProject(), generateProject()];

    expect(upsertProject([known], sent)).toEqual([sent, known]);
  });
});

describe('replaceProject', () => {
  it('replaces the project with the same id, and adds none', () => {
    const [first, second, missing] = [generateProject(), generateProject(), generateProject()];
    const updated = { ...first, isAutoMode: true };

    expect(replaceProject([first, second], updated)).toEqual([updated, second]);
    expect(replaceProject([first, second], missing)).toEqual([first, second]);
  });
});

describe('addProject', () => {
  it('puts a new project first', () => {
    const [known, created] = [generateProject(), generateProject()];

    expect(addProject([known], created)).toEqual([created, known]);
  });

  it('keeps the copy an event already brought, which is newer', () => {
    const created = generateProject({ status: 'setting-up' });
    const sentSince = { ...created, status: 'ready' as const };

    expect(addProject([sentSince], created)).toEqual([sentSince]);
  });
});

describe('removeProject', () => {
  it('removes the project with the id', () => {
    const [kept, removed] = [generateProject(), generateProject()];

    expect(removeProject([kept, removed], removed.id)).toEqual([kept]);
  });
});

describe('listRemovedProjectIds', () => {
  it('lists the projects missing from the remaining ones, in their order', () => {
    const [first, second, third] = [generateProject(), generateProject(), generateProject()];

    expect(listRemovedProjectIds([first, second, third], [second])).toEqual([first.id, third.id]);
  });
});

describe('replaceFolder', () => {
  it('replaces the folder with the same id, in its place', () => {
    const [first, second] = [generateProjectFolder(), generateProjectFolder()];
    const renamed = { ...first, name: 'Renamed' };

    expect(replaceFolder([first, second], renamed)).toEqual([renamed, second]);
  });
});
