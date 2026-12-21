import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '../../test/support/it-param.ts';
import { findTechnicalGroup, listGuidePages, mapRepositoryFile, orderTechnicalDocs, readTitle } from './content-map.ts';

describe('mapRepositoryFile', () => {
  itParam(
    'shows ${value.repositoryPath} as ${value.expected}',
    [
      { repositoryPath: 'docs/help/en/getting-started.md', expected: 'guide/getting-started.md' },
      { repositoryPath: 'docs/help/fr/getting-started.md', expected: 'fr/guide/getting-started.md' },
      { repositoryPath: 'docs/help/README.md', expected: 'guide/index.md' },
      { repositoryPath: 'docs/index.md', expected: 'technical/index.md' },
      { repositoryPath: 'docs/window/islands.md', expected: 'technical/window/islands.md' },
      { repositoryPath: 'ROADMAP.md', expected: 'roadmap.md' },
    ],
    ({ repositoryPath, expected }) => {
      const contentPath = mapRepositoryFile(repositoryPath);

      assert.equal(contentPath, expected);
    },
  );

  itParam(
    'does not show ${value}',
    ['README.md', 'AGENTS.md', 'docs/help/images/en/welcome.png', 'docs/architecture/strangler-fig.svg', 'src/main/main.ts'],
    (repositoryPath) => {
      const contentPath = mapRepositoryFile(repositoryPath);

      assert.equal(contentPath, undefined);
    },
  );
});

describe('listGuidePages', () => {
  it('lists the pages of one language in the order of the help index', () => {
    const helpIndex = [
      '| English | Français |',
      '| --- | --- |',
      '| [Getting started](en/getting-started.md) | [Bien démarrer](fr/getting-started.md) |',
      '| [Settings](en/settings.md) | [Paramètres](fr/settings.md) |',
    ].join('\n');

    const pages = listGuidePages(helpIndex, 'fr');

    assert.deepEqual(pages, ['getting-started', 'settings']);
  });
});

describe('orderTechnicalDocs', () => {
  it('puts the map first, then the docs in the order the map links them, then the others by name', () => {
    const docsIndex = 'Read [Testing](testing.md), then [Islands](window/islands.md#rules) and [Architecture](architecture.md).';

    const order = orderTechnicalDocs(docsIndex, [
      'docs/zeta.md',
      'docs/architecture.md',
      'docs/alpha.md',
      'docs/index.md',
      'docs/window/islands.md',
      'docs/testing.md',
    ]);

    assert.deepEqual(order, [
      'docs/index.md',
      'docs/testing.md',
      'docs/window/islands.md',
      'docs/architecture.md',
      'docs/alpha.md',
      'docs/zeta.md',
    ]);
  });
});

describe('findTechnicalGroup', () => {
  itParam(
    'puts ${value.repositoryPath} in ${value.expected}',
    [
      { repositoryPath: 'docs/architecture.md', expected: 'Overview' },
      { repositoryPath: 'docs/window/islands.md', expected: 'The window' },
      { repositoryPath: 'docs/workflows/add-a-screen.md', expected: 'Workflows' },
      { repositoryPath: 'docs/reference/api.md', expected: 'Reference' },
    ],
    ({ repositoryPath, expected }) => {
      const group = findTechnicalGroup(repositoryPath);

      assert.equal(group, expected);
    },
  );
});

describe('readTitle', () => {
  it('reads the first heading as text, or the fallback', () => {
    const titles = [readTitle('# The `Base*` components\n\nText', 'x'), readTitle('No heading', 'fallback')];

    assert.deepEqual(titles, ['The Base* components', 'fallback']);
  });
});
