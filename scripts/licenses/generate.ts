import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type PackageLock,
  collectInstalledPackageNotices,
  findDisallowedLicenses,
  formatThirdPartyLicenses,
  listRuntimePackages,
} from './licenses.ts';

const ROOT_DIRECTORY = path.join(import.meta.dirname, '..', '..');
const DEFAULT_OUTPUT_PATH = path.join(ROOT_DIRECTORY, 'out', 'THIRD-PARTY-LICENSES.txt');

export interface GeneratedLicenses {
  readonly outputPath: string;
  readonly packageCount: number;
}

// Audits every runtime dependency in package-lock.json and writes THIRD-PARTY-LICENSES.txt for installed packages.
export function generateThirdPartyLicenses(
  rootDirectory: string = ROOT_DIRECTORY,
  outputPath: string = path.join(rootDirectory, 'out', 'THIRD-PARTY-LICENSES.txt'),
): GeneratedLicenses {
  const lockfilePath = path.join(rootDirectory, 'package-lock.json');
  const lockfile = JSON.parse(fs.readFileSync(lockfilePath, 'utf8')) as PackageLock;
  const runtimePackages = listRuntimePackages(lockfile);
  const violations = findDisallowedLicenses(runtimePackages);
  if (violations.length > 0) {
    const details = violations.map((item) => `- ${item.name}@${item.version}: ${item.license}`).join('\n');
    throw new Error(`Disallowed runtime dependency license(s) found:\n${details}`);
  }

  const notices = collectInstalledPackageNotices(runtimePackages, rootDirectory);
  const content = formatThirdPartyLicenses(notices);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, content, 'utf8');
  return { outputPath, packageCount: notices.length };
}

function isDirectExecution(): boolean {
  const executed = process.argv[1];
  return executed !== undefined && path.resolve(executed) === path.resolve(fileURLToPath(import.meta.url));
}

if (isDirectExecution()) {
  const result = generateThirdPartyLicenses(ROOT_DIRECTORY, DEFAULT_OUTPUT_PATH);
  process.stdout.write(`Generated ${path.relative(ROOT_DIRECTORY, result.outputPath)} (${String(result.packageCount)} packages)\n`);
}
