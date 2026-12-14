import { UserFacingError } from '#shared/errors.ts';

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?(?:\+[\w.-]+)?$/;
const NUMERIC_IDENTIFIER = /^\d+$/;

interface ParsedVersion {
  core: number[];
  preRelease: string[];
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(parseVersion(candidate), parseVersion(current)) > 0;
}

function parseVersion(version: string): ParsedVersion {
  const match = version.match(VERSION);
  if (!match) throw new UserFacingError('The version {version} does not read like 1.2.3.', { version });
  const [, major, minor, patch, preRelease] = match;
  return { core: [Number(major), Number(minor), Number(patch)], preRelease: preRelease ? preRelease.split('.') : [] };
}

function compareVersions(first: ParsedVersion, second: ParsedVersion): number {
  const coreIndex = first.core.findIndex((part, index) => part !== second.core[index]);
  if (coreIndex !== -1) return (first.core[coreIndex] ?? 0) - (second.core[coreIndex] ?? 0);
  if (first.preRelease.length === 0 || second.preRelease.length === 0) return second.preRelease.length - first.preRelease.length;
  return comparePreReleases(first.preRelease, second.preRelease);
}

function comparePreReleases(first: string[], second: string[]): number {
  for (let index = 0; index < Math.min(first.length, second.length); index += 1) {
    const difference = compareIdentifiers(first[index] ?? '', second[index] ?? '');
    if (difference !== 0) return difference;
  }
  return first.length - second.length;
}

function compareIdentifiers(first: string, second: string): number {
  const isFirstNumeric = NUMERIC_IDENTIFIER.test(first);
  const isSecondNumeric = NUMERIC_IDENTIFIER.test(second);
  if (isFirstNumeric && isSecondNumeric) return Number(first) - Number(second);
  if (isFirstNumeric || isSecondNumeric) return isFirstNumeric ? -1 : 1;
  if (first === second) return 0;
  return first < second ? -1 : 1;
}
