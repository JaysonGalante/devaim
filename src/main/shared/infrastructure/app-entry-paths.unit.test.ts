import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildPreloadPath, buildRendererEntry } from './app-entry-paths.ts';

describe('buildPreloadPath', () => {
  it('points to the built CommonJS preload bundle inside out/preload', () => {
    const preloadPath = buildPreloadPath('/app');

    assert.equal(preloadPath, path.join('/app', 'out', 'preload', 'preload.cjs'));
  });
});

describe('buildRendererEntry', () => {
  itParam(
    'resolves ${value.caseName}',
    [
      {
        caseName: 'the dev server URL during unpackaged development',
        isPackaged: false,
        rendererUrl: 'http://localhost:5173',
        expected: { kind: 'url', url: 'http://localhost:5173' },
      },
      {
        caseName: 'the built HTML file when no dev server URL is set',
        isPackaged: false,
        rendererUrl: undefined,
        expected: { kind: 'file', filePath: path.join('/app', 'out', 'renderer', 'index.html') },
      },
      {
        caseName: 'the built HTML file in a packaged app even if ELECTRON_RENDERER_URL is set',
        isPackaged: true,
        rendererUrl: 'http://localhost:5173',
        expected: { kind: 'file', filePath: path.join('/app', 'out', 'renderer', 'index.html') },
      },
    ],
    ({ isPackaged, rendererUrl, expected }) => {
      const entry = buildRendererEntry({ appPath: '/app', isPackaged, rendererUrl });

      assert.deepEqual(entry, expected);
    },
  );
});
