import assert from 'node:assert/strict';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { VALID_TOKEN, startFakeServices } from '#test-support/fake-services.ts';
import { createTestCollection } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { Project } from '../../../shared/contract/projects.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import { createConfluenceMirror } from '../../confluence/infrastructure/confluence-mirror.ts';
import { createFigmaClient } from '../../integrations/figma-client.ts';
import { createDevaimFileStore } from '../../projects/infrastructure/devaim-files.ts';
import { fetchFigmaMockups, listFigmaLinks } from './figma-mockups.ts';

async function setUpFigma(token: string | null = VALID_TOKEN) {
  const services = await startFakeServices();
  after(() => services.close());
  return { figma: createFigmaClient(() => token, services.figmaUrl) };
}

describe('listFigmaLinks', () => {
  it('finds the Figma links of the issue and of the Confluence pages', () => {
    const root = createTemporaryDirectory();
    const devaimFiles = createDevaimFileStore();
    const confluenceMirror = createConfluenceMirror(devaimFiles);
    const projects = createTestCollection<Project>(root, 'project');
    const project = generateProject({ worktreePath: path.join(root, 'worktree') });
    projects.insert(project);
    devaimFiles.write(project, 'issue.md', 'Mockups: https://www.figma.com/design/FigKey1/Reminders');
    confluenceMirror.replaceMirror(project, {
      tree: { syncedAt: '', root: { id: '100', title: 'Spec', url: '', version: 1, baseVersion: 1, lossyElementCount: 0, children: [] } },
      index: '',
      pages: [{ id: '100', content: 'Emails: https://www.figma.com/design/FigKey2/Emails?node-id=4-2', syncedContent: '' }],
    });

    const links = listFigmaLinks({ projects, devaimFiles, confluenceMirror, figma: createFigmaClient(() => null) }, project.id);

    assert.deepEqual(
      links.map(({ fileKey, nodeId }) => ({ fileKey, nodeId })),
      [
        { fileKey: 'FigKey1', nodeId: null },
        { fileKey: 'FigKey2', nodeId: '4:2' },
      ],
    );
  });
});

describe('fetchFigmaMockups', () => {
  it('lists every frame of the file, page by page, with its rendered image', async () => {
    const dependencies = await setUpFigma();

    const mockups = await fetchFigmaMockups(dependencies, {
      fileKey: 'FigKey1',
      nodeId: null,
      url: 'https://www.figma.com/design/FigKey1/Reminders',
    });

    assert.deepEqual(
      mockups.frames.map(({ name, pageName }) => [pageName, name]),
      [
        ['Reminder flow', 'Team list'],
        ['Reminder flow', 'Send a reminder'],
        ['Emails', 'Reminder email'],
      ],
    );
    assert.equal(
      mockups.frames.every((frame) => frame.imageUrl?.endsWith('.svg')),
      true,
    );
  });

  it('asks for a Figma token when none is saved', async () => {
    const dependencies = await setUpFigma(null);

    const act = () => fetchFigmaMockups(dependencies, { fileKey: 'FigKey1', nodeId: null, url: '' });

    await assert.rejects(
      act,
      (error: unknown) =>
        error instanceof UserFacingError && error.text.key === 'Add your Figma personal access token in Settings to see the mockups.',
    );
  });
});
