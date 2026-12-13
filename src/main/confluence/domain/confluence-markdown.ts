import TurndownService from 'turndown';
import turndownPluginGfm from 'turndown-plugin-gfm';

const CDATA_SECTION = /<!\[CDATA\[([\s\S]*?)\]\]>/g;

export function buildConfluenceMarkdownConverter(): (storageBody: string) => string {
  const converter = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  converter.use(turndownPluginGfm.gfm);
  converter.addRule('confluenceCodeBody', {
    filter: (node) => node.nodeName.toLowerCase() === 'ac:plain-text-body',
    replacement: (_content, node) => `\n\n\`\`\`\n${(node.textContent ?? '').trim()}\n\`\`\`\n\n`,
  });
  converter.addRule('confluenceMacroParameter', {
    filter: (node) => node.nodeName.toLowerCase() === 'ac:parameter',
    replacement: () => '',
  });
  return (storageBody) => converter.turndown(storageBody.replace(CDATA_SECTION, (_match, cdata: string) => escapeHtml(cdata)));
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
