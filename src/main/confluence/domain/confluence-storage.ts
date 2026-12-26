import { marked } from 'marked';
import { decodeMarkup } from './markup.ts';
import { buildAttachmentFileName, findPageImage } from './page-image.ts';
import { type StorageImage, buildStorageImage, changeStorageImage, createStorageImage, listStorageImages } from './storage-image.ts';

const CODE_BLOCK = /<pre><code(?: class="language-([\w+#-]+)")?>([\s\S]*?)<\/code><\/pre>/g;
const IMAGE = /<img\b((?:"[^"]*"|'[^']*'|[^>"'])*?)\s*\/?>/gi;
const ATTRIBUTE = /([^\s=/"'>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g;
const CHECKBOX = /<input([^>]*?)type="checkbox"([^>]*?)>/g;
const VOID_ELEMENT = /<(br|hr)>/g;
const IMAGE_PARAGRAPH = /<p>(<ac:image\b(?:(?!<\/ac:image>)[\s\S])*<\/ac:image>)<\/p>/g;
// What Confluence has and Markdown does not, but the images.
const LOSSY_ELEMENT = /<ac:(?:structured-macro(?![^>]*ac:name="code")|link|task-list|emoticon|layout)\b/g;
// The editor writes the size that the user gives to an image after its text: ![The flow|0.50](flow.png), or ![0.50](flow.png).
const IMAGE_SIZE = /(?:^|\|)\d+\.\d+$/;
const MIRROR_HEADER = /^# (.+)\n\nSource: \S+\n\n?/;

export function buildMirrorPage({ title, url, markdown }: { title: string; url: string; markdown: string }): string {
  return `# ${title}\n\nSource: ${url}\n\n${markdown}\n`;
}

export function parseMirrorPage(content: string): { title: string | null; markdown: string } {
  const match = content.match(MIRROR_HEADER);
  return match?.[1] ? { title: match[1].trim(), markdown: content.slice(match[0].length) } : { title: null, markdown: content };
}

// The page that a push replaces.
export interface ReplacedPage {
  // What Confluence holds.
  remoteBody: string;
  // The images of the copy, by the name of their file. A copy made before devaim kept them does not have the captions either.
  imageHashes?: Record<string, string>;
}

// The body of the page to push. An image that is still in the text keeps what Markdown cannot say, such as its size.
export function convertMarkdownToStorage(markdown: string, replacedPage: ReplacedPage = { remoteBody: '' }): string {
  const convertImage = createImageConverter(replacedPage);
  return (
    renderMarkdown(markdown)
      .replace(IMAGE, (_match, attributes: string) => convertImage(attributes))
      .replace(IMAGE_PARAGRAPH, '$1')
      .replace(CHECKBOX, (match) => (match.includes('checked') ? '☑' : '☐'))
      .replace(VOID_ELEMENT, '<$1 />')
      // Last: the code of a block can hold the markup of an image.
      .replace(CODE_BLOCK, (_match, language: string | undefined, code: string) =>
        buildCodeMacro(language, decodeMarkup(code).replace(/\n$/, '')),
      )
      .trim()
  );
}

// The source of each image that a page shows, once.
export function listImageSources(markdown: string): string[] {
  const sources = [...renderMarkdown(markdown).matchAll(IMAGE)].map(([, attributes = '']) => readAttribute(attributes, 'src'));
  return [...new Set(sources)].filter(Boolean);
}

// How many elements of a page its copy lacks, given whether the copy holds the attachment of an image.
export function countLostElements(storageBody: string, isCopied: (attachmentName: string) => boolean): number {
  const lostImages = listStorageImages(storageBody).filter(({ attachmentName, url }) =>
    attachmentName === null ? url === null : !isCopied(attachmentName),
  );
  return (storageBody.match(LOSSY_ELEMENT)?.length ?? 0) + lostImages.length;
}

function renderMarkdown(markdown: string): string {
  return marked.parse(markdown, { async: false, gfm: true }) as string;
}

function buildCodeMacro(language: string | undefined, code: string): string {
  const languageParameter = language ? `<ac:parameter ac:name="language">${language}</ac:parameter>` : '';
  const safeCode = code.replaceAll(']]>', ']]]]><![CDATA[>');
  return `<ac:structured-macro ac:name="code">${languageParameter}<ac:plain-text-body><![CDATA[${safeCode}]]></ac:plain-text-body></ac:structured-macro>`;
}

// Gives the markup of each image of a page, in turn. A page can show an image twice, with two sizes: each remote image serves
// once.
function createImageConverter({ remoteBody, imageHashes }: ReplacedPage): (htmlAttributes: string) => string {
  const unusedImages = listStorageImages(remoteBody);
  return (htmlAttributes) => {
    const source = readAttribute(htmlAttributes, 'src');
    if (!source) return '';
    const index = findImageIndex(unusedImages, source, imageHashes);
    const [remoteImage] = index === -1 ? [] : unusedImages.splice(index, 1);
    const image = remoteImage ?? createStorageImage(readSource(source));
    const alt = readAttribute(htmlAttributes, 'alt').replace(IMAGE_SIZE, '');
    const caption = readAttribute(htmlAttributes, 'title') || (imageHashes ? '' : image.caption);
    return buildStorageImage(changeStorageImage(image, { alt, caption }));
  };
}

function readSource(source: string): Pick<StorageImage, 'attachmentName' | 'url'> {
  const pageImage = findPageImage(source);
  return pageImage ? { attachmentName: pageImage.fileName, url: null } : { attachmentName: null, url: source };
}

// The page can name an attachment in another case. An image that has a copy of its own is another image.
function findImageIndex(images: StorageImage[], source: string, imageHashes: Record<string, string> = {}): number {
  const { attachmentName: fileName } = readSource(source);
  if (fileName === null) return images.findIndex((image) => isWebImage(image, source));
  const names = images.map(({ attachmentName }) => attachmentName && buildAttachmentFileName(attachmentName));
  const index = names.indexOf(fileName);
  if (index !== -1) return index;
  return names.findIndex((name) => name?.toLowerCase() === fileName.toLowerCase() && !Object.hasOwn(imageHashes, name));
}

// Whether an image of Confluence is the one of the web at this source of the Markdown, which marked encodes.
export function isWebImage({ url }: StorageImage, source: string): boolean {
  return url !== null && (url === source || encodeURI(url).replaceAll('%25', '%') === source);
}

// Reads the attributes in turn: the text of one can hold the name of another.
function readAttribute(htmlAttributes: string, name: 'src' | 'alt' | 'title'): string {
  const attribute = [...htmlAttributes.matchAll(ATTRIBUTE)].find(([, key]) => key?.toLowerCase() === name);
  return decodeMarkup((attribute?.[2] ?? '').replace(/^(["'])([\s\S]*)\1$/, '$2'));
}
