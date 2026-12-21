import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { type MarkdownRenderer, createMarkdownRenderer } from 'vitepress';
import { itParam } from '../../test/support/it-param.ts';
import { slugifyHeading } from '../../scripts/docs/markdown.ts';
import type { Manifest } from '../scripts/manifest.ts';
import { useDevaimMarkdown } from './markdown.ts';

const MANIFEST: Manifest = {
  pages: {
    'technical/architecture.md': 'docs/architecture.md',
    'guide/projects.md': 'docs/help/en/projects.md',
    'fr/guide/projects.md': 'docs/help/fr/projects.md',
  },
  targets: {
    'docs/architecture.md': 'technical/architecture.md',
    'docs/help/en/projects.md': 'guide/projects.md',
    'docs/help/fr/projects.md': 'fr/guide/projects.md',
    'docs/help/README.md': 'guide/index.md',
  },
  files: [
    'docs/architecture.md',
    'docs/help/README.md',
    'docs/help/en/projects.md',
    'AGENTS.md',
    'src/main/main.ts',
    'docs/help/images/en/bug-dashboard.png',
    'docs/help/images/fr/bug-dashboard.png',
    'docs/help/images/en/folders.png',
  ],
  directories: ['docs', 'docs/help', 'src', 'src/main'],
  assets: ['docs/help/images/en/bug-dashboard.png', 'docs/help/images/fr/bug-dashboard.png', 'docs/help/images/en/folders.png'],
  guide: { en: [], fr: [] },
  technical: [],
  texts: { en: { tagline: '', intro: '' }, fr: { tagline: '', intro: '' } },
};

let md: MarkdownRenderer;

before(async () => {
  md = await createMarkdownRenderer('.', {
    anchor: { slugify: slugifyHeading },
    config: (renderer) => {
      useDevaimMarkdown(renderer, MANIFEST);
    },
  });
});

const render = (markdown: string, relativePath = 'technical/architecture.md') => md.render(markdown, { relativePath, cleanUrls: true });

