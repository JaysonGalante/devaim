import fs from 'node:fs';
import path from 'node:path';

// Permissive SPDX license identifiers allowed in devaim's runtime dependency tree.
export const ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  '0BSD',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'Python-2.0',
  'Unlicense',
  'Zlib',
]);

export interface LockfilePackageEntry {
  readonly version?: string;
  readonly license?: string;
  readonly dev?: boolean;
  readonly optional?: boolean;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly peerDependenciesMeta?: Readonly<Record<string, { readonly optional?: boolean }>>;
}

export interface PackageLock {
  readonly packages?: Readonly<Record<string, LockfilePackageEntry>>;
}

export interface RuntimePackage {
  readonly name: string;
  readonly version: string;
  readonly license: string | undefined;
  readonly isOptional: boolean;
  readonly paths: readonly string[];
}

export interface LicenseViolation {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly paths: readonly string[];
}

export interface PackageNotice {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly author: string | null;
  readonly sourceUrl: string | null;
  readonly licenseText: string | null;
  readonly noticeText: string | null;
}

const LICENSE_FILE_PATTERN = /^licen[cs]e(?:\.(?:md|txt|markdown))?$/i;
const NOTICE_FILE_PATTERN = /^notice(?:\.(?:md|txt|markdown))?$/i;
const SPDX_TOKEN_PATTERN = /\(|\)|\bAND\b|\bOR\b|[^\s()]+/g;
const SPDX_IDENTIFIER_PATTERN = /^[A-Za-z0-9.-]+$/;

// Evaluates an SPDX license expression (identifiers, AND, OR, parentheses) against ALLOWED_LICENSES.
// An OR expression passes when at least one side is allowed; an AND expression requires both sides.
export function isAllowedLicenseExpression(
  expression: string | undefined,
  allowedLicenses: ReadonlySet<string> = ALLOWED_LICENSES,
): boolean {
  if (!expression) return false;
  const trimmed = expression.trim();
  if (trimmed === '') return false;
  const tokens = trimmed.match(SPDX_TOKEN_PATTERN);
  if (!tokens || tokens.length === 0) return false;

  let index = 0;

  function parseOr(): boolean | null {
    let left = parseAnd();
    if (left === null) return null;
    while (tokens?.[index] === 'OR') {
      index += 1;
      const right = parseAnd();
      if (right === null) return null;
      left = left || right;
    }
    return left;
  }

  function parseAnd(): boolean | null {
    let left = parsePrimary();
    if (left === null) return null;
    while (tokens?.[index] === 'AND') {
      index += 1;
      const right = parsePrimary();
      if (right === null) return null;
      left = left && right;
    }
    return left;
  }

  function parsePrimary(): boolean | null {
    const token = tokens?.[index];
    if (token === undefined) return null;
    if (token === '(') {
      index += 1;
      const inner = parseOr();
      if (inner === null || tokens?.[index] !== ')') return null;
      index += 1;
      return inner;
    }
    if (token === ')' || token === 'AND' || token === 'OR') return null;
    if (!SPDX_IDENTIFIER_PATTERN.test(token)) return null;
    index += 1;
    return allowedLicenses.has(token);
  }

  const result = parseOr();
  return result === true && index === tokens.length;
}

