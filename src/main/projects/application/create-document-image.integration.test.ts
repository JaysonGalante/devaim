import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { Project } from '#shared/contract';
import { createTestCollection } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createDevaimFileStore } from '../infrastructure/devaim-files.ts';
import { createInvestigationImage } from './create-document-image.ts';

const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);
const OTHER_PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x02]);

function setUpInvestigation() {
  const root = createTemporaryDirectory();
  const projects = createTestCollection<Project>(root, 'project');
  const project = generateProject({ worktreePath: path.join(root, 'worktree') });
  projects.insert(project);
  const devaimPath = path.join(project.worktreePath, '.devaim');
  return { project, devaimPath, dependencies: { projects, devaimFiles: createDevaimFileStore() } };
}

describe('createInvestigationImage', () => {
  it('stores the image in a folder next to the investigation, and returns the link to it', () => {
    const { dependencies, project, devaimPath } = setUpInvestigation();

    const link = createInvestigationImage(dependencies, project.id, { name: 'Row limit.png', bytes: PNG_BYTES });

    assert.equal(link, 'investigation/Row-limit.png');
    assert.deepEqual(fs.readFileSync(path.join(devaimPath, link)), Buffer.from(PNG_BYTES));
  });

  it('keeps an image already stored under the same name', () => {
    const { dependencies, project, devaimPath } = setUpInvestigation();
    const [first, second] = [PNG_BYTES, OTHER_PNG_BYTES].map((bytes) =>
      createInvestigationImage(dependencies, project.id, { name: 'image.png', bytes }),
    );

    const stored = [first, second].map((link) => fs.readFileSync(path.join(devaimPath, link ?? '')));

    assert.deepEqual(
      { first, second, stored },
      {
        first: 'investigation/image.png',
        second: 'investigation/image-2.png',
        stored: [Buffer.from(PNG_BYTES), Buffer.from(OTHER_PNG_BYTES)],
      },
    );
  });

  it('writes nothing through a link that leads out of the folder', () => {
    const { dependencies, project, devaimPath } = setUpInvestigation();
    const outside = path.join(createTemporaryDirectory(), 'outside.png');
    fs.mkdirSync(path.join(devaimPath, 'investigation'), { recursive: true });
    fs.symlinkSync(outside, path.join(devaimPath, 'investigation', 'image.png'));

    const act = () => createInvestigationImage(dependencies, project.id, { name: 'image.png', bytes: PNG_BYTES });

    assert.throws(act, { code: 'EEXIST' });
    assert.equal(fs.existsSync(outside), false);
  });

  it('refuses a file that is not an image, and stores nothing', () => {
    const { dependencies, project, devaimPath } = setUpInvestigation();

    const act = () =>
      createInvestigationImage(dependencies, project.id, { name: 'notes.png', bytes: Uint8Array.from(Buffer.from('# Notes')) });

    assert.throws(act, { text: { key: 'errors.review.unsupportedImage', params: {} } });
    assert.equal(fs.existsSync(devaimPath), false);
  });
});
