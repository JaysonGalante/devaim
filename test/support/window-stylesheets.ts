import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import postcss from 'postcss';
import { type CompileResult, compile, compileString } from 'sass-embedded';

export interface StylesheetDeclaration {
  file: string;
  line: number;
  selector: string;
  property: string;
  value: string;
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RENDERER_FOLDER = 'src/renderer';
const VUE_STYLE_BLOCK = /<style\b([^>]*)>([\s\S]*?)<\/style>/g;
const COMMENT = /<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(?<![:\w])\/\/.*$/gm;
const INLINE_CUSTOM_PROPERTY = /setProperty\(\s*['"`](--[\w-]+)|['"](--[\w-]+)['"]\s*:/g;

export function listWindowCssFiles(): string[] {
  return listRendererFiles().filter((file) => file.endsWith('.css'));
}

export function listWindowStylesheetDeclarations(): StylesheetDeclaration[] {
  return listRendererFiles().flatMap((file) => {
    const absolutePath = path.join(ROOT, file);
    if (file.endsWith('.scss') && !path.basename(file).startsWith('_')) {
      return readDeclarations(file, compile(absolutePath, { style: 'expanded', sourceMap: true }), 0);
    }
    if (!file.endsWith('.vue')) return [];
    const component = fs.readFileSync(absolutePath, 'utf8');
    return [...component.matchAll(VUE_STYLE_BLOCK)].flatMap((block) => {
      const [whole, attributes = '', code = ''] = block;
      const lineOffset = countLines(component.slice(0, block.index + whole.indexOf(code))) - 1;
      const result = compileString(code, {
        syntax: /\blang=["']scss["']/.test(attributes) ? 'scss' : 'css',
        url: pathToFileURL(absolutePath),
        loadPaths: [path.dirname(absolutePath)],
        style: 'expanded',
        sourceMap: true,
      });
      return readDeclarations(file, result, lineOffset);
    });
  });
}

export function listInlineCustomProperties(): string[] {
  return [...new Set([...readRendererCode().matchAll(INLINE_CUSTOM_PROPERTY)].map((match) => match[1] ?? match[2] ?? ''))].sort();
}

// The code of the window, without its comments and its styles.
export function readRendererScripts(): string {
  return readRendererCode().replace(VUE_STYLE_BLOCK, '').replace(COMMENT, '');
}

function readDeclarations(file: string, { css, sourceMap }: CompileResult, lineOffset: number): StylesheetDeclaration[] {
  const declarations: StylesheetDeclaration[] = [];
  postcss.parse(css, { from: `${path.join(ROOT, file)}.css`, map: { prev: sourceMap } }).walkDecls((declaration) => {
    const start = declaration.source?.start;
    const origin = start ? declaration.source?.input.origin(start.line, start.column) : false;
    const originFile = origin && origin.url ? path.relative(ROOT, fileURLToPath(origin.url)).split(path.sep).join('/') : file;
    declarations.push({
      file: originFile,
      line: (origin ? origin.line : (start?.line ?? 0)) + (originFile === file ? lineOffset : 0),
      selector: declaration.parent instanceof postcss.Rule ? declaration.parent.selector : '',
      property: declaration.prop.startsWith('--') ? declaration.prop : declaration.prop.toLowerCase(),
      value: declaration.value,
    });
  });
  return declarations;
}

function readRendererCode(): string {
  return listRendererFiles()
    .filter((file) => /\.(?:ts|vue)$/.test(file) && !file.endsWith('.test.ts'))
    .map((file) => fs.readFileSync(path.join(ROOT, file), 'utf8'))
    .join('\n');
}

function listRendererFiles(): string[] {
  return fs
    .readdirSync(path.join(ROOT, RENDERER_FOLDER), { recursive: true, encoding: 'utf8' })
    .map((relativePath) => path.posix.join(RENDERER_FOLDER, relativePath.split(path.sep).join('/')))
    .sort();
}

function countLines(text: string): number {
  return text.split('\n').length;
}
