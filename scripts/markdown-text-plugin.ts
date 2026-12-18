import type { Plugin } from 'vite';

// Imports a Markdown file as its text, as the window imports the help pages: the build and the tests of the window
// both use it.
export function markdownTextPlugin(): Plugin {
  return {
    name: 'devaim-markdown-text',
    transform(code, id) {
      if (/[?&](?:raw|url|inline)\b/.test(id)) return null;
      const filePath = id.split('?')[0] ?? '';
      if (!filePath.endsWith('.md')) return null;
      return { code: `export default ${JSON.stringify(code)};`, map: { mappings: '' } };
    },
  };
}
