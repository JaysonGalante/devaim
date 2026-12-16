import type { TrelloCardGateway } from '#main/issues/application/ports.ts';
import { buildIssueMarkdown, collectTrelloImageDownloads, localizeIssueMedia } from '#main/issues/domain/issue-markdown.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import { type SkillFinderDependencies, findProjectSkills } from '#main/skills/application/find-core-skills.ts';
import type { Issue, Project } from '#shared/contract';
import { buildInvestigationTemplate, buildProjectBrief } from '../domain/project-brief.ts';
import type { DevaimFileStore } from './ports.ts';

const ISSUE_MEDIA_DIR = 'issue-media';

interface ContextDependencies extends SkillFinderDependencies {
  devaimFiles: DevaimFileStore;
  system: SystemGateway;
  trello?: Pick<TrelloCardGateway, 'downloadAttachment'>;
}

export async function writeProjectContext(dependencies: ContextDependencies, project: Project, issue: Issue): Promise<void> {
  await writeIssueContext(dependencies, project, issue);
  writeProjectBrief(dependencies, project);
  if (project.type === 'bug' && dependencies.devaimFiles.read(project, 'investigation.md') === null) {
    dependencies.devaimFiles.write(project, 'investigation.md', buildInvestigationTemplate(project));
  }
}

export async function writeIssueContext(
  { devaimFiles, trello }: Pick<ContextDependencies, 'devaimFiles' | 'trello'>,
  project: Project,
  issue: Issue,
): Promise<void> {
  devaimFiles.deleteDirectory(project, ISSUE_MEDIA_DIR);
  const localizedIssue = await downloadIssueMedia({ devaimFiles, trello }, project, issue);
  devaimFiles.write(project, 'issue.md', buildIssueMarkdown(localizedIssue));
}

export function writeProjectBrief(dependencies: ContextDependencies, project: Project): void {
  const skills = findProjectSkills(dependencies, project, 'brief').map(({ skill, skillPath }) => ({ name: skill.name, skillPath }));
  dependencies.devaimFiles.write(project, 'brief.md', buildProjectBrief(project, { skills }));
}

async function downloadIssueMedia(
  { devaimFiles, trello }: Pick<ContextDependencies, 'devaimFiles' | 'trello'>,
  project: Project,
  issue: Issue,
): Promise<Issue> {
  if (!trello?.downloadAttachment) return issue;
  const downloads = collectTrelloImageDownloads(issue);
  if (downloads.length === 0) return issue;
  const localPathsByUrl = new Map<string, string>();
  for (const item of downloads) {
    try {
      const content = await trello.downloadAttachment(item.url);
      devaimFiles.writeBinary(project, `${ISSUE_MEDIA_DIR}/${item.fileName}`, content);
      localPathsByUrl.set(item.url, item.relativePath);
    } catch {
      // Keep writing issue.md even when an attachment fails to download.
    }
  }
  return localizeIssueMedia(issue, localPathsByUrl);
}
