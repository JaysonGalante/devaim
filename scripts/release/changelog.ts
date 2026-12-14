const UNRELEASED_HEADING = '## [Unreleased]';
const VERSION_HEADING_START = '## [';
const SECTION_HEADING = /^### (.+)$/;
const LINK_REFERENCE = /^\[[^\]]+\]: \S+$/;
const ENTRY = /^- /;
const FIXED_SECTION = 'Fixed';

interface ChangelogSection {
  name: string;
  lines: string[];
}

export function prepareRelease({ changelog, currentVersion, date }: { changelog: string; currentVersion: string; date: string }) {
  const lines = changelog.split('\n');
  const start = lines.indexOf(UNRELEASED_HEADING);
  if (start === -1) throw new Error(`CHANGELOG.md has no ${UNRELEASED_HEADING} heading.`);
  const end = findSectionEnd(lines, start + 1);
  const sections = readSections(lines.slice(start + 1, end)).filter(({ lines: sectionLines }) =>
    sectionLines.some((line) => ENTRY.test(line)),
  );
  if (sections.length === 0) return null;
  const version = bumpVersion(currentVersion, sections.every(({ name }) => name === FIXED_SECTION) ? 'patch' : 'minor');
  const released = [UNRELEASED_HEADING, '', `## [${version}] - ${date}`, '', ...sections.flatMap(formatSection)];
  const withRelease = [...lines.slice(0, start), ...released, ...lines.slice(end)];
  return { version, changelog: addLinkReference(withRelease, version).join('\n') };
}

export function extractReleaseNotes(changelog: string, version: string): string {
  const lines = changelog.split('\n');
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start === -1) throw new Error(`CHANGELOG.md has no section for ${version}.`);
  return lines
    .slice(start + 1, findSectionEnd(lines, start + 1))
    .join('\n')
    .trim();
}

function findSectionEnd(lines: string[], from: number): number {
  const nextVersion = lines.findIndex((line, index) => index >= from && line.startsWith(VERSION_HEADING_START));
  const linkReferences = findLinkReferencesStart(lines);
  return Math.min(nextVersion === -1 ? lines.length : nextVersion, linkReferences < from ? lines.length : linkReferences);
}

function findLinkReferencesStart(lines: string[]): number {
  const lastVersion = lines.findLastIndex((line) => line.startsWith(VERSION_HEADING_START));
  const start = lines.findIndex((line, index) => index > lastVersion && LINK_REFERENCE.test(line));
  return start === -1 ? lines.length : start;
}

function readSections(lines: string[]): ChangelogSection[] {
  const sections: ChangelogSection[] = [];
  for (const line of lines) {
    const heading = SECTION_HEADING.exec(line);
    if (heading?.[1]) {
      sections.push({ name: heading[1], lines: [] });
    } else if (sections.length > 0) {
      sections.at(-1)?.lines.push(line);
    } else if (line.trim() !== '') {
      throw new Error(`The ${UNRELEASED_HEADING} section has "${line}" outside a ### section.`);
    }
  }
  return sections;
}

function formatSection({ name, lines }: ChangelogSection): string[] {
  return [`### ${name}`, '', ...trimBlankLines(lines), ''];
}

function trimBlankLines(lines: string[]): string[] {
  const first = lines.findIndex((line) => line.trim() !== '');
  const last = lines.findLastIndex((line) => line.trim() !== '');
  return first === -1 ? [] : lines.slice(first, last + 1);
}

function bumpVersion(version: string, level: 'minor' | 'patch'): string {
  const [major, minor, patch] = version.split('.').map(Number);
  if (major === undefined || minor === undefined || patch === undefined || [major, minor, patch].some(Number.isNaN)) {
    throw new Error(`${version} is not a version.`);
  }
  return level === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

function addLinkReference(lines: string[], version: string): string[] {
  const reference = `[${version}]: ../../releases/tag/v${version}`;
  const start = findLinkReferencesStart(lines);
  if (start === lines.length) return [...trimBlankLines(lines), '', reference, ''];
  return [...lines.slice(0, start), reference, ...lines.slice(start)];
}
