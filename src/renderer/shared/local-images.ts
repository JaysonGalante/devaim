import { type ResolveLocalImageOptions, resolveLocalImageUrl } from '#shared/local-media.ts';

export function resolveArticleLocalImages(article: HTMLElement, rootDirectory: string, options?: ResolveLocalImageOptions): void {
  for (const image of article.querySelectorAll('img')) {
    const url = resolveLocalImageUrl(rootDirectory, image.getAttribute('src') ?? '', options);
    if (url) image.src = url;
    else image.removeAttribute('src');
  }
}
