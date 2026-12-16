import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const HELP_IMAGES_DIR = path.join(ROOT_DIR, 'docs', 'help', 'images');
const HELP_IMAGES_PREFIX = '/docs/help/images/';
const IMAGE_CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

export default defineConfig(({ command }) => {
  const isDev = command === 'serve';

  return {
    main: {
      build: {
        sourcemap: isDev,
      },
    },
    preload: {
      build: {
        externalizeDeps: false,
        sourcemap: isDev,
        rolldownOptions: {
          output: {
            format: 'cjs',
          },
        },
      },
    },
    renderer: {
      dev: {
        sourcemap: isDev,
      },
      define: {
        __VUE_OPTIONS_API__: true,
        __VUE_PROD_DEVTOOLS__: false,
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
      },
      build: {
        sourcemap: isDev,
      },
      plugins: [vue(), markdownTextPlugin(), serveHelpImagesInDevPlugin()],
    },
  };
});

function markdownTextPlugin(): Plugin {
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

function serveHelpImagesInDevPlugin(): Plugin {
  return {
    name: 'devaim-help-images-dev',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          next();
          return;
        }
        const requestPath = (request.url ?? '').split('?')[0] ?? '';
        if (!requestPath.startsWith(HELP_IMAGES_PREFIX)) {
          next();
          return;
        }
        let relativePath: string;
        try {
          relativePath = decodeURIComponent(requestPath.slice(HELP_IMAGES_PREFIX.length));
        } catch {
          next();
          return;
        }
        if (relativePath.includes('\0')) {
          next();
          return;
        }
        const resolvedPath = path.resolve(HELP_IMAGES_DIR, relativePath);
        const contentType = IMAGE_CONTENT_TYPES[path.extname(resolvedPath).toLowerCase()];
        if (
          !contentType ||
          !resolvedPath.startsWith(`${HELP_IMAGES_DIR}${path.sep}`) ||
          !fs.statSync(resolvedPath, { throwIfNoEntry: false })?.isFile()
        ) {
          next();
          return;
        }
        response.setHeader('Content-Type', contentType);
        if (request.method === 'HEAD') {
          response.end();
          return;
        }
        const stream = fs.createReadStream(resolvedPath);
        stream.on('error', () => {
          if (!response.headersSent) response.statusCode = 404;
          response.end();
        });
        response.on('close', () => stream.destroy());
        stream.pipe(response);
      });
    },
  };
}
