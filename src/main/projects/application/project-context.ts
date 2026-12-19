import type { DownloadedImage, GithubIssueGateway, TrelloCardGateway } from '#main/issues/application/ports.ts';
import {
  type IssueImage,
  buildIssueMarkdown,
  collectIssueImages,
  createIssueMediaNamer,
  localizeIssueMedia,
} from '#main/issues/domain/issue-markdown.ts';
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
  github?: Pick<GithubIssueGateway, 'downloadImage'>;
}

type MediaDependencies = Pick<ContextDependencies, 'devaimFiles' | 'trello' | 'github'>;

export async function writeProjectContext(dependencies: ContextDependencies, project: Project, issue: Issue): Promise<void> {
  await writeIssueContext(dependencies, project, issue);
  writeProjectBrief(dependencies, project);
  if (project.type === 'bug' && dependencies.devaimFiles.read(project, 'investigation.md') === null) {
    dependencies.devaimFiles.write(project, 'investigation.md', buildInvestigationTemplate(project));
  }
}

export async function writeIssueContext(dependencies: MediaDependencies, project: Project, issue: Issue): Promise<void> {
  dependencies.devaimFiles.deleteDirectory(project, ISSUE_MEDIA_DIR);
  const localizedIssue = await downloadIssueMedia(dependencies, project, issue);
  dependencies.devaimFiles.write(project, 'issue.md', buildIssueMarkdown(localizedIssue));
}

export function writeProjectBrief(dependencies: ContextDependencies, project: Project): void {
  const skills = findProjectSkills(dependencies, project, 'brief').map(({ skill, skillPath }) => ({ name: skill.name, skillPath }));
  dependencies.devaimFiles.write(project, 'brief.md', buildProjectBrief(project, { skills }));
}

async function downloadIssueMedia({ devaimFiles, trello, github }: MediaDependencies, project: Project, issue: Issue): Promise<Issue> {
  const download = findImageDownloader(issue, { trello, github });
  if (!download) return issue;
  const images = collectIssueImages(issue);
  if (images.length === 0) return issue;
  const nameImage = createIssueMediaNamer();
  const localPathsByUrl = new Map<string, string>();
  for (const image of images) {
    try {
      const { content, mimeType } = await download(image);
      const { fileName, relativePath } = nameImage({ ...image, mimeType: mimeType || image.mimeType });
      devaimFiles.writeBinary(project, `${ISSUE_MEDIA_DIR}/${fileName}`, content);
      localPathsByUrl.set(image.url, relativePath);
    } catch {
      // Keep writing issue.md even when an image fails to download: it keeps its remote link.
    }
  }
  return localizeIssueMedia(issue, localPathsByUrl);
}

function findImageDownloader(
  issue: Issue,
  { trello, github }: Pick<MediaDependencies, 'trello' | 'github'>,
): ((image: IssueImage) => Promise<DownloadedImage>) | null {
  const downloadAttachment = trello?.downloadAttachment?.bind(trello);
  const downloadImage = github?.downloadImage?.bind(github);
  if (issue.source === 'trello' && downloadAttachment) return async ({ url }) => ({ content: await downloadAttachment(url), mimeType: '' });
  if (issue.source === 'github' && downloadImage) return ({ url }) => downloadImage(url);
  return null;
}
