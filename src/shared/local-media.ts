const DEFAULT_IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp)$/i;
const URL_SCHEME = /^[a-z][a-z\d+.-]*:/i;
const REMOTE_IMAGE = /^(?:https?|data):/i;
const FORBIDDEN_CHARACTER = /[\u0000-\u001f\\]/;

export interface ResolveLocalImageOptions {
  baseSubpath?: string;
  extensionPattern?: RegExp;
}

// The address that the window loads an image of a document from, given its source in the document. It is that of the file
// for an image in the directory of the document, and the source itself for one of the web. Null refuses any other.
export function resolveLocalImageUrl(rootDirectory: string, reference: string, options?: ResolveLocalImageOptions): string | null {
  if (REMOTE_IMAGE.test(reference)) return reference;
  const imagePath = resolveLocalImagePath(reference, options);
  return imagePath ? buildFileUrl(`${rootDirectory.replace(/\/+$/, '')}/${imagePath}`) : null;
}

export function resolveLocalImagePath(
  reference: string,
  { baseSubpath = '', extensionPattern = DEFAULT_IMAGE_EXTENSION }: ResolveLocalImageOptions = {},
): string | null {
  const target = reference.replace(/^<(.*)>$/, '$1').replace(/[?#].*$/, '');
  if (!target || URL_SCHEME.test(target) || target.startsWith('/')) return null;
  const decodedTarget = decodePath(target);
  if (decodedTarget === null || FORBIDDEN_CHARACTER.test(decodedTarget)) return null;
  const segments = baseSubpath ? baseSubpath.split('/').filter((segment) => segment !== '' && segment !== '.') : [];
  for (const segment of decodedTarget.split('/')) {
    if (segment === '..') {
      if (segments.length === 0) return null;
      segments.pop();
    } else if (segment !== '' && segment !== '.') {
      segments.push(segment);
    }
  }
  const imagePath = segments.join('/');
  return extensionPattern.test(imagePath) ? imagePath : null;
}

function buildFileUrl(filePath: string): string {
  return `file://${filePath.split('/').map(encodeURIComponent).join('/')}`;
}

function decodePath(target: string): string | null {
  try {
    return decodeURIComponent(target);
  } catch {
    return null;
  }
}
