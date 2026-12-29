import { type Token, type Tokens, marked } from 'marked';
import { findMediaTypeByName } from '#shared/media-types.ts';

// What a Markdown text names of the pictures, the videos and the sounds, each once, in its order.
export interface NamedMedia {
  // The names of files, as the text writes them. They can be of no file.
  readonly files: readonly string[];
  // The addresses of the web, as the browser writes them: a text can hold characters that do not show, or that turn the others around.
  readonly webAddresses: readonly string[];
}

const SCHEME = /^[a-z][a-z\d+.-]+:/i;
// The policy of the window takes no other address of the web.
const WEB_ADDRESS = /^https:/i;

// An image, a link and a word in the font of code each name a file: an agent writes the name of the file that it made in any of them.
export function listNamedMedia(markdown: string): NamedMedia {
  const files = new Set<string>();
  const webAddresses = new Set<string>();
  // walkTokens returns what the callback returns for each token: nothing here.
  void marked.walkTokens(marked.lexer(markdown, { gfm: true }), (token) => {
    const name = readName(token);
    if (name === null) return;
    if (WEB_ADDRESS.test(name)) {
      // An image is one whatever its address, such as that of a badge.
      const address = URL.parse(name);
      if (address && (token.type === 'image' || findMediaTypeByName(address.pathname))) webAddresses.add(address.href);
    } else if (findMediaTypeByName(name) && (!SCHEME.test(name) || name.startsWith('file:'))) files.add(name);
  });
  return { files: [...files], webAddresses: [...webAddresses] };
}

function readName(token: Token): string | null {
  if (token.type === 'codespan') return (token as Tokens.Codespan).text.trim();
  if (token.type !== 'image' && token.type !== 'link') return null;
  const { href } = token as Tokens.Image | Tokens.Link;
  try {
    // A name with a space comes encoded.
    return WEB_ADDRESS.test(href) || href.startsWith('file:') ? href : decodeURIComponent(href);
  } catch {
    return href;
  }
}
