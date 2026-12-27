import fs from 'node:fs/promises';
import type { Plugin } from 'vite';
import { compileTemplate } from 'vue/compiler-sfc';

const COMPONENT_QUERY = '?component';

// Imports `<file>.svg?component` as a Vue component that draws the file in the page. There, currentColor is the color of
// the text around the icon. The build, the tests of the window and the design-system explorer use it.
export function svgIconPlugin(): Plugin {
  return {
    name: 'devaim-svg-icon',
    // Before the plugin of Vite that gives the address of an SVG file.
    enforce: 'pre',
    async load(id) {
      if (!id.endsWith(`.svg${COMPONENT_QUERY}`)) return null;
      const filePath = id.slice(0, -COMPONENT_QUERY.length);
      return { code: compileIcon(await fs.readFile(filePath, 'utf8'), filePath), map: { mappings: '' } };
    },
  };
}

// The code of the component that draws an icon.
function compileIcon(svg: string, filePath: string): string {
  const source = findDrawing(svg);
  if (source === '') throw new Error(`devaim cannot draw ${filePath}: it holds no <svg>`);
  const { code, errors } = compileTemplate({ id: filePath, filename: filePath, source });
  if (errors.length > 0) throw new Error(`devaim cannot draw ${filePath}: ${errors.map(String).join(', ')}`);
  return `${code}\nexport default { render };\n`;
}

// The <svg> alone, as a Vue template. Drawing tools write an XML declaration and comments before it. Icon sets, such as
// Lucide, give it classes of their own, which could take the styles of the window.
function findDrawing(svg: string): string {
  const [drawing] = /<svg\b[\s\S]*/.exec(svg.replace(/<!--[\s\S]*?-->/g, '')) ?? [''];
  return drawing.replace(/^<svg\b[^>]*/, (tag) => tag.replace(/\sclass=(["'])[\s\S]*?\1/, ''));
}
