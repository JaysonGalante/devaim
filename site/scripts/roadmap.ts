// The phases of ROADMAP.md that Coming soon shows, and the images of an issue body. Pure: github.ts reads GitHub.

export interface RoadmapRow {
  issues: number[];
  what: string;
  // The column "Idea from OpenChamber": "Yes", the name of the idea, or empty.
  idea: string;
}

export interface RoadmapPhase {
  // The first word of the heading, in lower case: "next" for "## Next: Smarter loop".
  id: string;
  name: string;
  title: string;
  intro: string;
  rows: RoadmapRow[];
}

export interface IssueImage {
  src: string;
  alt: string;
}

const PHASE_HEADING = /^## (\w+): (.+)$/;
const LINK = /!?\[((?:[^[\]]|\[[^\]]*\])*)\]\([^)]*\)/g;
const ISSUE_NUMBER = /#(\d+)/g;

// The phases whose heading starts with one of the names, in the order of the file. A phase without its table, or a
// table without its columns, fails: the build must not publish a Coming soon page that lost its features.
export function parseRoadmap(markdown: string, names: readonly string[]): RoadmapPhase[] {
  const sections = splitSections(markdown);
  const phases = sections.flatMap((section) => {
    const match = PHASE_HEADING.exec(section.heading);
    const name = match?.[1];
    if (!match || name === undefined || !names.includes(name)) return [];
    return [{ id: name.toLowerCase(), name, title: match[2] ?? '', intro: readIntro(section.lines), rows: readTable(section) }];
  });
  const missing = names.filter((name) => !phases.some((phase) => phase.name === name));
  if (missing.length > 0) throw new Error(`ROADMAP.md has no phase ${missing.join(', ')}: a heading "## <Name>: <title>" is expected.`);
  return phases;
}

// Text without its Markdown: the text of the links, without ** and backticks.
export function toPlainText(markdown: string): string {
  return markdown
    .replace(LINK, '$1')
    .replace(/\*\*|`/g, '')
    .trim();
}

// The images of an issue body, in their order: Markdown images and <img> tags, outside code blocks and comments.
export function listBodyImages(body: string): IssueImage[] {
  const prose = body.replace(/^```[\s\S]*?^```/gm, '').replace(/<!--[\s\S]*?-->/g, '');
  const images: (IssueImage & { index: number })[] = [];
  for (const match of prose.matchAll(/!\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g)) {
    images.push({ src: match[2] ?? '', alt: match[1] ?? '', index: match.index });
  }
  for (const match of prose.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    images.push({ src: readAttribute(tag, 'src'), alt: readAttribute(tag, 'alt'), index: match.index });
  }
  const seen = new Set<string>();
  return images
    .sort((first, second) => first.index - second.index)
    .filter(({ src }) => /^https:\/\//.test(src) && !seen.has(src) && seen.add(src))
    .map(({ src, alt }) => ({ src, alt: alt.trim() }));
}

function splitSections(markdown: string): { heading: string; lines: string[] }[] {
  const sections: { heading: string; lines: string[] }[] = [];
  for (const line of markdown.split('\n')) {
    if (line.startsWith('## ')) sections.push({ heading: line.trim(), lines: [] });
    else sections.at(-1)?.lines.push(line);
  }
  return sections;
}

function readIntro(lines: string[]): string {
  const firstTableLine = lines.findIndex((line) => line.startsWith('|'));
  return toPlainText(
    lines
      .slice(0, firstTableLine === -1 ? lines.length : firstTableLine)
      .join('\n')
      .trim()
      .replace(/\n+/g, ' '),
  );
}

function readTable({ heading, lines }: { heading: string; lines: string[] }): RoadmapRow[] {
  const tableLines = lines.filter((line) => line.startsWith('|'));
  const [header, , ...rows] = tableLines.map(splitCells);
  const fail = (reason: string) => new Error(`ROADMAP.md, "${heading}": ${reason}.`);
  if (header === undefined) throw fail('the phase has no table');
  const issueColumn = header.indexOf('Issue');
  const whatColumn = header.indexOf('What');
  const ideaColumn = header.findIndex((cell) => cell.startsWith('Idea'));
  if (issueColumn === -1 || whatColumn === -1) throw fail('the table needs the columns Issue and What');
  return rows.map((cells) => {
    const issues = [...(cells[issueColumn] ?? '').matchAll(ISSUE_NUMBER)].map((match) => Number(match[1]));
    if (issues.length === 0) throw fail(`the row "${cells.join(' | ')}" names no issue`);
    return {
      issues: [...new Set(issues)],
      what: toPlainText(cells[whatColumn] ?? ''),
      idea: ideaColumn === -1 ? '' : toPlainText(cells[ideaColumn] ?? ''),
    };
  });
}

function splitCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());
}

function readAttribute(tag: string, name: string): string {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? '';
}
