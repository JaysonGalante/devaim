import crypto from 'node:crypto';
import type { DevaimFileStore, ProjectRepository } from '#main/projects/application/ports.ts';
import type { Project, PublishedComment, ReviewPublication } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { listReportImagePaths, replaceReportImageLinks } from '#shared/review-report.ts';
import {
  type IssueTarget,
  PUBLISHED_COMMENT_FILE,
  REPORT_FILE,
  REVIEWS_BRANCH,
  buildImageCommitMessage,
  buildIssueTarget,
  buildRawImageUrl,
  buildRemoteImagePath,
  listUnpublishableImages,
  parsePublishedComment,
} from '../domain/review-publication.ts';
import type { GithubPublisher, ReportImageFiles } from './ports.ts';

export interface ReviewPublishingDependencies {
  projects: ProjectRepository;
  devaimFiles: DevaimFileStore;
  reportImages: ReportImageFiles;
  githubPublisher: GithubPublisher;
  now(): Date;
}

interface ReportImage {
  imagePath: string;
  content: Buffer;
  remotePath: string;
  url: string;
}

export function fetchFunctionalReviewPublication(dependencies: ReviewPublishingDependencies, project: Project): ReviewPublication | null {
  const target = buildIssueTarget(project);
  if (!target) return null;
  const report = dependencies.devaimFiles.read(project, REPORT_FILE) ?? '';
  return {
    ...target,
    branch: REVIEWS_BRANCH,
    imageCount: listReportImagePaths(report).length,
    comment: fetchPublishedComment(dependencies, project, target),
  };
}

export async function publishFunctionalReview(dependencies: ReviewPublishingDependencies, projectId: string): Promise<PublishedComment> {
  const project = dependencies.projects.fetch(projectId);
  const target = buildIssueTarget(project);
  if (!target) throw new UserFacingError('Only a project made from a GitHub issue can publish its review.');
  const report = dependencies.devaimFiles.read(project, REPORT_FILE);
  if (report === null) throw new UserFacingError('No report yet. Run the review first.');
  if (!dependencies.githubPublisher.isInstalled()) {
    throw new UserFacingError('Publishing needs the GitHub CLI, signed in. See Settings → Accounts.');
  }
  const images = readReportImages(dependencies, project, report, target);
  const body = replaceReportImageLinks(report, new Map(images.map(({ imagePath, url }) => [imagePath, url])));
  assertImagesShowOnGithub(body);
  await uploadReportImages(dependencies, target, images);
  const comment = await postReport(dependencies, target, {
    body,
    previousComment: fetchPublishedComment(dependencies, project, target),
  });
  if (!comment) {
    dependencies.devaimFiles.delete(project, PUBLISHED_COMMENT_FILE);
    throw new UserFacingError('The comment on {issue} no longer exists. Publish again to post a new one.', {
      issue: `${target.repo}#${target.issueNumber}`,
    });
  }
  dependencies.devaimFiles.write(project, PUBLISHED_COMMENT_FILE, `${JSON.stringify(comment, null, 2)}\n`);
  return comment;
}

function fetchPublishedComment(
  { devaimFiles }: ReviewPublishingDependencies,
  project: Project,
  target: IssueTarget,
): PublishedComment | null {
  return parsePublishedComment(devaimFiles.read(project, PUBLISHED_COMMENT_FILE), target);
}

function readReportImages(
  { reportImages }: ReviewPublishingDependencies,
  project: Project,
  report: string,
  { repo, issueNumber }: IssueTarget,
): ReportImage[] {
  return listReportImagePaths(report).map((imagePath) => {
    const content = reportImages.read(project, imagePath);
    if (!content) throw new UserFacingError('The report shows {file}, which is not in .devaim/reviews/.', { file: imagePath });
    const contentHash = crypto.createHash('sha256').update(content).digest('hex');
    const remotePath = buildRemoteImagePath({ issueNumber, imagePath, contentHash });
    return { imagePath, content, remotePath, url: buildRawImageUrl(repo, remotePath) };
  });
}

function assertImagesShowOnGithub(body: string): void {
  const [unpublishableImage] = listUnpublishableImages(body);
  if (unpublishableImage === undefined) return;
  throw new UserFacingError('The report shows {image}, which GitHub cannot show. Save it in .devaim/reviews/ or link it from the web.', {
    image: unpublishableImage,
  });
}

async function uploadReportImages(
  { githubPublisher }: ReviewPublishingDependencies,
  { repo, issueNumber }: IssueTarget,
  images: ReportImage[],
): Promise<void> {
  if (images.length === 0) return;
  await explainFailure(
    () => githubPublisher.ensureBranch({ repo, branch: REVIEWS_BRANCH }),
    (error) =>
      new UserFacingError('Could not prepare the branch {branch} of {repo}, so nothing was posted: {error}', {
        branch: REVIEWS_BRANCH,
        repo,
        error,
      }),
  );
  for (const { imagePath, content, remotePath } of images) {
    await explainFailure(
      async () => {
        if (await githubPublisher.hasFile({ repo, branch: REVIEWS_BRANCH, path: remotePath })) return;
        const message = buildImageCommitMessage({ issueNumber, imagePath });
        await githubPublisher.uploadFile({ repo, branch: REVIEWS_BRANCH, path: remotePath, content, message });
      },
      (error) => new UserFacingError('Could not upload the screenshot {file}, so nothing was posted: {error}', { file: imagePath, error }),
    );
  }
}

async function postReport(
  { githubPublisher, now }: ReviewPublishingDependencies,
  { repo, issueNumber }: IssueTarget,
  { body, previousComment }: { body: string; previousComment: PublishedComment | null },
): Promise<PublishedComment | null> {
  const issue = `${repo}#${issueNumber}`;
  if (previousComment) {
    const answer = await explainFailure(
      () => githubPublisher.updateIssueComment({ repo, commentId: previousComment.id, body }),
      (error) => new UserFacingError('Could not update the comment on {issue}: {error}', { issue, error }),
    );
    return answer === 'updated' ? { ...previousComment, publishedAt: now().toISOString() } : null;
  }
  const comment = await explainFailure(
    () => githubPublisher.createIssueComment({ repo, issueNumber, body }),
    (error) => new UserFacingError('Could not post the comment on {issue}: {error}', { issue, error }),
  );
  return { ...comment, publishedAt: now().toISOString() };
}

async function explainFailure<Result>(action: () => Promise<Result>, explain: (error: string) => UserFacingError): Promise<Result> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof UserFacingError) throw error;
    throw explain(error instanceof Error ? error.message : String(error));
  }
}
