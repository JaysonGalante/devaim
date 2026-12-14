import { marked } from 'marked';

export const FUNCTIONAL_REVIEW_ID = 'functional-review';

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp)$/i;
const URL_SCHEME = /^[a-z][a-z\d+.-]*:/i;
const FORBIDDEN_CHARACTER = /[\u0000-\u001f\\]/;
const CODE = /^ {0,3}(`{3,}|~{3,}).*$[\s\S]*?(?:^ {0,3}\1[`~]*[^\S\n]*$|(?![\s\S]))|(`+)[^`\n]+?\2/gm;
const MARKDOWN_IMAGE = /(!\[[^\]\n]*\]\(\s*)(<[^>\n]+>|[^\s)]+)/g;
const HTML_IMAGE = /(<img\b[^>]*?\ssrc\s*=\s*)(["'])(.*?)\2/gi;

export function resolveReportImagePath(reference: string): string | null {
  const target = reference.replace(/^<(.*)>$/, '$1').replace(/[?#].*$/, '');
  if (!target || URL_SCHEME.test(target) || target.startsWith('/')) return null;
  const decodedTarget = decodePath(target);
  if (decodedTarget === null || FORBIDDEN_CHARACTER.test(decodedTarget)) return null;
  const segments: string[] = [];
  for (const segment of decodedTarget.split('/')) {
    if (segment === '..') {
      if (segments.length === 0) return null;
      segments.pop();
    } else if (segment !== '' && segment !== '.') {
      segments.push(segment);
    }
  }
  const imagePath = segments.join('/');
  return IMAGE_EXTENSION.test(imagePath) ? imagePath : null;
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

function decodePath(target: string): string | null {
  try {
    return decodeURIComponent(target);
  } catch {
    return null;
  }
}
