import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseFigmaLinks, selectMockupFrames } from './figma.ts';

describe('parseFigmaLinks', () => {
  it('finds each Figma file and frame once, across documents', () => {
    const issueBody =
      'See https://www.figma.com/design/AbC123/Reminders?node-id=12-34&t=x and https://www.figma.com/design/AbC123/Reminders?node-id=12-34.';
    const confluencePage = 'Whole file: https://figma.com/file/Zz9/Old';

    const links = parseFigmaLinks(issueBody, confluencePage);

    assert.deepEqual(
      links.map(({ fileKey, nodeId }) => ({ fileKey, nodeId })),
      [
        { fileKey: 'AbC123', nodeId: '12:34' },
        { fileKey: 'Zz9', nodeId: null },
      ],
    );
  });
});

describe('selectMockupFrames', () => {
  it('selects the top-level frames and the frames inside sections, page by page', () => {
    const page = {
      id: '0:1',
      name: 'Flows',
      type: 'CANVAS',
      children: [
        { id: '1:1', name: 'List', type: 'FRAME', absoluteBoundingBox: { width: 1440, height: 900 } },
        { id: '1:2', name: 'Notes', type: 'TEXT' },
        { id: '1:3', name: 'Dialogs', type: 'SECTION', children: [{ id: '2:1', name: 'Confirm', type: 'FRAME' }] },
      ],
    };

    const frames = selectMockupFrames([{ pageName: 'Flows', node: page }], 'AbC123');

    assert.deepEqual(
      frames.map(({ id, name, pageName, url }) => ({ id, name, pageName, url })),
      [
        { id: '1:1', name: 'List', pageName: 'Flows', url: 'https://www.figma.com/design/AbC123/?node-id=1-1' },
        { id: '2:1', name: 'Confirm', pageName: 'Flows', url: 'https://www.figma.com/design/AbC123/?node-id=2-1' },
      ],
    );
  });
});
