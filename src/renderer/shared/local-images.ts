import { type ResolveLocalImageOptions, resolveLocalImagePath } from '#shared/local-media.ts';

const REMOTE_IMAGE = /^(?:https?|data):/i;

export function resolveArticleLocalImages(article: HTMLElement, rootDirectory: string, options?: ResolveLocalImageOptions): void {
  for (const image of article.querySelectorAll('img')) {
    const url = resolveLocalImageUrl(rootDirectory, image.getAttribute('src') ?? '', options);
    if (url) image.src = url;
    else image.removeAttribute('src');
  }
}

export function resolveLocalImageUrl(rootDirectory: string, reference: string, options?: ResolveLocalImageOptions): string | null {
  if (REMOTE_IMAGE.test(reference)) return reference;
  const imagePath = resolveLocalImagePath(reference, options);
  return imagePath ? buildFileUrl(`${rootDirectory.replace(/\/+$/, '')}/${imagePath}`) : null;
}

function buildFileUrl(filePath: string): string {
  return `file://${filePath.split('/').map(encodeURIComponent).join('/')}`;
}
