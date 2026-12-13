import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { parseConfluencePageId } from './confluence-page-id.ts';

describe('parseConfluencePageId', () => {
  itParam(
    'reads ${value.expected} from "${value.input}"',
    [
      { input: 'https://acme.atlassian.net/wiki/spaces/PATHS/pages/123456/Spec', expected: '123456' },
      { input: 'https://acme.atlassian.net/wiki/pages/viewpage.action?pageId=987', expected: '987' },
      { input: '  ', expected: null },
    ],
    ({ input, expected }) => {
      const pageId = parseConfluencePageId(input);

      assert.equal(pageId, expected);
    },
  );

  it('refuses a link that is not a Confluence page', () => {
    const act = () => parseConfluencePageId('https://example.com');

    assert.throws(act);
  });
});
