import { marked } from 'marked';

const CODE_BLOCK = /<pre><code(?: class="language-([\w+#-]+)")?>([\s\S]*?)<\/code><\/pre>/g;
const IMAGE = /<img([^>]*?)\s*\/?>/g;
const CHECKBOX = /<input([^>]*?)type="checkbox"([^>]*?)>/g;
const VOID_ELEMENT = /<(br|hr)>/g;
const HTML_ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };
const MIRROR_HEADER = /^# (.+)\n\nSource: \S+\n\n?/;

export function buildMirrorPage({ title, url, markdown }: { title: string; url: string; markdown: string }): string {
  return `# ${title}\n\nSource: ${url}\n\n${markdown}\n`;
}

export function parseMirrorPage(content: string): { title: string | null; markdown: string } {
  const match = content.match(MIRROR_HEADER);
  return match?.[1] ? { title: match[1].trim(), markdown: content.slice(match[0].length) } : { title: null, markdown: content };
}

export function convertMarkdownToStorage(markdown: string): string {
  return (marked.parse(markdown, { async: false, gfm: true }) as string)
    .replace(CODE_BLOCK, (_match, language: string | undefined, code: string) =>
      buildCodeMacro(language, decodeHtml(code).replace(/\n$/, '')),
    )
    .replace(IMAGE, (_match, attributes: string) => buildImage(attributes))
    .replace(CHECKBOX, (match) => (match.includes('checked') ? '☑' : '☐'))
    .replace(VOID_ELEMENT, '<$1 />')
    .trim();
}

function buildCodeMacro(language: string | undefined, code: string): string {
  const languageParameter = language ? `<ac:parameter ac:name="language">${language}</ac:parameter>` : '';
  const safeCode = code.replaceAll(']]>', ']]]]><![CDATA[>');
  return `<ac:structured-macro ac:name="code">${languageParameter}<ac:plain-text-body><![CDATA[${safeCode}]]></ac:plain-text-body></ac:structured-macro>`;
}

const LOCAL_CONFLUENCE_MEDIA = /^\.\.\/media\/\d+\/([^/?#]+)$/;

function buildImage(attributes: string): string {
  const source = attributes.match(/src="([^"]*)"/)?.[1];
  if (!source) return '';
  const localMatch = LOCAL_CONFLUENCE_MEDIA.exec(source);
  if (localMatch?.[1]) {
    const fileName = decodeAttachmentName(decodeHtml(localMatch[1]));
    return `<ac:image><ri:attachment ri:filename="${escapeXmlAttribute(fileName)}" /></ac:image>`;
  }
  return `<ac:image><ri:url ri:value="${source}" /></ac:image>`;
}

function decodeAttachmentName(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function escapeXmlAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function decodeHtml(value: string): string {
  return value.replace(/&(lt|gt|quot|#39|amp);/g, (entity) => HTML_ENTITIES[entity] ?? entity);
}
