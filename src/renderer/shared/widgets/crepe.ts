import { Crepe } from '@milkdown/crepe';
import type { TopBarFeatureConfig } from '@milkdown/crepe/feature/top-bar';
import { editorViewOptionsCtx } from '@milkdown/kit/core';
import { uploadConfig } from '@milkdown/kit/plugin/upload';
import type { Node as ProseNode, Schema } from '@milkdown/kit/prose/model';
import { type MessageKey, type Text, text } from '#shared/i18n/text.ts';
import type { TextRenderer } from '../i18n/index.ts';
import { buildCodeBlockTheme } from './code-block-theme.ts';

type TopBarBuilder = Parameters<NonNullable<TopBarFeatureConfig['buildTopBar']>>[0];

// The names of the icon buttons of Crepe's toolbar, by the keys of its items. Crepe draws them with no name.
const TOOLBAR_BUTTON_NAMES: Record<string, MessageKey> = {
  bold: 'shared.markdown.toolbar.bold',
  italic: 'shared.markdown.toolbar.italic',
  strikethrough: 'shared.markdown.toolbar.strikethrough',
  code: 'shared.markdown.toolbar.code',
  'bullet-list': 'shared.markdown.toolbar.bulletList',
  'ordered-list': 'shared.markdown.toolbar.orderedList',
  'task-list': 'shared.markdown.toolbar.taskList',
  link: 'shared.markdown.toolbar.link',
  image: 'shared.markdown.toolbar.image',
  table: 'shared.markdown.toolbar.table',
  'code-block': 'shared.markdown.toolbar.codeBlock',
  quote: 'shared.markdown.toolbar.quote',
  hr: 'shared.markdown.toolbar.divider',
};

// The Milkdown editor of the window, with its toolbar and without LaTeX, its code blocks in the colors of the theme.
// The label names its text box. The icon buttons of its toolbar are named in the window language: each icon becomes an
// image with a name, which Crepe keeps when it draws the toolbar again. resolveImageUrl gives the address to load an
// image from, given its source in the Markdown; uploadImage stores a file that the user adds and returns its source. With
// isSourceKept, the blocks that nobody edits keep the Markdown they were given: Milkdown else writes them all its own way,
// and turns a front matter into a heading.
export function createCrepe({
  root,
  markdown,
  placeholder,
  label,
  render,
  resolveImageUrl,
  uploadImage,
  isSourceKept = false,
}: {
  root: HTMLElement;
  markdown: string;
  placeholder: Text | string;
  label?: Text | string;
  render: TextRenderer;
  resolveImageUrl?: (source: string) => string;
  uploadImage?: (file: File) => Promise<string>;
  isSourceKept?: boolean;
}): Crepe {
  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    preserveSource: isSourceKept,
    features: { [Crepe.Feature.TopBar]: true, [Crepe.Feature.Latex]: false },
    featureConfigs: {
      [Crepe.Feature.Placeholder]: { text: render(placeholder) },
      [Crepe.Feature.CodeMirror]: { theme: buildCodeBlockTheme() },
      [Crepe.Feature.ImageBlock]: { proxyDomURL: resolveImageUrl, onUpload: uploadImage },
      [Crepe.Feature.TopBar]: {
        buildTopBar: (builder) => {
          nameToolbarButtons(builder, render);
        },
      },
    },
  });
  if (uploadImage) {
    // A pasted image leaves a mark in the text until its uploader ends, which Milkdown never takes away after a failure.
    // uploadImage tells why an image is refused. The others pasted with it go in the text.
    crepe.editor.config((ctx) => {
      ctx.update(uploadConfig.key, (config) => ({ ...config, uploader: (files, schema) => addImages([...files], schema, uploadImage) }));
    });
  }
  if (label !== undefined) {
    const name = render(label);
    crepe.editor.config((ctx) => {
      ctx.update(editorViewOptionsCtx, (options) => {
        const previous = options.attributes;
        return {
          ...options,
          attributes: (state) => ({ ...(typeof previous === 'function' ? previous(state) : previous), 'aria-label': name }),
        };
      });
    });
  }
  return crepe;
}

async function addImages(files: File[], schema: Schema, uploadImage: (file: File) => Promise<string>): Promise<ProseNode[]> {
  const images = files.filter(({ type }) => type.startsWith('image/'));
  const uploads = await Promise.allSettled(images.map(uploadImage));
  return uploads.flatMap((upload) => {
    const node = upload.status === 'fulfilled' ? schema.nodes['image-block']?.createAndFill({ src: upload.value }) : null;
    return node ? [node] : [];
  });
}

function nameToolbarButtons(builder: TopBarBuilder, render: TextRenderer): void {
  for (const group of builder.build()) {
    for (const item of group.items) {
      const name = TOOLBAR_BUTTON_NAMES[item.key];
      if (name) item.icon = item.icon.replace('<svg', `<svg role="img" aria-label="${escapeAttribute(render(text(name)))}"`);
    }
  }
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}
