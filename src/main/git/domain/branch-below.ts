export interface HistoryCommit {
  hash: string;
  parents: string[];
  committedAt: string;
}

// A commit that a branch went to on this computer, and how, in the words of git, such as "commit: feat: archive".
export interface BranchMove {
  hash: string;
  reason: string;
}

// What git keeps of a branch on this computer.
export interface BranchHistory {
  worktreePath: string;
  name: string;
  repositoryId: string;
  baseBranch: string;
  // Its commits since the base branch of its repository. Those of the branches below it are there too.
  commits: readonly HistoryCommit[];
  // The last one first. Git forgets the oldest ones after a while.
  moves: readonly BranchMove[];
}

// A commit where a branch was put, and from what: a branch, a commit or HEAD.
interface BranchStart {
  hash: string;
  from: string;
}

// How git says that a branch was created, or put elsewhere, such as "rebase (finish): refs/heads/screen onto 1f0c…".
// A reset to HEAD~1 only takes the branch back.
const PUT = /^(?:branch: Created from|branch: Reset to|reset: moving to(?! HEAD)) (.+)$/;
const REBASE = /^(?:rebase|pull).*: refs\/heads\/.+ onto ([0-9a-f]+)$/;
const RENAME = /^Branch: renamed refs\/heads\/(.+) to refs\/heads\/.+$/;
// "origin/a" is a, as pushed.
const REF_PREFIX = /^(?:refs\/heads\/|refs\/remotes\/origin\/|origin\/)/;
const REWRITE = /^(?:rebase|pull.*: refs|reset|branch: Reset)/;
// How a branch goes to a commit of its own, the surest first: after a rebase or a fast-forward, the commit can be one of another
// branch. A creation, a reset or a rename says nothing of who made it.
const OWN_MOVES = [/^(?:commit|cherry-pick|revert|am:|(?:merge|pull).*: Merge made)/, /^(?:rebase|merge|pull)/];

// The branch that another one is stacked on, when no pull request tells: the one that it started from, or one that it took whole
// since. Null when it is on the base branch of its repository. all are the branches of the project.
export function findBranchBelow<Branch extends BranchHistory>(branch: Branch, all: readonly Branch[]): Branch | null {
  const { hash: start, origin } = findStart(branch, all);
  // The commits that the branch had as it started tell nothing of the others, which can have started from there too.
  const inherited = listAncestors(start, branch);
  const taken = listOthers(branch, all)
    .filter((other) => (other === origin || other.commits.length < branch.commits.length) && holdsAll(branch, other))
    .filter((other) => findStart(other, all).hash !== other.commits[0]?.hash && other.commits.some(({ hash }) => !inherited.has(hash)))
    .filter((other) => !isCreatedAbove(other, branch, all))
    // Another one takes the place of the origin only when it is stacked on it too.
    .filter((other) => !origin || hasCommit(other, start));
  // A branch that took several, none on top of the others, brings them together: it is stacked on none.
  return taken.find((nearest) => taken.every((other) => holdsAll(nearest, other))) ?? origin;
}

function listOthers<Branch extends BranchHistory>(branch: Branch, all: readonly Branch[]): Branch[] {
  return all.filter((other) => other !== branch && other.repositoryId === branch.repositoryId);
}

// The commit where the branch started, and the branch that it started from. It is the last place where it was put that says so. The
// commit is null when git does not know it any more.
function findStart<Branch extends BranchHistory>(branch: Branch, all: readonly Branch[]): { hash: string | null; origin: Branch | null } {
  const others = listOthers(branch, all);
  for (const start of listStarts(branch)) {
    const origin = findOrigin(branch, start, others);
    if (origin && !isCreatedAbove(origin, branch, all)) return { hash: start.hash, origin };
  }
  // Without one, only its creation tells where it started: a rebase can put a branch on a commit of its own.
  return { hash: findCreation(branch)?.hash ?? null, origin: null };
}

