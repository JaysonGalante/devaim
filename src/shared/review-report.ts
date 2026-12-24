import { marked } from 'marked';
import { resolveLocalImagePath, resolveLocalImageUrl } from './local-media.ts';

export const FUNCTIONAL_REVIEW_ID = 'functional-review';

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp)$/i;
const CODE = /^ {0,3}(`{3,}|~{3,}).*$[\s\S]*?(?:^ {0,3}\1[`~]*[^\S\n]*$|(?![\s\S]))|(`+)[^`\n]+?\2/gm;
const MARKDOWN_IMAGE = /(!\[[^\]\n]*\]\(\s*)(<[^>\n]+>|[^\s)]+)/g;
const HTML_IMAGE = /(<img\b[^>]*?\ssrc\s*=\s*)(["'])(.*?)\2/gi;

export function resolveReportImagePath(reference: string): string | null {
  return resolveLocalImagePath(reference, { extensionPattern: IMAGE_EXTENSION });
}

// The address that the window loads an image of a report from, given its source in the report. Null refuses an image that
// GitHub would not show either: devaim uploads those of the folder of the reviews only.
export function resolveReportImageUrl(worktreePath: string, reference: string): string | null {
  return resolveLocalImageUrl(`${worktreePath}/.devaim/reviews`, reference, { extensionPattern: IMAGE_EXTENSION });
}

export function listReportImagePaths(markdown: string): string[] {
  const imagePaths = new Set<string>();
  mapImageReferences(markdown, (reference) => {
    const imagePath = resolveReportImagePath(reference);
    if (imagePath) imagePaths.add(imagePath);
    return reference;
  });
  return [...imagePaths];
}

export function replaceReportImageLinks(markdown: string, urlsByImagePath: ReadonlyMap<string, string>): string {
  return mapImageReferences(markdown, (reference) => {
    const imagePath = resolveReportImagePath(reference);
    return (imagePath && urlsByImagePath.get(imagePath)) || reference;
  });
}

function mapImageReferences(markdown: string, mapReference: (reference: string) => string): string {
  return marked
    .lexer(markdown, { gfm: true })
    .map((block) => (block.type === 'code' ? block.raw : mapImageReferencesOutsideCode(block.raw, mapReference)))
    .join('');
}

function mapImageReferencesOutsideCode(text: string, mapReference: (reference: string) => string): string {
  const mapText = (part: string) =>
    part
      .replace(MARKDOWN_IMAGE, (_image, start: string, reference: string) => `${start}${mapReference(reference)}`)
      .replace(
        HTML_IMAGE,
        (_image, start: string, quote: string, reference: string) => `${start}${quote}${mapReference(reference)}${quote}`,
      );
  let mappedText = '';
  let textStart = 0;
  for (const code of text.matchAll(CODE)) {
    mappedText += mapText(text.slice(textStart, code.index)) + code[0];
    textStart = code.index + code[0].length;
  }
  return mappedText + mapText(text.slice(textStart));
}
