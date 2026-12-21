// Reads the issues of Coming soon from GitHub: title, state, labels, the status on the board and the images of the body.
import { execFileSync } from 'node:child_process';
import { type IssueImage, listBodyImages } from './roadmap.ts';
import { REPOSITORY } from './repository.ts';

export interface ComingSoonIssue {
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  // Why a closed issue was closed: COMPLETED, NOT_PLANNED or DUPLICATE.
  stateReason: string | null;
  labels: string[];
  // The status on the board, such as "In progress"; undefined when the token cannot read the board.
  status: string | undefined;
  images: IssueImage[];
}

interface IssueNode {
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  stateReason: string | null;
  body: string;
  labels: { nodes: { name: string }[] };
  projectItems?: { nodes: { project: { number: number }; fieldValueByName: { name?: string } | null }[] };
}

interface GraphqlAnswer {
  data?: { repository: Record<string, IssueNode | null> | null };
  errors?: { message: string; type?: string; path?: (string | number)[] }[];
  // What GitHub says when it refuses the request, such as "Bad credentials".
  message?: string;
}

const BOARD_NUMBER = 2;
const ISSUE_FIELDS = 'number title url state stateReason body labels(first: 20) { nodes { name } }';
const BOARD_FIELDS =
  'projectItems(first: 10) { nodes { project { number } fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } }';

const readGhToken = () => execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();

// The token of the build. BOARD_TOKEN comes first: it also reads the board. Without a token, the one of gh.
export function findToken(environment: NodeJS.ProcessEnv, readFallback: () => string = readGhToken): string {
  const token = environment.BOARD_TOKEN || environment.GH_TOKEN || environment.GITHUB_TOKEN;
  if (token) return token;
  try {
    return readFallback();
  } catch {
    throw new Error('Coming soon reads GitHub: set BOARD_TOKEN or GH_TOKEN, or sign in with gh auth login.');
  }
}

// withBoard reads the status of each issue on the board, which needs a token with the project scope. A pull request
// builds without the board: it publishes nothing, so it gets no BOARD_TOKEN.
export async function readIssues(
  numbers: number[],
  { token, withBoard, fetch = globalThis.fetch }: { token: string; withBoard: boolean; fetch?: typeof globalThis.fetch },
): Promise<{ issues: ComingSoonIssue[]; hasBoard: boolean }> {
  return { issues: await queryIssues(numbers, { token, fetch, withBoard }), hasBoard: withBoard };
}

async function queryIssues(
  numbers: number[],
  { token, fetch, withBoard }: { token: string; fetch: typeof globalThis.fetch; withBoard: boolean },
): Promise<ComingSoonIssue[]> {
  const [owner, name] = REPOSITORY.split('/');
  const fields = withBoard ? `${ISSUE_FIELDS} ${BOARD_FIELDS}` : ISSUE_FIELDS;
  const aliases = numbers.map((number) => `issue${String(number)}: issue(number: ${String(number)}) { ${fields} }`).join(' ');
  const query = `query { repository(owner: "${owner ?? ''}", name: "${name ?? ''}") { ${aliases} } }`;
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'devaim-site' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(30_000),
  });
  const answer = (await response.json().catch(() => ({}))) as GraphqlAnswer;
  // GitHub answers a missing issue with a NOT_FOUND error whose path names its alias, such as issue404.
  const missing = answer.errors?.find(({ type, path }) => type === 'NOT_FOUND' && /^issue\d+$/.test(String(path?.at(-1))));
  if (missing) {
    const number = String(missing.path?.at(-1)).slice('issue'.length);
    throw new Error(`ROADMAP.md names #${number}, which is not an issue on GitHub: it does not exist, or it is a pull request.`);
  }
  const messages = [...(answer.errors?.map(({ message }) => message) ?? []), ...(answer.message ? [answer.message] : [])];
  if (!response.ok || messages.length > 0 || !answer.data?.repository) {
    throw new Error(`GitHub answered ${String(response.status)} for the issues of Coming soon: ${messages.join(' ') || 'no data'}`);
  }
  const repository = answer.data.repository;
  return numbers.map((number) => {
    const node = repository[`issue${String(number)}`];
    if (!node) throw new Error(`GitHub sent no issue #${String(number)} and no error.`);
    return {
      number: node.number,
      title: node.title,
      url: node.url,
      state: node.state,
      stateReason: node.stateReason,
      labels: node.labels.nodes.map((label) => label.name),
      status: node.projectItems?.nodes.find((item) => item.project.number === BOARD_NUMBER)?.fieldValueByName?.name,
      images: listBodyImages(node.body),
    };
  });
}
