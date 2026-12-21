import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '../../test/support/it-param.ts';
import { findFrenchFallback } from './locale-paths.ts';

describe('findFrenchFallback', () => {
  itParam(
    'sends ${value.path} to the French home',
    [{ path: '/devaim/fr/technical/architecture' }, { path: '/devaim/fr/coming-soon' }, { path: '/devaim/fr/roadmap#next-smarter-loop' }],
    ({ path }) => {
      const fallback = findFrenchFallback(path, '/devaim/');

      assert.equal(fallback, '/devaim/fr/');
    },
  );

  itParam(
    'keeps ${value.path}, which has a page',
    [
      { path: '/devaim/fr/' },
      { path: '/devaim/fr/guide/' },
      { path: '/devaim/fr/guide' },
      { path: '/devaim/fr/guide/projects#dossiers' },
      { path: '/devaim/technical/architecture' },
      { path: '/devaim/guide/projects' },
    ],
    ({ path }) => {
      const fallback = findFrenchFallback(path, '/devaim/');

      assert.equal(fallback, undefined);
    },
  );
});
