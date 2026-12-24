import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import type { InvokeApi } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { projectsQuery } from './queries.ts';
import { useDocument, useDocumentImages } from './use-document.ts';

const PROJECT = generateProject({ worktreePath: '/worktrees/one' });

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

async function setUpDocument({ read, isShownFirst = true }: { read: InvokeApi['readDevaimFile']; isShownFirst?: boolean }) {
  const devaim = createFakeDevaim({ readDevaimFile: read, openExternal: () => Promise.resolve() });
  const app = createScreenApp({ devaim });
  const isShown = shallowRef(isShownFirst);
  const document = await app.mountComposable(() => useDocument(PROJECT.id, 'decisions.md', () => isShown.value));
  await settle();
  return { devaim, document, isShown };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useDocument', () => {
  it('reads the file each time the tab shows, and not while it is hidden', async () => {
    const read = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce('# One').mockResolvedValue('# Two');
    const { document, isShown } = await setUpDocument({ read, isShownFirst: false });
    const onceHidden = { markdown: document.markdown.value, reads: read.mock.calls.length };

    const shown: unknown[] = [];
    for (const isShownNext of [true, false, true]) {
      isShown.value = isShownNext;
      await settle();
      shown.push([document.markdown.value, read.mock.calls.length]);
    }

    expect({ onceHidden, shown }).toEqual({
      onceHidden: { markdown: undefined, reads: 0 },
      shown: [
        ['# One', 1],
        ['# One', 1],
        ['# Two', 2],
      ],
    });
  });

  it('follows what the agent writes, and tells when, so that the images are loaded again', async () => {
    const { devaim, document } = await setUpDocument({ read: () => Promise.resolve(null) });
    const [before, readAt] = [document.markdown.value, document.readAt.value];
    vi.useFakeTimers({ toFake: ['Date'], now: readAt + 1000 });

    devaim.emit('devaimFileChanged', { projectId: PROJECT.id, fileName: 'decisions.md', content: '# Decisions' });
    await settle();

    expect({ before, markdown: document.markdown.value, isLater: document.readAt.value > readAt }).toEqual({
      before: null,
      markdown: '# Decisions',
      isLater: true,
    });
  });

  it('tells why each read fails, and keeps what was read, until a read works', async () => {
    const read = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockResolvedValueOnce('# One')
      .mockRejectedValueOnce(new Error('EACCES'))
      .mockResolvedValue('# Two');
    const { document } = await setUpDocument({ read });

    await document.readAgain();
    await settle();
    const onceFailed = { markdown: document.markdown.value, error: String(document.error.value), failures: document.failures.value };
    await document.readAgain();
    await settle();

    expect({ onceFailed, markdown: document.markdown.value, error: document.error.value }).toEqual({
      onceFailed: { markdown: '# One', error: 'Error: EACCES', failures: 1 },
      markdown: '# Two',
      error: null,
    });
  });

  it('opens its links in the browser', async () => {
    const { devaim, document } = await setUpDocument({ read: () => Promise.resolve('# One') });

    document.openLink('https://example.com');

    expect(devaim.openExternal.mock.calls).toEqual([['https://example.com']]);
  });
});

describe('useDocumentImages', () => {
  it('finds the images in the .devaim folder of the project, where the project is now', async () => {
    const devaim = createFakeDevaim();
    const app = createScreenApp({ devaim });
    const writeProjects = (worktreePath: string) => {
      app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [generateProject(), { ...PROJECT, worktreePath }]);
      return settle();
    };
    await writeProjects('/worktrees/one');
    const resolveImage = await app.mountComposable(() => useDocumentImages(PROJECT.id));
    const before = resolveImage('shots/a.png');

    await writeProjects('/worktrees/two');

    expect({ before, after: resolveImage('shots/a.png'), refused: resolveImage('../a.png') }).toEqual({
      before: 'file:///worktrees/one/.devaim/shots/a.png',
      after: 'file:///worktrees/two/.devaim/shots/a.png',
      refused: null,
    });
  });
});
