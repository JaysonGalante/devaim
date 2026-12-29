import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { generateThirdPartyLicenses } from './generate.ts';

describe('generateThirdPartyLicenses', () => {
  it('writes out/THIRD-PARTY-LICENSES.txt for all installed allowed runtime packages', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devaim-generate-licenses-'));
    try {
      const pkgDir = path.join(tempRoot, 'node_modules', 'demo-pkg');
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(
        path.join(tempRoot, 'package-lock.json'),
        JSON.stringify({
          packages: {
            '': { dependencies: { 'demo-pkg': '^1.0.0' } },
            'node_modules/demo-pkg': { version: '1.2.3', license: 'MIT' },
          },
        }),
      );
      fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'demo-pkg', version: '1.2.3', license: 'MIT' }));
      fs.writeFileSync(path.join(pkgDir, 'LICENSE'), 'MIT License Copyright Demo');

      const result = generateThirdPartyLicenses(tempRoot);
      const written = fs.readFileSync(result.outputPath, 'utf8');

      assert.equal(result.packageCount, 1);
      assert.equal(result.outputPath, path.join(tempRoot, 'out', 'THIRD-PARTY-LICENSES.txt'));
      assert.match(written, /demo-pkg@1\.2\.3/);
      assert.match(written, /MIT License Copyright Demo/);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('throws and writes no file when a runtime dependency has a disallowed license', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devaim-generate-licenses-fail-'));
    try {
      fs.writeFileSync(
        path.join(tempRoot, 'package-lock.json'),
        JSON.stringify({
          packages: {
            '': { dependencies: { 'copyleft-pkg': '^1.0.0' } },
            'node_modules/copyleft-pkg': { version: '2.0.0', license: 'GPL-3.0-only' },
          },
        }),
      );

      assert.throws(
        () => generateThirdPartyLicenses(tempRoot),
        /Disallowed runtime dependency license\(s\) found:\n- copyleft-pkg@2\.0\.0: GPL-3\.0-only/,
      );
      assert.equal(fs.existsSync(path.join(tempRoot, 'out', 'THIRD-PARTY-LICENSES.txt')), false);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
