import TurndownService from 'turndown';
import turndownPluginGfm from 'turndown-plugin-gfm';
import { escapeAttribute, escapeMarkup } from './markup.ts';
import { type StorageImage, describeStorageImage, replaceStorageImages } from './storage-image.ts';

const CDATA_SECTION = /<!\[CDATA\[([\s\S]*?)\]\]>/g;
// The parser would put what follows it in this paragraph.
const EMPTY_PARAGRAPH = /<p\s*\/>/g;
// Where an image is part of a text. Anywhere else, it stands on its own.
const TEXT_ELEMENT = /^(?:p|li|td|th|h[1-6]|a|span|strong|b|em|i|u|ac:task-body)$/i;

interface TableRowData {
  cells: string[];
  isHeader: boolean;
}

export interface ConfluenceMarkdownOptions {
  resolveAttachment?: (fileName: string) => string | null;
}

export function buildConfluenceMarkdownConverter(): (storageBody: string, options?: ConfluenceMarkdownOptions) => string {
  const converter = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  converter.use(turndownPluginGfm.gfm);

  converter.addRule('confluenceTableParts', {
    filter: ['colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'],
    replacement: () => '',
  });

  converter.addRule('confluenceTable', {
    filter: (node) => node.nodeName.toLowerCase() === 'table',
    replacement: (_content, node) => convertTable(node as unknown as Element, converter),
  });

  converter.addRule('confluenceCodeMacro', {
    filter: (node) =>
      node.nodeName.toLowerCase() === 'ac:structured-macro' && (node as unknown as Element).getAttribute('ac:name') === 'code',
    replacement: (_content, node) => {
      const element = node as unknown as Element;
      const language = findMacroParameter(element, 'language');
      const body = findChildByTag(element, 'ac:plain-text-body')?.textContent ?? '';
      return `\n\n\`\`\`${language}\n${body.trim()}\n\`\`\`\n\n`;
    },
  });

  converter.addRule('confluenceStatusMacro', {
    filter: (node) =>
      node.nodeName.toLowerCase() === 'ac:structured-macro' && (node as unknown as Element).getAttribute('ac:name') === 'status',
    replacement: (_content, node) => {
      const title = findMacroParameter(node as unknown as Element, 'title');
      return title ? `\`${title}\`` : '';
    },
  });

  converter.addRule('confluenceTaskList', {
    filter: (node) => node.nodeName.toLowerCase() === 'ac:task-list',
    replacement: (content) => `\n\n${content.trim()}\n\n`,
  });

  converter.addRule('confluenceTask', {
    filter: (node) => node.nodeName.toLowerCase() === 'ac:task',
    replacement: (_content, node) => {
      const element = node as unknown as Element;
      const isComplete = (findChildByTag(element, 'ac:task-status')?.textContent ?? '').trim().toLowerCase() === 'complete';
      const bodyElement = findChildByTag(element, 'ac:task-body');
      const body = bodyElement
        ? converter
            .turndown(bodyElement as HTMLElement)
            .replace(/\n+/g, ' ')
            .trim()
        : '';
      return `- [${isComplete ? 'x' : ' '}] ${body}\n`;
    },
  });

  converter.addRule('confluenceCodeBody', {
    filter: (node) => node.nodeName.toLowerCase() === 'ac:plain-text-body',
    replacement: (_content, node) => `\n\n\`\`\`\n${(node.textContent ?? '').trim()}\n\`\`\`\n\n`,
  });

  converter.addRule('confluenceMacroParameter', {
    filter: (node) => node.nodeName.toLowerCase() === 'ac:parameter',
    replacement: () => '',
  });

  converter.addRule('confluenceBlockImage', {
    filter: (node) => node.nodeName === 'IMG' && !isInText(node),
    replacement: (_content, node) => `\n\n${converter.turndown(`<p>${node.outerHTML}</p>`)}\n\n`,
  });

  return (storageBody, options = {}) => {
    const html = storageBody.replace(CDATA_SECTION, (_match, cdata: string) => escapeMarkup(cdata)).replace(EMPTY_PARAGRAPH, '');
    return converter.turndown(replaceStorageImages(html, (image) => buildHtmlImage(image, options)));
  };
}

