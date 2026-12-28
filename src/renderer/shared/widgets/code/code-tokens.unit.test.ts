import { describe, expect, it } from 'vitest';
import { renderComponent } from '#test-support/render-component.ts';
import { CodeTokens } from './code-tokens.ts';

describe('CodeTokens', () => {
  it('draws each word in the color of its kind, and plain text as it is, never as HTML', () => {
    const { container } = renderComponent(CodeTokens, {
      props: {
        tokens: [
          { text: 'return', key: 'keyword' },
          { text: ' <b> ', key: null },
          { text: '"<i>"', key: 'string' },
        ],
      },
    });

    expect(container.innerHTML).toBe('<span class="code-keyword">return</span> &lt;b&gt; <span class="code-string">"&lt;i&gt;"</span>');
  });
});
