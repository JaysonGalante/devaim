import { resolveReportImagePath } from '#shared/review-report.ts';

const REMOTE_IMAGE = /^(?:https?|data):/i;

export function showReportImages(article: HTMLElement, worktreePath: string): void {
  for (const image of article.querySelectorAll('img')) {
    const url = resolveReportImageUrl(worktreePath, image.getAttribute('src') ?? '');
    if (url) image.src = url;
    else image.removeAttribute('src');
  }
}

export function resolveReportImageUrl(worktreePath: string, reference: string): string | null {
  if (REMOTE_IMAGE.test(reference)) return reference;
  const imagePath = resolveReportImagePath(reference);
  return imagePath ? buildFileUrl(`${worktreePath}/.devaim/reviews/${imagePath}`) : null;
}

function buildFileUrl(filePath: string): string {
  return `file://${filePath.split('/').map(encodeURIComponent).join('/')}`;
}
