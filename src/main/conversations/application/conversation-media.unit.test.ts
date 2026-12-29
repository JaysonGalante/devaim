import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { createIdleAgent, createIdleConversation } from '#test-support/running-agent.ts';
import { type MediaDependencies, findProjectMedia, openMedia } from './conversation-media.ts';
import type { FoundProjectMedia } from './ports.ts';

const PROJECT = generateProject({ worktreePath: '/worktree' });
const SHOT = { mimeType: 'image/png', content: Buffer.from('a shot') };

describe('findProjectMedia', () => {
  it('gives the files that are there, each once, in the order of their names', async () => {
    const dependencies = createDependencies();

    const media = await findProjectMedia(dependencies, PROJECT.id, ['b.png', 'gone.png', 'a.png', './b.png']);

    assert.deepEqual(
      media.map(({ path }) => path),
      ['b.png', 'a.png'],
    );
  });
});

describe('openMedia', () => {
  it('opens a file of the folder of the project', async () => {
    const media = await openMedia(createDependencies(), { source: 'project', projectId: PROJECT.id, path: 'a.png' });

    assert.deepEqual(media, describeFile('a.png'));
  });

  it('opens a file that the conversation holds', async () => {
    const media = await openMedia(createDependencies(), { source: 'conversation', projectId: PROJECT.id, mediaId: 'msg_1/0' });

    assert.equal(media, SHOT);
  });

  it('opens nothing for a project that is gone, nor for one whose agent does not run', async () => {
    const dependencies = createDependencies({ isRunning: false });

    const media = await Promise.all([
      openMedia(dependencies, { source: 'project', projectId: 'gone', path: 'a.png' }),
      openMedia(dependencies, { source: 'conversation', projectId: PROJECT.id, mediaId: 'msg_1/0' }),
    ]);

    assert.deepEqual(media, [null, null]);
  });
});

function createDependencies({ isRunning = true } = {}): MediaDependencies {
  const agent = createIdleAgent({ readMedia: async (mediaId) => (mediaId === 'msg_1/0' ? SHOT : null) });
  return {
    projects: { has: (id) => id === PROJECT.id, fetch: () => PROJECT },
    openConversations: { find: () => (isRunning ? Promise.resolve(createIdleConversation(agent)) : undefined) },
    projectMediaFiles: {
      find: async (folderPath, name) => (folderPath === '/worktree' && name !== 'gone.png' ? describeFile(name.replace('./', '')) : null),
    },
  };
}

function describeFile(name: string): FoundProjectMedia {
  return { media: { kind: 'image', path: name, version: 1 }, mimeType: 'image/png', filePath: `/worktree/${name}`, size: 9 };
}