// Walks the production runtime dependency graph from root package.json dependencies in package-lock.json.
// Includes transitive dependencies and optionalDependencies across all platforms, deduplicated by name@version.
export function listRuntimePackages(lockfile: PackageLock): RuntimePackage[] {
  const packages = lockfile.packages;
  if (!packages) return [];
  const root = packages[''];
  if (!root) return [];

  const rootDevDependencies = new Set(Object.keys(root.devDependencies ?? {}));
  const rootRuntimeDependencies = new Set([...Object.keys(root.dependencies ?? {}), ...Object.keys(root.optionalDependencies ?? {})]);

  const visited = new Map<string, { isOptional: boolean }>();
  const queue: Array<{ packagePath: string; isOptional: boolean }> = [];

  for (const dependencyName of Object.keys(root.dependencies ?? {})) {
    const resolved = resolveLockfileDependency(packages, '', dependencyName);
    if (resolved) queue.push({ packagePath: resolved, isOptional: false });
  }
  for (const dependencyName of Object.keys(root.optionalDependencies ?? {})) {
    const resolved = resolveLockfileDependency(packages, '', dependencyName);
    if (resolved) queue.push({ packagePath: resolved, isOptional: true });
  }

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    const existing = visited.get(current.packagePath);
    if (existing) {
      // A package reachable through a non-optional edge is required even if also reachable optionally.
      if (existing.isOptional && !current.isOptional) existing.isOptional = false;
      else continue;
    } else {
      visited.set(current.packagePath, { isOptional: current.isOptional });
    }

    const entry = packages[current.packagePath];
    if (!entry) continue;

    for (const dependencyName of Object.keys(entry.dependencies ?? {})) {
      const resolved = resolveLockfileDependency(packages, current.packagePath, dependencyName);
      if (resolved) queue.push({ packagePath: resolved, isOptional: current.isOptional });
    }
    for (const dependencyName of Object.keys(entry.optionalDependencies ?? {})) {
      const resolved = resolveLockfileDependency(packages, current.packagePath, dependencyName);
      if (resolved) queue.push({ packagePath: resolved, isOptional: true });
    }
    for (const dependencyName of Object.keys(entry.peerDependencies ?? {})) {
      if (entry.peerDependenciesMeta?.[dependencyName]?.optional === true) continue;
      if (rootDevDependencies.has(dependencyName) && !rootRuntimeDependencies.has(dependencyName)) continue;
      const resolved = resolveLockfileDependency(packages, current.packagePath, dependencyName);
      if (!resolved) continue;
      if (packages[resolved]?.dev === true) continue;
      queue.push({ packagePath: resolved, isOptional: current.isOptional });
    }
  }

  const byKey = new Map<string, { name: string; version: string; license: string | undefined; isOptional: boolean; paths: string[] }>();

  for (const [packagePath, { isOptional }] of visited) {
    const entry = packages[packagePath];
    if (!entry) continue;
    const name = extractPackageName(packagePath);
    const version = entry.version ?? '0.0.0';
    const key = `${name}@${version}`;
    const found = byKey.get(key);
    if (found) {
      found.isOptional = found.isOptional && isOptional;
      found.paths.push(packagePath);
      if (!found.license && entry.license) found.license = entry.license;
    } else {
      byKey.set(key, {
        name,
        version,
        license: entry.license,
        isOptional: isOptional || entry.optional === true,
        paths: [packagePath],
      });
    }
  }

  return [...byKey.values()]
    .map((item) => ({ ...item, paths: [...item.paths].sort(compareAscii) }))
    .sort((first, second) => compareAscii(first.name, second.name) || compareAscii(first.version, second.version));
}

// Returns every runtime package whose license does not satisfy the permissive allowlist.
export function findDisallowedLicenses(
  packages: readonly RuntimePackage[],
  allowedLicenses: ReadonlySet<string> = ALLOWED_LICENSES,
): LicenseViolation[] {
  return packages
    .filter((pkg) => !isAllowedLicenseExpression(pkg.license, allowedLicenses))
    .map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license?.trim() || 'UNKNOWN',
      paths: pkg.paths,
    }));
}

// Collects license and notice texts for all installed runtime packages under rootDirectory.
// Non-installed optional packages (such as binaries for another operating system) are skipped.
export function collectInstalledPackageNotices(packages: readonly RuntimePackage[], rootDirectory: string): PackageNotice[] {
  const notices: PackageNotice[] = [];

  for (const pkg of packages) {
    const installedPath = pkg.paths.find((candidate) => fs.existsSync(path.join(rootDirectory, candidate, 'package.json')));
    if (!installedPath) {
      if (pkg.isOptional) continue;
      throw new Error(`Required runtime package is not installed on disk: ${pkg.name}@${pkg.version} (${pkg.paths.join(', ')})`);
    }
    const packageDir = path.join(rootDirectory, installedPath);
    const manifest = readManifest(path.join(packageDir, 'package.json'));
    const license = manifest.license ?? pkg.license ?? 'UNKNOWN';
    const entries = fs.readdirSync(packageDir).sort(compareAscii);
    const licenseFile = entries.find((entry) => LICENSE_FILE_PATTERN.test(entry));
    const noticeFile = entries.find((entry) => NOTICE_FILE_PATTERN.test(entry));

    notices.push({
      name: pkg.name,
      version: pkg.version,
      license,
      author: manifest.author,
      sourceUrl: manifest.sourceUrl,
      licenseText: licenseFile ? readTrimmedFile(path.join(packageDir, licenseFile)) : null,
      noticeText: noticeFile ? readTrimmedFile(path.join(packageDir, noticeFile)) : null,
    });
  }

  return notices;
}

