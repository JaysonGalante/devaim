// GitHub, for the query of the pull requests of a project: node fake-gh-graphql.ts <file of the pull requests> <arguments of gh>
// It reads the query, so that a mistake there fails the tests: it answers only what the query asks for, and refuses what
// GitHub refuses. Each pull request of the file is as GitHub gives it. Those with isInParent are on the repository that
// acme/demo is a fork of, and a review with isWriter: false is from someone who cannot write to the repository. Those with
// isMine: false are not from the user, and those with inRepository are in that one, which the query does not name.
import fs from 'node:fs';

interface Field {
  // The name of the answer, when it is not the one of the field.
  alias: string;
  name: string;
  args: string;
  // The variable of @include(if: $variable).
  condition: string | undefined;
  fields: Field[];
}

type Answer = Record<string, unknown>;
type FakePullRequest = Answer & {
  headRefName: string;
  state: string;
  createdAt: string;
  isInParent?: boolean;
  isMine?: boolean;
  inRepository?: string;
};

const REPOSITORY = 'acme/demo';
const [filePath = '', , , ...flags] = process.argv.slice(2);
const variables = new Map<string, { value: string; isTyped: boolean }>();
for (let index = 0; index < flags.length; index += 2) {
  const [, name = '', value = ''] = /^(\w+)=(.*)$/s.exec(flags[index + 1] ?? '') ?? [];
  variables.set(name, { value, isTyped: flags[index] === '-F' });
}
const query = (variables.get('query')?.value ?? '').replaceAll(/#.*$/gm, '');
const defaults = new Map([...query.matchAll(/\$(\w+): \w+ = "([^"]*)"/g)].map(([, name = '', value = '']) => [name, value]));
const readVariable = (name: string) => variables.get(name)?.value ?? defaults.get(name) ?? '';
const fragments = new Map([...query.matchAll(/fragment (\w+) on \w+ \{/g)].map((match) => [match[1], match.index + match[0].length]));

function refuse(reason: string): never {
  console.error(`gh: ${reason}`);
  process.exit(1);
}

// The fields between the brace before start and the one that closes it. Those of a fragment take its place.
function parseFields(start: number): { fields: Field[]; end: number } {
  const fields: Field[] = [];
  let index = start;
  for (;;) {
    index += /^\s*/.exec(query.slice(index))?.[0].length ?? 0;
    if (query[index] === '}') return { fields, end: index + 1 };
    const [found, spread, alias, name = '', args = '', condition] =
      /^(?:\.\.\.(\w+)|(?:(\w+):\s*)?(\w+)(\([^)]*\))?(?:\s*@include\(if: \$(\w+)\))?)\s*/.exec(query.slice(index)) ??
      refuse('Parse error on the query');
    index += found.length;
    if (spread !== undefined) {
      fields.push(...parseFields(fragments.get(spread) ?? refuse(`Fragment ${spread} was used, but not defined`)).fields);
      continue;
    }
    const children = query[index] === '{' ? parseFields(index + 1) : { fields: [], end: index };
    fields.push({ alias: alias ?? name, name, args, condition, fields: children.fields });
    index = children.end;
  }
}

// What the fields ask of a value of GitHub.
function select(value: unknown, fields: Field[], type: string): unknown {
  if (value === null || fields.length === 0) return value;
  const object = value as Answer;
  const asked = fields.filter(({ condition }) => condition === undefined || readVariable(condition) === 'true');
  return Object.fromEntries(
    asked.map((field) => {
      if (field.name === process.env.DEVAIM_FAKE_GH_REFUSED_FIELD) refuse('Resource not accessible by personal access token');
      if (!(field.name in object)) refuse(`Field '${field.name}' doesn't exist on type '${type}'`);
      return [field.alias, selectList(object[field.name], field)];
    }),
  );
}

function selectList(value: unknown, field: Field): unknown {
  const nodes = (value as { nodes?: Answer[] } | null)?.nodes;
  if (!nodes) return select(value, field.fields, field.name);
  const limit = Number(readArgument(field.args, 'first').replace(/^\$(\w+)$/, (_, name: string) => readVariable(name)));
  const listed = field.name === 'pullRequests' ? listPullRequests(nodes as FakePullRequest[], field.args) : listReviews(nodes, field.args);
  const [children] = field.fields;
  return { nodes: listed.slice(0, limit).map((node) => select(node, children?.fields ?? [], field.name)) };
}

function readArgument(args: string, name: string): string {
  return new RegExp(`\\b${name}: (\\$?\\w+)`).exec(args)?.[1] ?? '';
}

function listPullRequests(pullRequests: FakePullRequest[], args: string): Answer[] {
  const order = readArgument(args, 'direction') === 'DESC' ? -1 : 1;
  const branch = readArgument(args, 'headRefName');
  return pullRequests
    .filter(({ headRefName }) => branch === '' || headRefName === readVariable(branch.slice(1)))
    .filter(({ state }) => !args.includes('states:') || args.includes(state))
    .sort((one, other) => order * (Date.parse(one.createdAt) - Date.parse(other.createdAt)));
}

function listReviews(reviews: Answer[], args: string): Answer[] {
  return reviews.filter(({ isWriter }) => readArgument(args, 'writersOnly') !== 'true' || isWriter !== false);
}

for (const [, name = '', type] of query.matchAll(/\$(\w+): (\w+)!/g)) {
  const variable = variables.get(name);
  if (!variable || variable.isTyped !== (type !== 'String')) refuse(`Variable $${name} of type ${type}! was provided invalid value`);
}
const repo = `${readVariable('owner')}/${readVariable('name')}`;
if (repo !== REPOSITORY) refuse(`Could not resolve to a Repository with the name '${repo}'.`);
const all = JSON.parse(fs.readFileSync(filePath, 'utf8')) as FakePullRequest[];
const inParent = all.filter(({ isInParent }) => isInParent);
const inOwn = all.filter(({ isInParent, inRepository }) => !isInParent && inRepository === undefined);
const mine = all
  .filter(({ isMine }) => isMine !== false)
  .map((pullRequest) => {
    const { isInParent, inRepository } = pullRequest;
    return { ...pullRequest, repository: { nameWithOwner: inRepository ?? (isInParent ? 'upstream/demo' : REPOSITORY) } };
  });
const repository = {
  nameWithOwner: REPOSITORY,
  pullRequests: { nodes: inOwn },
  parent: inParent.length > 0 ? { nameWithOwner: 'upstream/demo', pullRequests: { nodes: inParent } } : null,
};
const { fields } = parseFields(query.indexOf('{') + 1);
console.log(JSON.stringify({ data: select({ repository, viewer: { pullRequests: { nodes: mine } } }, fields, 'Query') }));
