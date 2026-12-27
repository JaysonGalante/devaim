import { type FunctionalComponent, h } from 'vue';
import type { HighlightedLine } from './code-highlighter.ts';

// The words of a line of code, each in the color of its kind. What holds the line has the colors, from useCodeColors(). A diff can
// have thousands of lines: this draws no element for plain text, and none around the line.
export const CodeTokens: FunctionalComponent<{ tokens: HighlightedLine }> = ({ tokens }) =>
  tokens.map(({ text, key }) => (key === null ? text : h('span', { class: `code-${key}` }, text)));
CodeTokens.props = ['tokens'];