// Formats all installed runtime package notices into a deterministic plain-text notice file.
export function formatThirdPartyLicenses(notices: readonly PackageNotice[]): string {
  const sorted = [...notices].sort((first, second) => compareAscii(first.name, second.name) || compareAscii(first.version, second.version));
  const lines: string[] = [
    'devaim — Third-Party Software Licenses',
    '',
    'This file lists the third-party npm packages included in this distribution of devaim.',
    'Theme and language-color attributions are in NOTICE.md.',
    'Electron and Chromium notices are in LICENSE and LICENSES.chromium.html.',
    '',
    `Packages included: ${String(sorted.length)}`,
    '',
  ];

  for (const notice of sorted) {
    lines.push('================================================================================');
    lines.push(`${notice.name}@${notice.version}`);
    lines.push(`License: ${notice.license}`);
    if (notice.author) lines.push(`Author: ${notice.author}`);
    if (notice.sourceUrl) lines.push(`Source: ${notice.sourceUrl}`);
    lines.push('');
    if (notice.licenseText) {
      lines.push(notice.licenseText);
    } else {
      lines.push(`No LICENSE file was shipped in the upstream npm package; declared SPDX license: ${notice.license}.`);
    }
    if (notice.noticeText) {
      lines.push('');
      lines.push('--- NOTICE ---');
      lines.push('');
      lines.push(notice.noticeText);
    }
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

function resolveLockfileDependency(
  packages: Readonly<Record<string, LockfilePackageEntry>>,
  parentPath: string,
  dependencyName: string,
): string | null {
  const segments = parentPath ? parentPath.split('/') : [];
  for (let index = segments.length; index >= 0; index -= 1) {
    const prefix = segments.slice(0, index).join('/');
    const candidate = prefix ? `${prefix}/node_modules/${dependencyName}` : `node_modules/${dependencyName}`;
    if (packages[candidate]) return candidate;
  }
  return null;
}

function extractPackageName(lockfilePath: string): string {
  const marker = 'node_modules/';
  const lastMarker = lockfilePath.lastIndexOf(marker);
  return lastMarker === -1 ? lockfilePath : lockfilePath.slice(lastMarker + marker.length);
}

function compareAscii(first: string, second: string): number {
  if (first < second) return -1;
  if (first > second) return 1;
  return 0;
}

interface PackageManifestSummary {
  readonly license: string | undefined;
  readonly author: string | null;
  readonly sourceUrl: string | null;
}

function readManifest(manifestPath: string): PackageManifestSummary {
  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    license?: string | { type?: string };
    author?: string | { name?: string; email?: string; url?: string };
    repository?: string | { url?: string };
    homepage?: string;
  };
  const license = typeof raw.license === 'string' ? raw.license : raw.license?.type;
  const author = formatAuthor(raw.author);
  const repositoryUrl = typeof raw.repository === 'string' ? raw.repository : raw.repository?.url;
  const sourceUrl = normalizeSourceUrl(repositoryUrl ?? raw.homepage ?? null);
  return { license, author, sourceUrl };
}

function formatAuthor(author: string | { name?: string; email?: string; url?: string } | undefined): string | null {
  if (!author) return null;
  if (typeof author === 'string') return author.trim() || null;
  const parts = [author.name?.trim(), author.email ? `<${author.email.trim()}>` : '', author.url ? `(${author.url.trim()})` : ''].filter(
    Boolean,
  );
  return parts.length > 0 ? parts.join(' ') : null;
}

function normalizeSourceUrl(url: string | null): string | null {
  if (!url) return null;
  const cleaned = url
    .trim()
    .replace(/^git\+/, '')
    .replace(/\.git$/, '');
  return cleaned || null;
}

function readTrimmedFile(filePath: string): string | null {
  const text = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n').trim();
  return text === '' ? null : text;
}
