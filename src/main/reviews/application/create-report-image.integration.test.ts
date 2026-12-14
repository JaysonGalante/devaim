import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createDevaimFileStore } from '#main/projects/infrastructure/devaim-files.ts';
import type { Project } from '#shared/contract';
import { createTestCollection } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createReportImageFiles } from '../infrastructure/report-image-files.ts';
import { createReportImage } from './create-report-image.ts';

const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
const OTHER_PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x03, 0x04]);

function setUpReportImages() {
  const root = createTemporaryDirectory();
  const projects = createTestCollection<Project>(root, 'project');
  const project = generateProject({ worktreePath: path.join(root, 'worktree') });
  projects.insert(project);
  const reviewsPath = path.join(project.worktreePath, '.devaim', 'reviews');
  return { project, reviewsPath, dependencies: { projects, reportImages: createReportImageFiles(createDevaimFileStore()) } };
}

describe('createReportImage', () => {
  it('saves the image next to the report and returns its path relative to the report', () => {
    const { dependencies, project, reviewsPath } = setUpReportImages();

    const imagePath = createReportImage(dependencies, project.id, { name: 'New button.png', bytes: PNG_BYTES });

    assert.equal(imagePath, 'functional-review/New-button.png');
    assert.deepEqual(fs.readFileSync(path.join(reviewsPath, imagePath)), Buffer.from(PNG_BYTES));
  });

  it('keeps an image already saved under the same name', () => {
    const { dependencies, project, reviewsPath } = setUpReportImages();
    createReportImage(dependencies, project.id, { name: 'image.png', bytes: PNG_BYTES });

    const imagePath = createReportImage(dependencies, project.id, { name: 'image.png', bytes: OTHER_PNG_BYTES });

    assert.equal(imagePath, 'functional-review/image-2.png');
    assert.deepEqual(fs.readFileSync(path.join(reviewsPath, 'functional-review', 'image.png')), Buffer.from(PNG_BYTES));
  });

  it('refuses a file that is not an image, even with an image name', () => {
    const { dependencies, project, reviewsPath } = setUpReportImages();

    const act = () => createReportImage(dependencies, project.id, { name: 'notes.png', bytes: Uint8Array.from(Buffer.from('# Notes')) });

    assert.throws(act, { text: { key: 'Only PNG, JPEG, GIF and WebP images can go in the report.', params: {} } });
    assert.equal(fs.existsSync(path.join(reviewsPath, 'functional-review')), false);
  });

  it('refuses an image whose name is not an image name', () => {
    const { dependencies, project } = setUpReportImages();

    const act = () => createReportImage(dependencies, project.id, { name: 'diagram.svg', bytes: PNG_BYTES });

    assert.throws(act, { text: { key: 'Only PNG, JPEG, GIF and WebP images can go in the report.', params: {} } });
  });
});
