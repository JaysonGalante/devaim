import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { createConfluenceMirror } from '#main/confluence/infrastructure/confluence-mirror.ts';
import { createConfluenceClient } from '#main/integrations/confluence-client.ts';
import { createDevaimFileStore } from '#main/projects/infrastructure/devaim-files.ts';
import type { ConfluenceTree, Project } from '#shared/contract';
import { findPageNode } from '#shared/page-tree.ts';
import { type FakeConfluencePage, type FakeServices, SAMPLE_PNG, VALID_TOKEN, startFakeServices } from './fake-services.ts';
import { createScriptedConfirmation, createTestCollection, createTestSettings } from './fakes.ts';
import { generateProject } from './generators/project.ts';
import { createTemporaryDirectory } from './temporary.ts';

// A DRI project linked to the pages of the fake Confluence. confirmationAnswers are those of the user, in turn.
export async function setUpConfluence(confirmationAnswers: boolean[] = []) {
  const root = createTemporaryDirectory();
  const services = await startFakeServices();
  after(() => services.close());
  const projects = createTestCollection<Project>(root, 'project');
  const project = generateProject({ type: 'dri', confluencePageId: '100', worktreePath: path.join(root, 'worktree') });
  projects.insert(project);
  const confluenceMirror = createConfluenceMirror(createDevaimFileStore());
  return {
    project,
    services,
    confluenceMirror,
    dependencies: {
      settings: createTestSettings(root, {
        confluenceSiteUrl: services.confluenceUrl,
        confluenceEmail: 'demo@example.com',
        secrets: { confluenceApiToken: VALID_TOKEN },
      }),
      projects,
      confluenceMirror,
      createConfluenceGateway: createConfluenceClient,
      confirmation: createScriptedConfirmation(confirmationAnswers),
    },
  };
}

export const DIAGRAM = { id: 'att-1', title: 'diagram.png', mediaType: 'image/png', content: SAMPLE_PNG };
export const DIAGRAM_STORAGE = '<p><ac:image ac:alt="Diagram"><ri:attachment ri:filename="diagram.png" /></ac:image></p>';

export function changeRemotePage(services: FakeServices, pageId: string, changes: Partial<FakeConfluencePage>): void {
  const page = services.confluencePages.get(pageId);
  assert.ok(page);
  services.confluencePages.set(pageId, { ...page, ...changes });
}

export function buildMirrorPath(project: Project, relativePath: string): string {
  return path.join(project.worktreePath, '.devaim', 'confluence', relativePath);
}

export function listMirrorFiles(project: Project): string[] {
  const folder = buildMirrorPath(project, '');
  return fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .sort();
}

export function findLocalState(tree: ConfluenceTree | null, pageId: string) {
  return tree ? findPageNode(tree.root, pageId)?.localState : undefined;
}