describe('useDevaimMarkdown', () => {
  it('opens a doc on its page of the site, and any other file of the repository on GitHub', () => {
    const html = render('[Projects](help/en/projects.md#folders), [AGENTS.md](../AGENTS.md) and [main](../src/main/).');

    assert.match(html, /href="\/guide\/projects#folders"/);
    assert.match(html, /href="https:\/\/github\.com\/JaysonGalante\/devaim\/blob\/main\/AGENTS\.md"/);
    assert.match(html, /href="https:\/\/github\.com\/JaysonGalante\/devaim\/tree\/main\/src\/main"/);
  });

  it('fails on a link to a file that does not exist', () => {
    const act = () => render('[Gone](gone.md)');

    assert.throws(act, /docs\/architecture\.md: the link "gone\.md" points to docs\/gone\.md, which does not exist/);
  });

  it('shows an image of the help as a DocImage, with the markers of its screenshot', () => {
    const html = render(
      '![A bug investigation](../images/en/bug-dashboard.png)\n\n![Folders](../images/en/folders.png)',
      'guide/projects.md',
    );

    assert.match(
      html,
      /<DocImage src="\/devaim\/repo\/docs\/help\/images\/en\/bug-dashboard\.png" alt="A bug investigation" markers="bug-dashboard" \/>/,
    );
    assert.match(html, /<DocImage src="\/devaim\/repo\/docs\/help\/images\/en\/folders\.png" alt="Folders" \/>/);
  });

  it('gives the markers to a French screenshot too, and leaves a web image where it is', () => {
    const french = render('![Une investigation](../images/fr/bug-dashboard.png)', 'fr/guide/projects.md');
    const web = render('![A mockup](https://github.com/user-attachments/assets/a1)', 'guide/projects.md');

    assert.match(
      french,
      /<DocImage src="\/devaim\/repo\/docs\/help\/images\/fr\/bug-dashboard\.png" alt="Une investigation" markers="bug-dashboard" \/>/,
    );
    assert.match(web, /<DocImage src="https:\/\/github\.com\/user-attachments\/assets\/a1" alt="A mockup" \/>/);
  });

  itParam(
    'fails on ${value.label}',
    [
      { label: 'a link to a missing anchor', markdown: '[Projects](help/en/projects.md#gone)', error: /which has no anchor #gone/ },
      {
        label: 'a relative link written in HTML',
        markdown: 'See <a href="index.md">the map</a>.',
        error: /the HTML link "index\.md" cannot be checked/,
      },
      {
        label: 'an HTML link in capitals',
        markdown: 'See <A HREF="index.md">the map</A>.',
        error: /the HTML link "index\.md" cannot be checked/,
      },
      {
        label: 'an HTML link without quotes',
        markdown: 'See <a href=index.md>the map</a>.',
        error: /the HTML link "index\.md" cannot be checked/,
      },
      { label: 'an HTML anchor', markdown: 'See <a href="#rules">the rules</a>.', error: /the HTML link "#rules" cannot be checked/ },
      {
        label: 'an HTML web address to a missing file of the repository',
        markdown: '<a href="https://github.com/JaysonGalante/devaim/blob/main/gone.md">x</a>',
        error: /points to gone\.md, which does not exist/,
      },
      {
        label: 'an anchor of the help index, which the site replaces',
        markdown: '[Help](help/README.md#devaim-help)',
        error: /which has no anchor #devaim-help/,
      },
      {
        label: 'a box of a diagram with a relative link',
        markdown: '```mermaid\nflowchart TB\n  a\n  click a "../src/main" "main"\n```',
        error: /the box link "\.\.\/src\/main" of a diagram must be a full address/,
      },
      {
        label: 'a box of a diagram that links to a missing folder',
        markdown: '```mermaid\nflowchart TB\n  a\n  click a "https://github.com/JaysonGalante/devaim/tree/main/src/gone" "gone"\n```',
        error: /points to src\/gone, which does not exist/,
      },
      {
        label: 'a relative image written in HTML',
        markdown: '<img src="../build/icon.png" alt="">',
        error: /the HTML link "\.\.\/build\/icon\.png" cannot be checked/,
      },
    ],
    ({ markdown, error }) => {
      const act = () => render(markdown);

      assert.throws(act, error);
    },
  );

  it('skips an HTML comment, which may quote an old link', () => {
    const html = render('<!-- old: <a href="old.md">old</a> -->\n\nText.');

    assert.match(html, /<p>Text\.<\/p>/);
  });

  it('escapes the alt text of an image', () => {
    const html = render('![Say "hi" <now>](../images/en/folders.png)', 'guide/projects.md');

    assert.match(html, /alt="Say &quot;hi&quot; &lt;now&gt;"/);
  });

  it('draws a mermaid block as a diagram', () => {
    const html = render('```mermaid\nflowchart LR\n  a --> b\n```');

    assert.match(html, /<MermaidDiagram code="flowchart%20LR%0A%20%20a%20--%3E%20b%0A" \/>/);
  });

  it('links each folder and file of a folder tree to GitHub, and leaves other text blocks to VitePress', () => {
    const tree = render('```text\nsrc/\n  main/        the main process\n    main.ts\n    <context>/   one folder per context\n```');
    const plain = render('```text\nnpm test\n```');

    assert.match(
      tree,
      /<pre class="shiki" tabindex="0" v-pre><code><a href="https:\/\/github\.com\/JaysonGalante\/devaim\/tree\/main\/src" [^>]*>src\/<\/a>\n {2}<a href="https:\/\/github\.com\/JaysonGalante\/devaim\/tree\/main\/src\/main" [^>]*>main\/<\/a> {8}the main process\n {4}<a href="https:\/\/github\.com\/JaysonGalante\/devaim\/blob\/main\/src\/main\/main\.ts"/,
    );
    assert.match(tree, /\n {4}&lt;context&gt;\/ {3}one folder per context/);
    assert.doesNotMatch(plain, /devaim-tree/);
  });

  it('gives headings the anchors GitHub gives them, accents included', () => {
    const html = render('## Dépannage rapide', 'fr/guide/projects.md');

    assert.match(html, /<h2 id="dépannage-rapide"/);
  });

  it('leaves the pages the site generates as they are', () => {
    const html = render('[Projects](./projects.md)', 'guide/index.md');

    assert.match(html, /href="\.\/projects"|href="\/guide\/projects"/);
  });
});