// The parser puts what follows an empty element of Confluence in it, such as an emoji: the text can be any ancestor.
function isInText(node: Node): boolean {
  const parent = node.parentNode;
  return parent !== null && (TEXT_ELEMENT.test(parent.nodeName) || isInText(parent));
}

// An image that devaim could not copy leaves the page. Turndown escapes the quotes of a title, and not its backslashes.
function buildHtmlImage(image: StorageImage, { resolveAttachment }: ConfluenceMarkdownOptions): string {
  const source = image.attachmentName === null ? image.url : resolveAttachment?.(image.attachmentName);
  if (!source) return '';
  const title = image.caption && ` title="${escapeAttribute(image.caption.replaceAll('\\', '\\\\'))}"`;
  return `<img src="${escapeAttribute(source)}" alt="${escapeAttribute(describeStorageImage(image))}"${title} />`;
}

function convertTable(table: Element, converter: TurndownService): string {
  const rows = extractTableRows(table, converter);
  if (rows.length === 0) return '';
  const columnCount = Math.max(...rows.map((row) => row.cells.length));
  if (columnCount === 0) return '';
  const normalizedRows = rows.map((row) => ({
    ...row,
    cells: [...row.cells, ...Array<string>(columnCount - row.cells.length).fill('')],
  }));
  const firstRow = normalizedRows[0];
  const hasHeaderRow = Boolean(firstRow?.isHeader);
  const header = hasHeaderRow && firstRow ? firstRow.cells : Array<string>(columnCount).fill('');
  const bodyRows = hasHeaderRow ? normalizedRows.slice(1) : normalizedRows;
  const formatRow = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const separator = `| ${Array<string>(columnCount).fill('---').join(' | ')} |`;
  return `\n\n${[formatRow(header), separator, ...bodyRows.map((row) => formatRow(row.cells))].join('\n')}\n\n`;
}

function extractTableRows(table: Element, converter: TurndownService): TableRowData[] {
  const rowElements: Array<{ tr: Element; inThead: boolean }> = [];
  for (const child of childElements(table)) {
    const tag = child.nodeName.toLowerCase();
    if (tag === 'tr') {
      rowElements.push({ tr: child, inThead: false });
    } else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
      for (const sectionChild of childElements(child)) {
        if (sectionChild.nodeName.toLowerCase() === 'tr') rowElements.push({ tr: sectionChild, inThead: tag === 'thead' });
      }
    }
  }
  const rows: TableRowData[] = [];
  for (const { tr, inThead } of rowElements) {
    const cellElements = childElements(tr).filter((child) => {
      const tag = child.nodeName.toLowerCase();
      return tag === 'th' || tag === 'td';
    });
    if (cellElements.length === 0) continue;
    const isHeader = inThead || cellElements.every((cell) => cell.nodeName.toLowerCase() === 'th');
    const cells: string[] = [];
    for (const cell of cellElements) {
      const content = formatTableCell(converter.turndown(cell as HTMLElement));
      const isRowHeaderCell = !isHeader && cell.nodeName.toLowerCase() === 'th' && content !== '' && !/^\*\*.*\*\*$/.test(content);
      cells.push(isRowHeaderCell ? `**${content}**` : content);
      const colspan = Math.max(1, Number.parseInt(cell.getAttribute('colspan') ?? '1', 10) || 1);
      for (let extra = 1; extra < colspan; extra += 1) cells.push('');
    }
    rows.push({ cells, isHeader });
  }
  return rows;
}

function formatTableCell(markdown: string): string {
  return markdown.trim().replace(/\r\n/g, '\n').replace(/\n+/g, '<br>').replace(/\|/g, '\\|');
}

function childElements(parent: Element): Element[] {
  const elements: Element[] = [];
  for (let index = 0; index < parent.childNodes.length; index += 1) {
    const child = parent.childNodes[index];
    if (child && child.nodeType === 1) elements.push(child as Element);
  }
  return elements;
}

function findChildByTag(parent: Element, tagName: string): Element | null {
  const target = tagName.toLowerCase();
  return childElements(parent).find((child) => child.nodeName.toLowerCase() === target) ?? null;
}

function findMacroParameter(macro: Element, name: string): string {
  for (const child of childElements(macro)) {
    if (child.nodeName.toLowerCase() === 'ac:parameter' && child.getAttribute('ac:name') === name) {
      return (child.textContent ?? '').trim();
    }
  }
  return '';
}
