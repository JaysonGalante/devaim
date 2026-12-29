import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import {
  type PackageLock,
  collectInstalledPackageNotices,
  findDisallowedLicenses,
  formatThirdPartyLicenses,
  isAllowedLicenseExpression,
  listRuntimePackages,
} from './licenses.ts';

const ROOT_DIRECTORY = path.join(import.meta.dirname, '..', '..');

describe('isAllowedLicenseExpression', () => {
  itParam(
    'allows permissive SPDX expression ${value}',
    [
      'MIT',
      'Apache-2.0',
      'ISC',
      'BSD-2-Clause',
      'BSD-3-Clause',
      '0BSD',
      'CC0-1.0',
      'Unlicense',
      '(MPL-2.0 OR Apache-2.0)',
      '(BSD-2-Clause AND MIT)',
      'MIT OR GPL-3.0-only',
      '(GPL-3.0-only OR (BSD-3-Clause AND MIT))',
    ],
    (expression) => {
      const allowed = isAllowedLicenseExpression(expression);

      assert.equal(allowed, true);
    },
  );

  itParam(
    'rejects disallowed, copyleft, or malformed license expression ${value}',
    [
      undefined,
      '',
      '   ',
      'GPL-3.0-only',
      'AGPL-3.0-or-later',
      'LGPL-2.1-only',
      'MPL-2.0',
      'UNLICENSED',
      'SEE LICENSE IN LICENSE.md',
      '(MIT AND GPL-3.0-only)',
      '(GPL-3.0-only OR MPL-2.0)',
      '(MIT',
      'MIT)',
      'MIT OR',
      'AND MIT',
      'MIT Apache-2.0',
    ],
    (expression) => {
      const allowed = isAllowedLicenseExpression(expression);

      assert.equal(allowed, false);
    },
  );
});

describe('listRuntimePackages', () => {
  it('walks transitive runtime and optional dependencies while excluding dev-only packages', () => {
    const lockfile: PackageLock = {
      packages: {
        '': {
          dependencies: { app: '^1.0.0' },
        },
        'node_modules/app': {
          version: '1.0.0',
          license: 'MIT',
          dependencies: { leaf: '^2.0.0' },
          optionalDependencies: { 'app-linux': '1.0.0' },
        },
        'node_modules/leaf': {
          version: '2.0.0',
          license: 'ISC',
        },
        'node_modules/app-linux': {
          version: '1.0.0',
          license: 'MIT',
          optional: true,
        },
        'node_modules/dev-tool': {
          version: '3.0.0',
          license: 'GPL-3.0-only',
          dev: true,
        },
      },
    };

    const runtimePackages = listRuntimePackages(lockfile);

    assert.deepEqual(runtimePackages, [
      { name: 'app', version: '1.0.0', license: 'MIT', isOptional: false, paths: ['node_modules/app'] },
      { name: 'app-linux', version: '1.0.0', license: 'MIT', isOptional: true, paths: ['node_modules/app-linux'] },
      { name: 'leaf', version: '2.0.0', license: 'ISC', isOptional: false, paths: ['node_modules/leaf'] },
    ]);
  });

  it('deduplicates nested copies of the same name@version and keeps required over optional', () => {
    const lockfile: PackageLock = {
      packages: {
        '': {
          dependencies: { first: '1.0.0', second: '1.0.0' },
        },
        'node_modules/first': {
          version: '1.0.0',
          license: 'MIT',
          optionalDependencies: { shared: '1.0.0' },
        },
        'node_modules/second': {
          version: '1.0.0',
          license: 'MIT',
          dependencies: { shared: '1.0.0' },
        },
        'node_modules/first/node_modules/shared': {
          version: '1.0.0',
          license: 'MIT',
          optional: true,
        },
        'node_modules/shared': {
          version: '1.0.0',
          license: 'MIT',
        },
      },
    };

    const runtimePackages = listRuntimePackages(lockfile);
    const shared = runtimePackages.find((pkg) => pkg.name === 'shared');

    assert.deepEqual(shared, {
      name: 'shared',
      version: '1.0.0',
      license: 'MIT',
      isOptional: false,
      paths: ['node_modules/first/node_modules/shared', 'node_modules/shared'],
    });
  });

  it('ignores optional peer dependencies and dev-only peer dependencies', () => {
    const lockfile: PackageLock = {
      packages: {
        '': {
          dependencies: { router: '1.0.0' },
          devDependencies: { bundler: '1.0.0' },
        },
        'node_modules/router': {
          version: '1.0.0',
          license: 'MIT',
          peerDependencies: { linter: '1.0.0', bundler: '1.0.0', optionalPlugin: '1.0.0' },
          peerDependenciesMeta: { optionalPlugin: { optional: true } },
        },
        'node_modules/linter': {
          version: '1.0.0',
          license: 'MPL-2.0',
          dev: true,
        },
        'node_modules/bundler': {
          version: '1.0.0',
          license: 'MPL-2.0',
        },
        'node_modules/optionalPlugin': {
          version: '1.0.0',
          license: 'GPL-3.0-only',
        },
      },
    };

    const runtimePackages = listRuntimePackages(lockfile);

    assert.deepEqual(
      runtimePackages.map((pkg) => pkg.name),
      ['router'],
    );
  });
});

