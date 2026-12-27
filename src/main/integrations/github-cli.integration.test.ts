import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { SAMPLE_PNG } from '#test-support/fake-services.ts';
import { itParam } from '#test-support/it-param.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createGithubCli } from './github-cli.ts';

useFakeBinaries();

const ATTACHMENT_URL = 'https://github.com/user-attachments/assets/b27c3e45-6cd8-43e3-b115-bb19ecb810a5';
const REPOSITORY_ASSET_URL = 'https://github.com/acme/demo/assets/1234/b27c3e45-6cd8-43e3-b115-bb19ecb810a5';
const SIGNED_URL = 'https://private-user-images.githubusercontent.com/1234/b27c3e45.png?jwt=signed';
const PNG_ANSWER: Answer = { status: 200, headers: { 'content-type': 'image/png' }, body: SAMPLE_PNG };

interface Answer {
  status: number;
  headers?: Record<string, string>;
  body?: Buffer | string;
}

// Answers each address as told and records what devaim sent, without the network.
function createFakeFetch(answers: Record<string, Answer>) {
  const requests: Array<{ url: string; authorization: string | null; redirect: RequestRedirect | undefined; isTimed: boolean }> = [];
  const fetchUrl: typeof fetch = (input, init) => {
    const url = input instanceof URL ? input.href : String(input);
    const authorization = new Headers(init?.headers).get('authorization');
    requests.push({ url, authorization, redirect: init?.redirect, isTimed: init?.signal instanceof AbortSignal });
    const { status, headers, body = null } = answers[url] ?? { status: 404, body: 'Not Found' };
    return Promise.resolve(new Response(Buffer.isBuffer(body) ? Uint8Array.from(body) : body, { status, headers }));
  };
  return { fetchUrl, requests };
}

const REFUSALS: Array<{ label: string; answer: Answer; error: RegExp }> = [
  { label: 'an image GitHub does not find', answer: { status: 404, body: 'Not Found' }, error: /GitHub answered 404/ },
  { label: 'an error that answers with an image', answer: { ...PNG_ANSWER, status: 503 }, error: /GitHub answered 503/ },
  {
    label: 'a page instead of an image',
    answer: { status: 200, headers: { 'content-type': 'text/html' }, body: '<html>Sign in</html>' },
    error: /is not an image \(text\/html\)/,
  },
  {
    label: 'an answer without a type',
    answer: { status: 200, body: Buffer.from('bytes') },
    error: /is not an image \(no content type\)/,
  },
  { label: 'a redirect without an address', answer: { status: 302 }, error: /GitHub answered 302/ },
  {
    label: 'a redirect to itself',
    answer: { status: 302, headers: { location: ATTACHMENT_URL } },
    error: /redirected .* too many times/,
  },
];

describe('downloadImage', () => {
  it('sends the gh token of github.com to github.com only, then follows the redirect to the signed address without it', async () => {
    const { fetchUrl, requests } = createFakeFetch({
      [ATTACHMENT_URL]: { status: 302, headers: { location: SIGNED_URL } },
      [SIGNED_URL]: PNG_ANSWER,
    });

    const image = await createGithubCli({ fetchUrl }).downloadImage(ATTACHMENT_URL);

    assert.deepEqual(image, { content: SAMPLE_PNG, mimeType: 'image/png' });
    assert.deepEqual(requests, [
      { url: ATTACHMENT_URL, authorization: 'Bearer gho_fake_token_of_github.com', redirect: 'manual', isTimed: true },
      { url: SIGNED_URL, authorization: null, redirect: 'manual', isTimed: true },
    ]);
  });

  it('keeps the token while the redirects stay on github.com', async () => {
    const { fetchUrl, requests } = createFakeFetch({
      [REPOSITORY_ASSET_URL]: { status: 301, headers: { location: '/user-attachments/assets/b27c3e45-6cd8-43e3-b115-bb19ecb810a5' } },
      [ATTACHMENT_URL]: { status: 302, headers: { location: SIGNED_URL } },
      [SIGNED_URL]: PNG_ANSWER,
    });

    await createGithubCli({ fetchUrl }).downloadImage(REPOSITORY_ASSET_URL);

    assert.deepEqual(
      requests.map(({ url, authorization }) => [url, authorization]),
      [
        [REPOSITORY_ASSET_URL, 'Bearer gho_fake_token_of_github.com'],
        [ATTACHMENT_URL, 'Bearer gho_fake_token_of_github.com'],
        [SIGNED_URL, null],
      ],
    );
  });

  itParam(
    'sends no token to ${value.label}',
    [
      { label: 'an image that githubusercontent.com serves', url: 'https://user-images.githubusercontent.com/1234/old.png' },
      { label: 'github.com without HTTPS', url: 'http://github.com/user-attachments/assets/b27c3e45' },
      { label: 'another port of github.com', url: 'https://github.com:8443/user-attachments/assets/b27c3e45' },
    ],
    async ({ url }) => {
      const { fetchUrl, requests } = createFakeFetch({ [url]: PNG_ANSWER });

      await createGithubCli({ fetchUrl }).downloadImage(url);

      assert.deepEqual(
        requests.map(({ authorization }) => authorization),
        [null],
      );
    },
  );

  it('reads the type of an image without its parameters', async () => {
    const { fetchUrl } = createFakeFetch({
      [ATTACHMENT_URL]: { ...PNG_ANSWER, headers: { 'content-type': 'Image/JPEG; charset=binary' } },
    });

    const image = await createGithubCli({ fetchUrl }).downloadImage(ATTACHMENT_URL);

    assert.equal(image.mimeType, 'image/jpeg');
  });

  itParam('refuses ${value.label}', REFUSALS, async ({ answer, error }) => {
    const { fetchUrl } = createFakeFetch({ [ATTACHMENT_URL]: answer });

    const act = () => createGithubCli({ fetchUrl }).downloadImage(ATTACHMENT_URL);

    await assert.rejects(act, error);
  });
});

describe('listRemoteRepos', () => {
  it('gives the GitHub repository of each remote, once', async () => {
    const { repoPath } = createDemoRepository(createTemporaryDirectory());
    runGit(repoPath, 'remote', 'set-url', 'origin', 'git@github.com:acme/demo.git');
    runGit(repoPath, 'remote', 'add', 'fork', 'https://github.com/someone/demo');
    runGit(repoPath, 'remote', 'add', 'mirror', '/srv/mirror.git');

    const repos = await createGithubCli().listRemoteRepos(repoPath);

    assert.deepEqual(repos.sort(), ['acme/demo', 'someone/demo']);
  });

  it('gives none outside a repository', async () => {
    assert.deepEqual(await createGithubCli().listRemoteRepos(createTemporaryDirectory()), []);
  });
});
