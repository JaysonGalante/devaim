// How the site renders the Markdown of the docs, beyond what VitePress does:
// - Each link and image is read as GitHub reads it, from its file in the repository (scripts/links.ts).
// - Each image becomes a DocImage, which zooms. The help screenshots get the markers of annotations.ts.
// - A ```mermaid block becomes a diagram, whose boxes can link.
// - A ```text block that is a folder tree links each folder and file to GitHub (scripts/tree.ts).
import fs from 'node:fs';
import path from 'node:path';
import type { MarkdownRenderer } from 'vitepress';
import { listAnchors } from '../../scripts/docs/markdown.ts';
import { ANNOTATIONS } from '../annotations.ts';
import { type RepositoryFiles, buildGithubUrl, resolveLink } from '../scripts/links.ts';
import type { Manifest } from '../scripts/manifest.ts';
import { REPOSITORY_ROOT } from '../scripts/paths.ts';
import { SITE_BASE } from '../scripts/repository.ts';
import { linkTree } from '../scripts/tree.ts';

type Token = ReturnType<MarkdownRenderer['parse']>[number];

// A link written in HTML, which the site cannot resolve as GitHub does: a doc uses a Markdown link instead. Only a web
// address may be written in HTML.
const HTML_LINK = /\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const WEB_ADDRESS = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
// The box links of a Mermaid diagram: click <id> "<address>", with or without href.
const DIAGRAM_LINK = /^\s*click\s+\S+\s+(?:href\s+)?"([^"]+)"/gm;

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function useDevaimMarkdown(md: MarkdownRenderer, manifest: Manifest): void {
  const fileSet = new Set(manifest.files);
  const directorySet = new Set(manifest.directories);
  const assetSet = new Set(manifest.assets);
  const anchorsByFile = new Map<string, string[]>();
  const copiedFiles = new Set(Object.values(manifest.pages));
  const files: RepositoryFiles = {
    findPage: (file) => manifest.targets[file],
    isAsset: (file) => assetSet.has(file),
    isFile: (file) => fileSet.has(file),
    isDirectory: (file) => file === '' || directorySet.has(file),
    listAnchors: (file) => {
      if (!file.endsWith('.md') || !fileSet.has(file)) return undefined;
      // A file that the site replaces with its own page, such as the help index, has none of its anchors there.
      if (manifest.targets[file] !== undefined && !copiedFiles.has(file)) return [];
      if (!anchorsByFile.has(file)) anchorsByFile.set(file, listAnchors(fs.readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8')));
      return anchorsByFile.get(file);
    },
  };
  const findKind = (file: string) => (fileSet.has(file) ? 'file' : directorySet.has(file) ? 'directory' : undefined);
  const sourceOf = (env: { relativePath?: string }) => (env.relativePath === undefined ? undefined : manifest.pages[env.relativePath]);

  md.core.ruler.after('inline', 'devaim-links', (state) => {
    const source = sourceOf(state.env as { relativePath?: string });
    if (source === undefined) return;
    for (const token of state.tokens) {
      refuseHtmlLink(token, source);
      for (const child of token.children ?? []) {
        refuseHtmlLink(child, source);
        if (child.type === 'link_open') {
          const href = child.attrGet('href');
          if (href !== null) child.attrSet('href', resolveLink(source, href, files).href);
        } else if (child.type === 'image') {
          renderImage(child, source);
        }
      }
    }
  });

  function refuseHtmlLink(token: Token, source: string): void {
    if (token.type !== 'html_block' && token.type !== 'html_inline') return;
    // A comment may quote an old link: it shows nowhere.
    if (token.content.trimStart().startsWith('<!--')) return;
    for (const match of token.content.matchAll(HTML_LINK)) {
      const link = match[1] ?? match[2] ?? match[3] ?? '';
      if (!WEB_ADDRESS.test(link)) throw new Error(`${source}: the HTML link "${link}" cannot be checked. Write it as a Markdown link.`);
      resolveLink(source, link, files);
    }
  }

  function renderImage(token: Token, source: string): void {
    const resolved = resolveLink(source, token.attrGet('src') ?? '', files, { isImage: true });
    const src = resolved.kind === 'asset' ? `${SITE_BASE}${resolved.href.slice(1)}` : resolved.href;
    const alt = (token.children ?? []).map((child) => child.content).join('');
    const name = /\/docs\/help\/images\/(?:en|fr)\/([\w-]+)\.png$/.exec(src)?.[1];
    const markers = name !== undefined && name in ANNOTATIONS ? ` markers="${name}"` : '';
    token.type = 'html_inline';
    token.content = `<DocImage src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${markers} />`;
    token.children = null;
  }

  const renderFence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, index, options, env: { relativePath?: string }, renderer) => {
    const token = tokens[index];
    const language = token?.info.trim().split(/\s+/)[0];
    if (token !== undefined && language === 'mermaid') {
      const source = sourceOf(env);
      for (const match of token.content.matchAll(DIAGRAM_LINK)) {
        const link = match[1] ?? '';
        // A box link is followed in the browser, from the page of the site: only a full address works there and on GitHub.
        if (source !== undefined && !WEB_ADDRESS.test(link))
          throw new Error(`${source}: the box link "${link}" of a diagram must be a full address.`);
        if (source !== undefined) resolveLink(source, link, files);
      }
      return `<MermaidDiagram code="${encodeURIComponent(token.content)}" />\n`;
    }
    if (token !== undefined && language === 'text' && sourceOf(env) !== undefined) {
      const lines = linkTree(token.content, findKind);
      if (lines !== undefined) return renderTree(lines);
    }
    return renderFence?.(tokens, index, options, env, renderer) ?? '';
  };
}

function renderTree(lines: NonNullable<ReturnType<typeof linkTree>>): string {
  const html = lines
    .map(({ text, link }) => {
      if (link === undefined) return escapeHtml(text);
      const href = buildGithubUrl(link.repositoryPath, link.kind === 'directory');
      const name = text.slice(link.start, link.end);
      return `${escapeHtml(text.slice(0, link.start))}<a href="${href}" target="_blank" rel="noreferrer" title="${escapeHtml(link.repositoryPath)} on GitHub">${escapeHtml(name)}</a>${escapeHtml(text.slice(link.end))}`;
    })
    .join('\n');
  return `<div class="language-text vp-adaptive-theme devaim-tree"><button title="Copy Code" class="copy"></button><span class="lang">text</span><pre class="shiki" tabindex="0" v-pre><code>${html}</code></pre></div>\n`;
}
