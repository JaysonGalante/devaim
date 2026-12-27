import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { build } from 'vite';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { svgIconPlugin } from './svg-icon-plugin.ts';

const LINE = 'M4 4l8 8';
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="${LINE}" stroke="currentColor" /></svg>`;

describe('the plugin of the icons', () => {
  it('draws an SVG file imported as a component, and still gives the address of one imported without the query', async () => {
    const component = await bundle({ svg: ICON, specifier: './icon.svg?component' });
    const address = await bundle({ svg: ICON, specifier: './icon.svg' });

    assert.deepEqual({ isDrawn: drawsLine(component), hasAddress: hasAddress(component) }, { isDrawn: true, hasAddress: false });
    assert.deepEqual({ isDrawn: drawsLine(address), hasAddress: hasAddress(address) }, { isDrawn: false, hasAddress: true });
  });

  it('leaves out what a drawing tool writes around the drawing', async () => {
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- A drawing tool, not an <svg> -->\n${ICON}\n`;

    const component = await bundle({ svg, specifier: './icon.svg?component' });

    assert.deepEqual(
      { isDrawn: drawsLine(component), hasComment: component.includes('A drawing tool') },
      { isDrawn: true, hasComment: false },
    );
  });

  it('leaves out the classes that an icon set gives to the drawing', async () => {
    const svg = ICON.replace('<svg ', '<svg\n  class="icon icon-tabler"\n  ');

    const component = await bundle({ svg, specifier: './icon.svg?component' });

    assert.deepEqual(
      { isDrawn: drawsLine(component), hasGrid: component.includes('0 0 16 16'), hasClass: component.includes('tabler') },
      { isDrawn: true, hasGrid: true, hasClass: false },
    );
  });

  itParam(
    'names the file that it cannot draw: ${value.reason}',
    [
      { svg: ICON.replace('</svg>', ''), reason: 'missing end tag' },
      { svg: '', reason: 'it holds no <svg>' },
    ],
    async ({ svg, reason }) => {
      const act = () => bundle({ svg, specifier: './icon.svg?component' });

      await assert.rejects(act, new RegExp(`devaim cannot draw \\S+icon\\.svg: .*${reason}`, 'i'));
    },
  );
});

// The code that Vite makes of a file that imports the icon.
async function bundle({ svg, specifier }: { svg: string; specifier: string }): Promise<string> {
  const root = createTemporaryDirectory();
  const entry = path.join(root, 'entry.ts');
  fs.writeFileSync(path.join(root, 'icon.svg'), svg);
  fs.writeFileSync(entry, `export { default } from '${specifier}';\n`);
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [svgIconPlugin()],
    build: { write: false, lib: { entry, formats: ['es'] }, rolldownOptions: { external: ['vue'] } },
  });
  return [result]
    .flat()
    .flatMap((bundled) => ('output' in bundled ? bundled.output : []))
    .map((file) => (file.type === 'chunk' ? file.code : ''))
    .join('\n');
}

function drawsLine(code: string): boolean {
  return code.includes(`d: "${LINE}"`);
}

function hasAddress(code: string): boolean {
  return code.includes('data:image/svg+xml');
}
