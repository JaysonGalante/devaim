import { describe, expect, it } from 'vitest';
import { generateProject } from '#test-support/generators/project.ts';
import { listRepositoryIds } from './repositories.ts';

describe('listRepositoryIds', () => {
  it('gives each repository of the projects and of their branches once, without those not known yet', () => {
    const projects = [
      generateProject({ repositoryId: 'shop', branches: [{ branch: 'a', worktreePath: '/a', repositoryId: 'api' }] }),
      generateProject({ repositoryId: 'api' }),
      generateProject({ repositoryId: undefined }),
      generateProject({ repositoryId: 'docs', branches: [{ branch: 'b', worktreePath: '/b', repositoryId: 'shop' }] }),
    ];

    expect(listRepositoryIds(projects)).toEqual(['shop', 'api', 'docs']);
  });
});
