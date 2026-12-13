import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_FOLDERS = ['src', 'test', 'scripts'];
const IMPORT_SPECIFIER = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;

describe('imports', () => {
  it('keep relative paths inside their context', () => {
    const imports = listImports();

    const climbingImports = imports.filter(
      ({ file, specifier }) => specifier.startsWith('.') && !isInside(resolveRelative(file, specifier), findContext(file)),
    );

    assert.deepEqual(climbingImports, []);
  });

  it('never reach the main process from the window, the preload or the shared code', () => {
    const imports = listImports();

    const mainImports = imports.filter(
      ({ file, specifier }) =>
        specifier.startsWith('#main/') &&
        ['src/renderer/', 'src/preload/', 'src/shared/'].some((folder) => file.startsWith(folder)) &&
        !isTest(file),
    );

    assert.deepEqual(mainImports, []);
  });

  it('never reach the infrastructure of another context, except from the composition root', () => {
    const imports = listImports();

    const infrastructureImports = imports.filter(
      ({ file, specifier }) =>
        file.startsWith('src/') &&
        file !== 'src/main/composition-root.ts' &&
        !isTest(file) &&
        (/^#main\/(?!shared\/)[a-z-]+\/infrastructure\//.test(specifier) || specifier.startsWith('#main/integrations/')),
    );

    assert.deepEqual(infrastructureImports, []);
  });

  it('never load the test helpers in the app', () => {
    const imports = listImports();

    const testHelperImports = imports.filter(
      ({ file, specifier }) => file.startsWith('src/') && !isTest(file) && /^#(test|e2e)-support\//.test(specifier),
    );

    assert.deepEqual(testHelperImports, []);
  });

  it('export every contract file from the contract entry point', () => {
    const contractFiles = fs.readdirSync(path.join(REPO_DIRECTORY, 'src/shared/contract')).filter((name) => name !== 'index.ts');

    const exportedFiles = [
      ...fs.readFileSync(path.join(REPO_DIRECTORY, 'src/shared/contract/index.ts'), 'utf8').matchAll(/from '\.\/([^']+)'/g),
    ].map(([, name]) => name);

    assert.deepEqual(exportedFiles.sort(), contractFiles.sort());
  });
});

function listImports(): Array<{ file: string; specifier: string }> {
  return SOURCE_FOLDERS.flatMap((folder) => listTypeScriptFiles(folder)).flatMap((file) =>
    [...fs.readFileSync(path.join(REPO_DIRECTORY, file), 'utf8').matchAll(IMPORT_SPECIFIER)].map(([, specifier = '']) => ({
      file,
      specifier,
    })),
  );
}

function listTypeScriptFiles(folder: string): string[] {
  return fs
    .readdirSync(path.join(REPO_DIRECTORY, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts') && !name.includes('node_modules'))
    .map((name) => path.posix.join(folder, name.split(path.sep).join('/')));
}

function findContext(file: string): string {
  const parts = file.split('/');
  if (parts[0] === 'src' && (parts[1] === 'main' || parts[1] === 'renderer') && parts.length > 3) return parts.slice(0, 3).join('/');
  if (parts[0] === 'src' && parts.length > 2) return parts.slice(0, 2).join('/');
  if (file.startsWith('test/e2e/support/')) return 'test/e2e/support';
  if (file.startsWith('test/support/')) return 'test/support';
  if (parts[0] === 'scripts' && parts.length > 2) return parts.slice(0, 2).join('/');
  return parts.slice(0, -1).join('/');
}

function resolveRelative(file: string, specifier: string): string {
  return path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
}

function isInside(target: string, context: string): boolean {
  return target.startsWith(`${context}/`);
}

function isTest(file: string): boolean {
  return file.endsWith('.test.ts');
}
