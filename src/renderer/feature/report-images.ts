import { resolveArticleLocalImages, resolveLocalImageUrl } from '#renderer/shared/local-images.ts';

const REPORT_IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp)$/i;

export function showReportImages(article: HTMLElement, worktreePath: string): void {
  resolveArticleLocalImages(article, `${worktreePath}/.devaim/reviews`, { extensionPattern: REPORT_IMAGE_EXTENSION });
}

export function resolveReportImageUrl(worktreePath: string, reference: string): string | null {
  return resolveLocalImageUrl(`${worktreePath}/.devaim/reviews`, reference, { extensionPattern: REPORT_IMAGE_EXTENSION });
}
