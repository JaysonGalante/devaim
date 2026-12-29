import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildConversationMediaUrl, buildProjectMediaUrl, parseMediaUrl } from './media-address.ts';

describe('the address of a media file', () => {
  itParam('goes to ${value} and back', ['shots/home.png', 'été/a b#1?.png', '100%/%2e.png', "it's (1).mp4"], (path) => {
    const url = buildProjectMediaUrl('project-1', { path, version: 7 });

    assert.deepEqual(parseMediaUrl(url), { source: 'project', projectId: 'project-1', path });
  });

  it('names a file of the conversation', () => {
    const url = buildConversationMediaUrl('project-1', 'message/msg_1/0');

    assert.deepEqual(parseMediaUrl(url), { source: 'conversation', projectId: 'project-1', mediaId: 'message/msg_1/0' });
  });

  it('changes with the version of the file', () => {
    const urls = [1, 2].map((version) => buildProjectMediaUrl('project-1', { path: 'home.png', version }));

    assert.equal(new Set(urls).size, 2);
  });

  itParam(
    'is refused when it is ${value}',
    [
      'https://project/project-1/home.png',
      'devaim-media://elsewhere/project-1/home.png',
      'devaim-media://project/project-1',
      'devaim-media://project/project-1/%E0%A4%A',
      'not an address',
    ],
    (url) => {
      const address = parseMediaUrl(url);

      assert.equal(address, null);
    },
  );
});
