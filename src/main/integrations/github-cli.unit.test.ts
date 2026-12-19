import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseGithubRemoteRepo, parseKnownJsonFields } from './github-cli.ts';

describe('parseKnownJsonFields', () => {
  it('reads the fields that gh lists when it refuses an unknown one', () => {
    const message = 'Unknown JSON field: "issueType"\nAvailable fields:\n  assignees\n  author\n  body\n  url';

    assert.deepEqual(parseKnownJsonFields(message), new Set(['assignees', 'author', 'body', 'url']));
  });

  it('reads nothing from another gh error', () => {
    assert.equal(parseKnownJsonFields('GraphQL: Could not resolve to an issue or pull request with the number of 999.'), null);
  });
});

describe('parseGithubRemoteRepo', () => {
  it('parses HTTPS, SSH, SSH-with-port, trailing-slash, and uppercase GitHub remotes', () => {
    assert.equal(parseGithubRemoteRepo('https://github.com/acme/devaim.git'), 'acme/devaim');
    assert.equal(parseGithubRemoteRepo('https://github.com/acme/devaim/'), 'acme/devaim');
    assert.equal(parseGithubRemoteRepo('https://GITHUB.COM/acme/devaim.git/'), 'acme/devaim');
    assert.equal(parseGithubRemoteRepo('git@github.com:acme/devaim.git'), 'acme/devaim');
    assert.equal(parseGithubRemoteRepo('ssh://git@github.com:22/acme/devaim.git'), 'acme/devaim');
    assert.equal(parseGithubRemoteRepo('/tmp/test/github.com/acme/devaim.git'), 'acme/devaim');
    assert.equal(parseGithubRemoteRepo('https://gitlab.com/acme/devaim.git'), null);
  });
});
