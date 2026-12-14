import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';

const SUPPORT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const GH_FIXTURES_DIRECTORY = path.join(SUPPORT_DIRECTORY, 'fixtures', 'gh');

const FAKE_RELEASE = JSON.parse(fs.readFileSync(path.join(GH_FIXTURES_DIRECTORY, 'release-latest.json'), 'utf8')) as {
  body: string;
  assets: Array<{ size: number }>;
};

export const FAKE_RELEASE_NOTES = FAKE_RELEASE.body;
export const FAKE_INSTALLER_SIZE = FAKE_RELEASE.assets[0]?.size ?? 0;
export const RUNNING_VERSION = (
  JSON.parse(fs.readFileSync(path.join(SUPPORT_DIRECTORY, '..', '..', 'package.json'), 'utf8')) as { version: string }
).version;
export const NEWER_VERSION = computeNextMinorVersion(RUNNING_VERSION);

export function useFakeGhVariables(variables: Record<string, string>): void {
  Object.assign(process.env, variables);
  after(() => {
    for (const name of Object.keys(variables)) delete process.env[name];
  });
}

function computeNextMinorVersion(version: string): string {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  return `${major}.${minor + 1}.0`;
}
