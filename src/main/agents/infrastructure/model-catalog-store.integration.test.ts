import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, describe, it } from 'node:test';
import { generateModelInfo } from '#test-support/generators/model-list.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createModelCatalogStore } from './model-catalog-store.ts';

function setUpStore(appVersion = '1.0.0') {
  const filePath = path.join(createTemporaryDirectory(), 'user-data', 'model-catalog.json');
  return { filePath, store: createModelCatalogStore({ filePath: () => filePath, appVersion }) };
}

const generateCatalog = () => ({ key: 'a-hash', models: [generateModelInfo()] });

describe('createModelCatalogStore', () => {
  it('gives the last list saved to the next run of the same version of devaim, until it is cleared', () => {
    const { filePath, store } = setUpStore('1.0.0');
    const nextRun = createModelCatalogStore({ filePath: () => filePath, appVersion: '1.0.0' });
    const lastCatalog = generateCatalog();
    const beforeTheFirst = nextRun.fetch();
    store.save(generateCatalog());
    store.save(lastCatalog);
    const saved = nextRun.fetch();

    store.clear();

    assert.deepEqual({ beforeTheFirst, saved, cleared: nextRun.fetch() }, { beforeTheFirst: null, saved: lastCatalog, cleared: null });
  });

  it('never gives the list of another version, which has another OpenCode', () => {
    const { filePath, store } = setUpStore('1.0.0');
    store.save(generateCatalog());

    const saved = createModelCatalogStore({ filePath: () => filePath, appVersion: '1.1.0' }).fetch();

    assert.equal(saved, null);
  });

  it('works without a file that it cannot read, write or delete, and says why', (context: TestContext) => {
    const warn = context.mock.method(console, 'warn', () => {});
    const { filePath, store } = setUpStore();
    fs.mkdirSync(path.join(filePath, 'folder'), { recursive: true });

    const saved = store.fetch();
    store.save(generateCatalog());
    store.clear();

    const actions = warn.mock.calls.map(({ arguments: [line] }) => String(line).split(':')[0]);
    assert.deepEqual(
      { saved, actions },
      {
        saved: null,
        actions: [
          'Could not read the saved list of models',
          'Could not save the saved list of models',
          'Could not delete the saved list of models',
        ],
      },
    );
  });

  it('gives nothing from a file that is cut short', (context: TestContext) => {
    context.mock.method(console, 'warn', () => {});
    const { filePath, store } = setUpStore();
    store.save(generateCatalog());
    fs.writeFileSync(filePath, fs.readFileSync(filePath, 'utf8').slice(0, 40));

    const saved = store.fetch();

    assert.equal(saved, null);
  });
});