// The places where the branch was put, the last one first, without those that it left. A commit of the base branch is not among those
// of the branch: it left that one once it wrote its commits again elsewhere.
function listStarts(branch: BranchHistory): BranchStart[] {
  const isLeft = (start: BranchStart) => branch.moves.some(({ hash, reason }) => REWRITE.test(reason) && hash !== start.hash);
  return branch.moves.flatMap((move) => readStart(move) ?? []).filter((start) => hasCommit(branch, start.hash) || !isLeft(start));
}

// Null for a branch that this computer took from GitHub, under its own name: it started before, with all that it had.
function findCreation(branch: BranchHistory): BranchStart | null {
  const [first] = branch.moves.slice(-1);
  const start = first ? readStart(first) : null;
  return start && !listNames(branch).includes(start.from) ? start : null;
}

function readStart({ hash, reason }: BranchMove): BranchStart | null {
  const [, onto] = REBASE.exec(reason) ?? [];
  if (onto !== undefined) return { hash: onto, from: onto };
  const [, from] = PUT.exec(reason) ?? [];
  return from === undefined ? null : { hash, from: from.replace(REF_PREFIX, '') };
}

// The branch that git names, or else the one that made the commit. Two branches that were put on one commit both had it, but neither
// made it. A commit of the base branch, or of the branch itself, says nothing of the others that went there.
function findOrigin<Branch extends BranchHistory>(branch: Branch, { hash, from }: BranchStart, others: readonly Branch[]): Branch | null {
  const isMaker = ({ moves }: BranchHistory, words: RegExp) => moves.some((move) => move.hash === hash && words.test(move.reason));
  // Git can name one that does not have the commit yet, such as when a reviewer pushed it: they then share those before.
  const before = listAncestors(hash, branch);
  const isKnown = (other: Branch) => isMaker(other, /./) || other.commits.some((commit) => before.has(commit.hash));
  const named = others.find((other) => listNames(other).includes(from) && isKnown(other));
  if (named) return named;
  if (!hasCommit(branch, hash) || from === branch.baseBranch) return null;
  const [surest] = OWN_MOVES;
  if (surest && isMaker(branch, surest)) return null;
  return OWN_MOVES.flatMap((words) => others.filter((other) => isMaker(other, words)))[0] ?? null;
}

// The name of the branch, and those that it had before.
function listNames({ name, moves }: BranchHistory): string[] {
  return [name, ...moves.flatMap(({ reason }) => RENAME.exec(reason)?.[1] ?? [])];
}

// Whether the branch was created from the other one, or from one that was. The other one can take its commits since, and is still
// under it.
function isCreatedAbove<Branch extends BranchHistory>(branch: Branch, other: Branch, all: readonly Branch[]): boolean {
  const seen = new Set<Branch>();
  let current: Branch | null = branch;
  while (current && !seen.has(current)) {
    seen.add(current);
    const creation: BranchStart | null = findCreation(current);
    current = creation ? findOrigin(current, creation, listOthers(current, all)) : null;
    if (current === other) return true;
  }
  return false;
}

function holdsAll(branch: BranchHistory, { commits }: BranchHistory): boolean {
  return commits.every(({ hash }) => hasCommit(branch, hash));
}

function hasCommit({ commits }: BranchHistory, wanted: string | null): boolean {
  return commits.some(({ hash }) => hash === wanted);
}

// The commit and those before it, among those of the branch.
function listAncestors(hash: string | null, { commits }: BranchHistory): Set<string> {
  const parentsByHash = new Map(commits.map((commit) => [commit.hash, commit.parents]));
  const found = new Set<string>();
  const left = hash === null ? [] : [hash];
  for (let next = left.pop(); next !== undefined; next = left.pop()) {
    const parents = parentsByHash.get(next);
    if (!parents || found.has(next)) continue;
    found.add(next);
    left.push(...parents);
  }
  return found;
}
