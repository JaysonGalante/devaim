import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseGithubRemoteRepo } from './github-cli.ts';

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