describe('findDisallowedLicenses', () => {
  it('reports every runtime package whose license violates the allowlist', () => {
    const violations = findDisallowedLicenses([
      { name: 'ok-pkg', version: '1.0.0', license: 'MIT', isOptional: false, paths: ['node_modules/ok-pkg'] },
      { name: 'dual-ok', version: '2.0.0', license: '(MPL-2.0 OR Apache-2.0)', isOptional: false, paths: ['node_modules/dual-ok'] },
      { name: 'copyleft', version: '3.0.0', license: 'GPL-3.0-only', isOptional: false, paths: ['node_modules/copyleft'] },
      { name: 'missing', version: '4.0.0', license: undefined, isOptional: true, paths: ['node_modules/missing'] },
    ]);

    assert.deepEqual(violations, [
      { name: 'copyleft', version: '3.0.0', license: 'GPL-3.0-only', paths: ['node_modules/copyleft'] },
      { name: 'missing', version: '4.0.0', license: 'UNKNOWN', paths: ['node_modules/missing'] },
    ]);
  });
});

describe('collectInstalledPackageNotices and formatThirdPartyLicenses', () => {
  it('reads LICENSE and NOTICE files, skips missing optional binaries, and formats fallback notices', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devaim-licenses-'));
    try {
      const alphaDir = path.join(tempRoot, 'node_modules', 'alpha');
      const betaDir = path.join(tempRoot, 'node_modules', '@scope', 'beta');
      fs.mkdirSync(alphaDir, { recursive: true });
      fs.mkdirSync(betaDir, { recursive: true });
      fs.writeFileSync(
        path.join(alphaDir, 'package.json'),
        JSON.stringify({
          name: 'alpha',
          version: '1.0.0',
          license: 'Apache-2.0',
          author: { name: 'Ada', email: 'ada@example.com' },
          repository: { url: 'git+https://github.com/example/alpha.git' },
        }),
      );
      fs.writeFileSync(path.join(alphaDir, 'LICENSE.txt'), 'Apache License 2.0 text\r\n');
      fs.writeFileSync(path.join(alphaDir, 'NOTICE'), 'Copyright Ada\n');
      fs.writeFileSync(
        path.join(betaDir, 'package.json'),
        JSON.stringify({
          name: '@scope/beta',
          version: '2.0.0',
          license: 'MIT',
          homepage: 'https://example.com/beta',
        }),
      );

      const notices = collectInstalledPackageNotices(
        [
          { name: '@scope/beta', version: '2.0.0', license: 'MIT', isOptional: false, paths: ['node_modules/@scope/beta'] },
          { name: 'alpha', version: '1.0.0', license: 'Apache-2.0', isOptional: false, paths: ['node_modules/alpha'] },
          { name: 'darwin-only', version: '1.0.0', license: 'MIT', isOptional: true, paths: ['node_modules/darwin-only'] },
        ],
        tempRoot,
      );
      const output = formatThirdPartyLicenses(notices);

      assert.equal(notices.length, 2);
      assert.match(output, /Packages included: 2/);
      assert.match(output, /@scope\/beta@2\.0\.0[\s\S]*Source: https:\/\/example\.com\/beta[\s\S]*declared SPDX license: MIT\./);
      assert.match(
        output,
        /alpha@1\.0\.0[\s\S]*Author: Ada <ada@example\.com>[\s\S]*Source: https:\/\/github\.com\/example\/alpha[\s\S]*Apache License 2\.0 text[\s\S]*--- NOTICE ---\n\nCopyright Ada/,
      );
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('throws when a required runtime package is missing from disk', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devaim-licenses-missing-'));
    try {
      assert.throws(
        () =>
          collectInstalledPackageNotices(
            [{ name: 'required-pkg', version: '1.0.0', license: 'MIT', isOptional: false, paths: ['node_modules/required-pkg'] }],
            tempRoot,
          ),
        /Required runtime package is not installed on disk: required-pkg@1\.0\.0/,
      );
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});

describe('repository runtime dependencies', () => {
  it('uses only allowed permissive licenses across all runtime packages in package-lock.json', () => {
    const lockfile = JSON.parse(fs.readFileSync(path.join(ROOT_DIRECTORY, 'package-lock.json'), 'utf8')) as PackageLock;

    const runtimePackages = listRuntimePackages(lockfile);
    const violations = findDisallowedLicenses(runtimePackages);

    assert.ok(runtimePackages.length > 0);
    assert.deepEqual(violations, []);
  });
});
