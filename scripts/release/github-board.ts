import type { BoardApi, BoardIssue, IssueState, IssueStateReason, PublishedRelease, ReleaseField, ReleaseOption } from './board.ts';

const GRAPHQL_URL = 'https://api.github.com/graphql';
const RELEASE_FIELD = 'Release';
const PAGE_SIZE = 100;

interface IssueContent {
  number?: number;
  state?: IssueState;
  stateReason?: IssueStateReason;
  closedAt?: string | null;
  repository?: { nameWithOwner: string };
}

interface ItemNode {
  id: string;
  fieldValueByName: { name?: string } | null;
}

interface ProjectNode {
  id: string;
  field: { id?: string; options?: ReleaseOption[] } | null;
}

const RELEASE_VALUE = `fieldValueByName(name: "${RELEASE_FIELD}") { ... on ProjectV2ItemFieldSingleSelectValue { name } }`;
const OPTION_FIELDS = 'id name color description';

// The board of a user or an organization, through the GraphQL API: only a classic token with the `project` scope reaches
// a board owned by a user, plus `repo` for the issues of a private repository.
export function createGithubBoard({
  token,
  repository,
  owner,
  projectNumber,
  fetch = globalThis.fetch,
}: {
  token: string;
  repository: string;
  owner: string;
  projectNumber: number;
  fetch?: typeof globalThis.fetch;
}): BoardApi {
  const [repositoryOwner, repositoryName] = repository.split('/');
  let project: ProjectNode | undefined;

  async function request<Data>(query: string, variables: Record<string, unknown>): Promise<Data> {
    const response = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'devaim-release' },
      body: JSON.stringify({ query, variables }),
    });
    if (!response.ok) throw new Error(`GitHub answered ${String(response.status)}: ${(await response.text()).slice(0, 200)}`);
    const { data, errors } = (await response.json()) as { data?: Data; errors?: Array<{ message: string }> };
    if (errors?.length || !data) throw new Error(`GitHub refused the request: ${(errors ?? []).map(({ message }) => message).join(' ')}`);
    return data;
  }

  async function fetchProject(): Promise<ProjectNode> {
    const data = await request<{ repositoryOwner: { projectV2?: ProjectNode | null } | null }>(
      `query($owner: String!, $number: Int!) {
        repositoryOwner(login: $owner) { ... on ProjectV2Owner { projectV2(number: $number) {
          id field(name: "${RELEASE_FIELD}") { ... on ProjectV2SingleSelectField { id options { ${OPTION_FIELDS} } } }
        } } }
      }`,
      { owner, number: projectNumber },
    );
    const found = data.repositoryOwner?.projectV2;
    if (!found) throw new Error(`The board ${String(projectNumber)} of ${owner} is not found, or the token cannot read it.`);
    project = found;
    return found;
  }

  async function findProjectId(): Promise<string> {
    return (project ?? (await fetchProject())).id;
  }

  function toIssue(itemId: string, content: IssueContent, value: ItemNode['fieldValueByName']): BoardIssue | null {
    if (content.number === undefined || !content.state) return null;
    return {
      itemId,
      number: content.number,
      state: content.state,
      stateReason: content.stateReason ?? null,
      closedAt: content.closedAt ?? null,
      release: value?.name ?? null,
    };
  }

  return {
    async fetchReleaseField(): Promise<ReleaseField> {
      const { field } = await fetchProject();
      if (!field?.id || !field.options) throw new Error(`The board has no single-select field ${RELEASE_FIELD}.`);
      return { id: field.id, options: field.options };
    },

    async replaceReleaseOptions(fieldId, options) {
      const data = await request<{ updateProjectV2Field: { projectV2Field: { options: ReleaseOption[] } } }>(
        `mutation($fieldId: ID!, $options: [ProjectV2SingleSelectFieldOptionInput!]) {
          updateProjectV2Field(input: { fieldId: $fieldId, singleSelectOptions: $options }) {
            projectV2Field { ... on ProjectV2SingleSelectField { options { ${OPTION_FIELDS} } } }
          }
        }`,
        { fieldId, options },
      );
      return data.updateProjectV2Field.projectV2Field.options;
    },

    async listIssues() {
      const projectId = await findProjectId();
      const issues: BoardIssue[] = [];
      let cursor: string | null = null;
      do {
        const data: {
          node: {
            items: {
              pageInfo: { hasNextPage: boolean; endCursor: string | null };
              nodes: Array<ItemNode & { content: IssueContent | null }>;
            };
          };
        } = await request(
          `query($projectId: ID!, $cursor: String, $size: Int!) {
            node(id: $projectId) { ... on ProjectV2 { items(first: $size, after: $cursor) {
              pageInfo { hasNextPage endCursor }
              nodes { id ${RELEASE_VALUE} content { ... on Issue { number state stateReason closedAt repository { nameWithOwner } } } }
            } } }
          }`,
          { projectId, cursor, size: PAGE_SIZE },
        );
        for (const { id, fieldValueByName, content } of data.node.items.nodes) {
          if (content?.repository?.nameWithOwner !== repository) continue;
          const issue = toIssue(id, content, fieldValueByName);
          if (issue) issues.push(issue);
        }
        cursor = data.node.items.pageInfo.hasNextPage ? data.node.items.pageInfo.endCursor : null;
      } while (cursor);
      return issues;
    },

    async findIssue(number) {
      const projectId = await findProjectId();
      const data = await request<{
        repository: { issue: (IssueContent & { projectItems: { nodes: Array<ItemNode & { project: { id: string } }> } }) | null } | null;
      }>(
        `query($owner: String!, $name: String!, $number: Int!) {
          repository(owner: $owner, name: $name) { issue(number: $number) {
            number state stateReason closedAt
            projectItems(first: 20, includeArchived: false) { nodes { id project { id } ${RELEASE_VALUE} } }
          } }
        }`,
        { owner: repositoryOwner, name: repositoryName, number },
      );
      const issue = data.repository?.issue;
      if (!issue) throw new Error(`${repository} has no issue #${String(number)}.`);
      const item = issue.projectItems.nodes.find(({ project: itemProject }) => itemProject.id === projectId);
      return item ? toIssue(item.id, issue, item.fieldValueByName) : null;
    },

    async setRelease(itemId, fieldId, optionId) {
      await request(
        `mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
          updateProjectV2ItemFieldValue(input: { projectId: $projectId, itemId: $itemId, fieldId: $fieldId, value: { singleSelectOptionId: $optionId } }) {
            projectV2Item { id }
          }
        }`,
        { projectId: await findProjectId(), itemId, fieldId, optionId },
      );
    },

    async clearRelease(itemId, fieldId) {
      await request(
        `mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!) {
          clearProjectV2ItemFieldValue(input: { projectId: $projectId, itemId: $itemId, fieldId: $fieldId }) { projectV2Item { id } }
        }`,
        { projectId: await findProjectId(), itemId, fieldId },
      );
    },

    async listReleases(): Promise<PublishedRelease[]> {
      const releases: PublishedRelease[] = [];
      let cursor: string | null = null;
      do {
        const data: {
          repository: {
            releases: {
              pageInfo: { hasNextPage: boolean; endCursor: string | null };
              nodes: Array<{ tagName: string; isDraft: boolean; tagCommit: { committedDate: string } | null }>;
            };
          } | null;
        } = await request(
          `query($owner: String!, $name: String!, $cursor: String, $size: Int!) {
            repository(owner: $owner, name: $name) {
              releases(first: $size, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { tagName isDraft tagCommit { committedDate } } }
            }
          }`,
          { owner: repositoryOwner, name: repositoryName, cursor, size: PAGE_SIZE },
        );
        const page = data.repository?.releases;
        for (const { tagName, isDraft, tagCommit } of page?.nodes ?? []) {
          if (!isDraft && tagCommit) releases.push({ tag: tagName, releasedAt: tagCommit.committedDate });
        }
        cursor = page?.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
      } while (cursor);
      return releases;
    },
  };
}
