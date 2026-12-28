import fs from 'node:fs';
import path from 'node:path';

const BUILT_IN_AGENTS = [
  { id: 'build', name: 'Build', mode: 'primary', hidden: false, description: 'The default agent.' },
  { id: 'general', name: 'General', mode: 'subagent', hidden: false, description: 'Works for another agent.' },
  { id: 'title', name: 'Title', mode: 'primary', hidden: true },
  { id: 'plan', name: 'Plan', mode: 'primary', hidden: false, description: 'Plans, and changes no file.' },
];
const BUILT_IN_COMMANDS = [
  { name: 'init', description: 'guided AGENTS.md setup', template: 'Write AGENTS.md. $ARGUMENTS' },
  { name: 'review', description: 'review changes', template: 'Review the changes. $ARGUMENTS' },
];
const IGNORED_FOLDERS = new Set(['.git', 'node_modules']);
const FIND_LIMIT = 10;

// What OpenCode 2.5.1 finds in the folder of a project: the agents, the commands and the skills of its .opencode folder, after its own.
export function listAgents(directory) {
  const own = readDocuments(path.join(directory, '.opencode', 'agents')).map(({ name: id, fields }) => ({
    id,
    name: id[0].toUpperCase() + id.slice(1),
    mode: fields.mode ?? 'all',
    hidden: false,
    description: fields.description,
  }));
  return [...BUILT_IN_AGENTS, ...own].map((agent) => ({ request: { settings: {}, headers: {}, body: {} }, permissions: [], ...agent }));
}

export function listCommands(directory) {
  return readCommands(directory).map(({ name, description }) => ({ name, description }));
}

export function listSkills(directory) {
  const skills = path.join(directory, '.opencode', 'skills');
  return listFolder(skills).map((id) => {
    const filePath = path.join(skills, id, 'SKILL.md');
    const { fields, body } = readDocument(filePath);
    return { id, name: id, description: fields.description, path: filePath, content: body };
  });
}

// The message that a command writes. Null when nothing has its name.
export function expandCommand(directory, name, words) {
  const command = readCommands(directory).find((one) => one.name === name);
  return command ? command.template.replaceAll('$ARGUMENTS', words).trim() : null;
}

// The real one gives the best match first. This one gives those that hold the words, then the others, as OpenCode also gives files that are far from the words. As OpenCode 2.5.1 in a git repository, it gives everything
// for no words, the folder itself included.
export function findFiles(directory, query) {
  const words = (query.get('query') ?? '').toLowerCase();
  const rank = (entry) => (entry.path.toLowerCase().includes(words) ? 0 : 1);
  return [{ path: '/', type: 'directory' }, ...listEntries(directory)]
    .sort((one, other) => rank(one) - rank(other) || one.path.length - other.path.length || one.path.localeCompare(other.path))
    .slice(0, Number(query.get('limit') ?? FIND_LIMIT));
}

function listEntries(directory) {
  return fs
    .readdirSync(directory, { withFileTypes: true, recursive: true })
    .map((entry) => ({ entry, relativePath: path.relative(directory, path.join(entry.parentPath, entry.name)) }))
    .filter(({ relativePath }) => !relativePath.split(path.sep).some((part) => IGNORED_FOLDERS.has(part)))
    .map(({ entry, relativePath }) =>
      entry.isDirectory() ? { path: `${relativePath}/`, type: 'directory' } : { path: relativePath, type: 'file' },
    );
}

function readCommands(directory) {
  const own = readDocuments(path.join(directory, '.opencode', 'commands'));
  return [...BUILT_IN_COMMANDS, ...own.map(({ name, fields, body }) => ({ name, description: fields.description, template: body }))];
}

function readDocuments(directory) {
  return listFolder(directory)
    .filter((fileName) => fileName.endsWith('.md'))
    .map((fileName) => ({ name: path.basename(fileName, '.md'), ...readDocument(path.join(directory, fileName)) }));
}

function readDocument(filePath) {
  const [, header = '', body = ''] = fs.readFileSync(filePath, 'utf8').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  return { fields: Object.fromEntries(header.split('\n').map((line) => line.split(/:\s*(.*)/s))), body: body.trim() };
}

function listFolder(directory) {
  return fs.existsSync(directory) ? fs.readdirSync(directory).sort() : [];
}
