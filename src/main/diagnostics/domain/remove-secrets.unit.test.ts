import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UnreachableCaseError } from '#shared/errors.ts';
import { itParam } from '#test-support/it-param.ts';
import { createSecretRemover, listSecretVariables } from './remove-secrets.ts';

const HOMEDIR = '/home/ann.lee';
// Built from two parts, so that no scanner takes the examples for real secrets.
const join = (...parts: string[]) => parts.join('');

function remove(text: string): string {
  return createSecretRemover({ homedir: HOMEDIR }).remove(text);
}

describe('the shape of a secret', () => {
  itParam(
    'tells what to remove: ${value.name}',
    [
      {
        name: 'the address of a git remote',
        text: "fatal: unable to access 'https://ann:s3cret@github.com/acme/shop.git/': Could not resolve host",
        expected: "fatal: unable to access 'https://[removed]@github.com/acme/shop.git/': Could not resolve host",
      },
      { name: 'a password with an @', text: 'https://ann:p@ss@host/x', expected: 'https://[removed]@host/x' },
      { name: 'a scheme in capitals', text: 'HTTPS://abc123@host/x', expected: 'HTTPS://[removed]@host/x' },
      // Git hides the password of an address, except this one.
      {
        name: 'a password with a /',
        text: "unable to access 'https://ann:s3/cr?et#1@127.0.0.1/acme/shop.git/': URL rejected",
        expected: "unable to access 'https://[removed]@127.0.0.1/acme/shop.git/': URL rejected",
      },
      {
        name: 'a long password with a /',
        text: `https://ann:${'s3/'.repeat(60)}cret@host/x`,
        expected: 'https://[removed]@host/x',
      },
      { name: 'an address with a token alone', text: 'https://abc123@host/x', expected: 'https://[removed]@host/x' },
      {
        name: 'the query of an address',
        text: 'GET https://api.trello.com/1/cards/9?key=abcdef&token=ghijkl&fields=name failed',
        expected: 'GET https://api.trello.com/1/cards/9?key=[removed]&token=[removed]&fields=name failed',
      },
      {
        name: 'the code of a sign-in',
        text: 'http://localhost:4100/callback?code=ab-12&state=9',
        expected: 'http://localhost:4100/callback?code=[removed]&state=9',
      },
      { name: 'a bearer token', text: 'sent Bearer abcd.1234_x-y to it', expected: 'sent Bearer [removed] to it' },
      { name: 'a header', text: 'Authorization: Basic YW5uOnBhc3M=\nAccept: x', expected: 'Authorization: [removed]\nAccept: x' },
      { name: 'a header of another kind', text: '-H "Authorization: ApiKey 01 ab" -v', expected: '-H "Authorization: [removed]" -v' },
      { name: 'a header in a JSON text', text: '{"authorization":"token ab","x":1}', expected: '{"authorization":[removed],"x":1}' },
      { name: 'a cookie', text: 'Set-Cookie: session=ab; id=cd\nx', expected: 'Set-Cookie: [removed]\nx' },
      { name: 'the start of a header', text: 'sent basic YW5uOnBhc3M= to it', expected: 'sent basic [removed] to it' },
      {
        name: 'the header of Trello',
        text: 'OAuth oauth_consumer_key="abc", oauth_token="def"',
        expected: 'OAuth oauth_consumer_key=[removed], oauth_token=[removed]',
      },
      {
        name: 'a JSON text',
        text: '{"apiKey":"abc def","name":"shop","refresh_token": "ghi"}',
        expected: '{"apiKey":[removed],"name":"shop","refresh_token": [removed]}',
      },
      {
        name: 'a JSON text in another one',
        text: '{"body":"{\\"password\\":\\"abc\\"}"}',
        expected: '{"body":"{\\"password\\":[removed]}"}',
      },
      {
        name: 'a variable',
        text: 'OPENROUTER_API_KEY=abc FIGMA_TOKEN=def x',
        expected: 'OPENROUTER_API_KEY=[removed] FIGMA_TOKEN=[removed] x',
      },
      { name: 'a personal token', text: 'GITHUB_PAT=abc x', expected: 'GITHUB_PAT=[removed] x' },
      { name: 'an address inside another one', text: '?next=%2Fx%3Faccess_token%3Dabc', expected: '?next=%2Fx%3Faccess_token%3D[removed]' },
      {
        name: 'the signature of an address',
        text: '/img.png?sig=ab%2F&w=1&signature=cd',
        expected: '/img.png?sig=[removed]&w=1&signature=[removed]',
      },
      { name: 'an argument', text: 'gh login --with-token abc --json id', expected: 'gh login --with-token [removed] --json id' },
      { name: 'an argument in quotes', text: '--password "a b" --x', expected: '--password [removed] --x' },
      {
        name: 'an argument with a long name',
        text: '--the-very-long-name-of-an-api-token abc',
        expected: '--the-very-long-name-of-an-api-token [removed]',
      },
      { name: 'a list of arguments', text: '["--api-token","abc def","--x"]', expected: '["--api-token",[removed],"--x"]' },
      {
        name: 'a private key',
        text: 'a -----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY----- b',
        expected: 'a [removed] b',
      },
      {
        name: 'a PGP key',
        text: 'a -----BEGIN PGP PRIVATE KEY BLOCK-----\nlQOY\n-----END PGP PRIVATE KEY BLOCK----- b',
        expected: 'a [removed] b',
      },
      { name: 'a private key cut short', text: 'a -----BEGIN PRIVATE KEY-----\nMIIE', expected: 'a [removed]' },
    ],
    ({ text, expected }) => {
      const cleaned = remove(text);

      assert.equal(cleaned, expected);
    },
  );

  itParam(
    'tells each name of a secret: ${value}',
    [
      ...['token', 'secret', 'password', 'passwd', 'passphrase', 'credential', 'api_key', 'apiKey', 'api key', 'access-key'],
      ...['private_key', 'client_key', 'consumer_key', 'signing_key', 'GITHUB_PAT'],
    ],
    (name) => {
      const cleaned = remove(`${name}: abc, next`);

      assert.equal(cleaned, `${name}: [removed], next`);
    },
  );

  itParam(
    'tells the key of a service in the middle of a sentence: ${value.service}',
    [
      { service: 'GitHub', key: join('gh', 'p_AbCdEfGhIjKlMnOpQrStUv0123456789abcd') },
      { service: 'the sign-in of gh', key: join('gh', 'o_AbCdEfGhIjKlMnOpQrStUv0123456789abcd') },
      { service: 'an app of GitHub', key: join('gh', 's_AbCdEfGhIjKlMnOpQrStUv0123456789abcd') },
      { service: 'GitHub, fine-grained', key: join('github', '_pat_11ABCDEFG0abcdefghij_KLMNOPQRST') },
      { service: 'GitLab', key: join('gl', 'pat-AbCdEfGhIjKlMnOpQrSt') },
      { service: 'Anthropic', key: join('sk', '-ant-api03-AbCd_EfGh-IjKlMnOpQrSt') },
      { service: 'OpenAI', key: join('sk', '-proj-AbCd_EfGh-IjKlMnOpQrSt') },
      { service: 'DeepSeek', key: join('sk', '-0123456789abcdef0123456789abcdef') },
      { service: 'Groq', key: join('gs', 'k_AbCdEfGhIjKlMnOpQrStUvWx') },
      { service: 'Hugging Face', key: join('h', 'f_AbCdEfGhIjKlMnOpQrStUvWx') },
      { service: 'npm', key: join('np', 'm_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789') },
      { service: 'OpenRouter', key: join('sk', '-or-v1-0123456789abcdef0123456789abcdef') },
      { service: 'xAI', key: join('xai', '-AbCdEfGhIjKlMnOpQrSt') },
      { service: 'Google', key: join('AI', 'zaSyA-1234567890abcdefghijklmnopqrstu') },
      { service: 'Google, new', key: join('AQ', '.Ab8RN6I_abcdefghijklmnop-qrst') },
      { service: 'a Google account', key: join('ya', '29.a0AfH6SMBx-abcdef.ghij_klmn') },
      { service: 'a Google client', key: join('GOC', 'SPX-abcdefghijklmnop') },
      { service: 'Figma', key: join('fig', 'd_AbCdEfGh-IjKlMnOp_QrStUv') },
      { service: 'Figma, by its sign-in', key: join('fig', 'u_AbCdEfGh-IjKlMnOp_QrStUv') },
      { service: 'Atlassian', key: join('ATA', 'TT3xFfGF0abcdef-ghij_klmn=1A2B3C4D') },
      { service: 'Trello', key: join('AT', 'TA0123456789abcdef0123456789abcdef0123456789abcdef') },
      { service: 'Slack', key: join('xo', 'xb-123456789012-abcdefghij') },
      { service: 'AWS', key: join('AK', 'IAIOSFODNN7EXAMPLE') },
      { service: 'AWS, for a time', key: join('AS', 'IAIOSFODNN7EXAMPLE') },
      { service: 'a JWT without a signature', key: join('ey', 'JhbGciOiJub25lIn0.eyJzdWIiOiIxMjM0In0') },
      { service: 'a JWT', key: join('ey', 'JhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abc-DEF_123') },
    ],
    ({ key }) => {
      const cleaned = remove(`Incorrect value provided: "${key}". Try again.`);

      assert.equal(cleaned, 'Incorrect value provided: "[removed]". Try again.');
    },
  );

  it('tells a key that a line break of a JSON text comes before', () => {
    const cleaned = remove(`{"message":"Refused:\\n${join('gh', 'p_AbCdEfGhIjKlMnOpQrStUv0123456789abcd')}"}`);

    assert.equal(cleaned, '{"message":"Refused:\\n[removed]"}');
  });

  itParam(
    'leaves an ordinary text as it is: ${value}',
    [
      'No scheduled task with id 0d9f7c1e-7f5a-4b8e-9d0c-2f5d7f0f9a11.',
      'fatal: bad object 617c8e3b0f1d2c3b4a5968778695a4b3c2d1e0f9',
      'A saved secret cannot be decrypted with the system keychain: Error',
      'git@github.com:acme/shop.git does not appear to be a git repository',
      'connect ECONNREFUSED 127.0.0.1:11434',
      'Basic authentication is off, and the bearer of this ticket left',
      '    at update (file:///opt/devaim/resources/app.asar/out/main/main.js:9311:23)',
      'https://github.com/acme/shop/issues/101?ref=dev#issuecomment-1',
      'The disk-task-risk-of-a-very-long-branch-name-that-is-ordinary has gone',
      'The agent used 1200 tokens: the limit is 4096',
      'The branch sk-1234-add-the-login-page of the project has gone',
      'GET http://localhost:4873/@acme/shop - not found, see https://registry.npmjs.org/@acme/shop',
      'npm_config_user_agent_of_this_computer_is_missing',
    ],
    (text) => {
      const cleaned = remove(text);

      assert.equal(cleaned, text);
    },
  );
});

describe('the value of a secret', () => {
  it('is removed wherever it is, once devaim read it, and as an address holds it', () => {
    const secrets = createSecretRemover({ homedir: HOMEDIR });

    const remembered = secrets.remember('p+ss/w0rd');

    assert.deepEqual(
      { remembered, cleaned: secrets.remove('Invalid memory p+ss/w0rd.md, then ?q=p%2Bss%2Fw0rd&x=1') },
      { remembered: 'p+ss/w0rd', cleaned: 'Invalid memory [removed].md, then ?q=[removed]&x=1' },
    );
  });

  it('is removed each time that it comes back', () => {
    const secrets = createSecretRemover({ homedir: HOMEDIR });
    secrets.remember('abcd1234');

    const cleaned = secrets.remove('abcd1234, then abcd1234\nand abcd1234');

    assert.equal(cleaned, '[removed], then [removed]\nand [removed]');
  });

  it('is removed as a JSON text holds it', () => {
    const secrets = createSecretRemover({ homedir: HOMEDIR });
    secrets.remember('ab"cd\\1234');

    const cleaned = secrets.remove(JSON.stringify({ message: 'It got ab"cd\\1234' }));

    assert.equal(cleaned, '{"message":"It got [removed]"}');
  });

  it('is removed whole when it holds another one, whichever came first', () => {
    const secrets = createSecretRemover({ homedir: HOMEDIR });
    for (const value of ['abcd1234', 'abcd1234-efgh-5678', 'efgh-5678']) secrets.remember(value);

    const cleaned = secrets.remove('It got abcd1234-efgh-5678 and abcd1234');

    assert.equal(cleaned, 'It got [removed] and [removed]');
  });

  it('is removed without the spaces that came with it when the user pasted it', () => {
    const secrets = createSecretRemover({ homedir: HOMEDIR });

    const remembered = secrets.remember(' abcd1234\n');

    assert.deepEqual(
      { remembered, cleaned: secrets.remove('The key abcd1234 is refused') },
      { remembered: ' abcd1234\n', cleaned: 'The key [removed] is refused' },
    );
  });

  it('is removed once, also where its shape or its name tells it', () => {
    const secrets = createSecretRemover({ homedir: HOMEDIR });
    secrets.remember('abcd1234');

    const cleaned = secrets.remove('token=abcd1234&x=1 {"password": "abcd1234"} Authorization: Bearer abcd1234');

    assert.equal(cleaned, 'token=[removed]&x=1 {"password": [removed]} Authorization: [removed]');
  });

  it('is not searched when it is missing, or as short as a word', () => {
    const secrets = createSecretRemover({ homedir: HOMEDIR });

    const remembered = [null, '', 'project'].map((value) => secrets.remember(value));

    assert.deepEqual(
      { remembered, cleaned: secrets.remove('The project is null') },
      { remembered: [null, '', 'project'], cleaned: 'The project is null' },
    );
  });

  it('comes from the variables whose name says that they hold one', () => {
    const values = listSecretVariables({
      ...{ TRELLO_TOKEN: 'a', OPENAI_API_KEY: 'b', client_secret: 'c', PGPASSWORD: 'd' },
      ...{ PATH: 'e', TOKEN_LIMIT: 'f', KEYBOARD: 'g', EMPTY_TOKEN: '', MISSING_TOKEN: undefined },
    });

    assert.deepEqual(values, ['a', 'b', 'c', 'd']);
  });
});

describe('what an error quotes', () => {
  itParam(
    'goes when no case handles a value that can hold a text: ${value.expected}',
    [
      { value: { type: 'image-note', text: 'The salary of Bob' }, expected: 'No case handles {"type":"image-note"…' },
      { value: { text: 'The salary of Bob', type: 'image-note' }, expected: 'No case handles {…' },
      { value: ['The salary of Bob'], expected: 'No case handles […' },
      { value: 'missed', expected: 'No case handles "missed".' },
    ],
    ({ value, expected }) => {
      const cleaned = remove(new UnreachableCaseError(value as never).message);

      assert.equal(cleaned, expected);
    },
  );

  // The editor of Markdown says so, with the start of the document.
  it('goes when the editor refuses a document', () => {
    const cleaned = remove('RangeError: Invalid content for node doc: <"The salary of Bob", br>\n    at check (index.js:3:1)');

    assert.equal(cleaned, 'RangeError: Invalid content for node doc\n    at check (index.js:3:1)');
  });

  itParam(
    'goes when JSON.parse() quotes a text: ${value}',
    ['Hello, this is the text of a document', '{"a": 1, "title": The words of an issue}', 'Say "hi"', 'short\ntext', 'undefined'],
    (document) => {
      const message = readJsonError(document);

      const cleaned = remove(`The settings cannot be read: ${message}, in "settings.json"`);

      assert.match(
        cleaned,
        /^The settings cannot be read: (?:Unexpected token in a text that is not valid JSON|A text is not valid JSON), in "settings\.json"$/,
      );
    },
  );

  it('stays when it says a place only', () => {
    const message = readJsonError('{"a": "words" oops}');

    const cleaned = remove(message);

    assert.equal(cleaned, message);
  });
});

describe('the home folder', () => {
  it('becomes ~, in a path and in an address, but not in the name of another folder', () => {
    const text = `open '${HOMEDIR}/shop/a.ts', ${HOMEDIR}, /api?directory=%2Fhome%2Fann.lee%2Fshop, /home/ann.leeds/b.ts, /home/annXlee/c.ts`;

    const cleaned = remove(text);

    assert.equal(cleaned, "open '~/shop/a.ts', ~, /api?directory=~%2Fshop, /home/ann.leeds/b.ts, /home/annXlee/c.ts");
  });

  it('is not the start of the name of another user', () => {
    const cleaned = createSecretRemover({ homedir: '/home/ann' }).remove('open /home/ann.lee/a.ts and /home/ann-lee/a.ts');

    assert.equal(cleaned, 'open /home/ann.lee/a.ts and /home/ann-lee/a.ts');
  });

  it('becomes ~ at the end of a sentence, and in the name that Claude Code gives to the folder of a project', () => {
    const cleaned = remove(`Cannot open ${HOMEDIR}. See ~/.claude/projects/-home-ann-lee-shop/a.jsonl`);

    assert.equal(cleaned, 'Cannot open ~. See ~/.claude/projects/~-shop/a.jsonl');
  });

  itParam('is not searched when it is no folder of a user: "${value}"', ['', '/'], (homedir) => {
    const cleaned = createSecretRemover({ homedir }).remove('open / then /etc/hosts');

    assert.equal(cleaned, 'open / then /etc/hosts');
  });
});

describe('a long text', () => {
  itParam(
    'is read in a moment: ${value.name}',
    [
      { name: 'one long word', text: 'a'.repeat(64_000) },
      { name: 'many short words', text: 'a.'.repeat(32_000) },
      { name: 'many names of secrets', text: 'token '.repeat(10_000) },
      { name: 'many dashes', text: '-'.repeat(64_000) },
      { name: 'many quotes', text: '"'.repeat(64_000) },
      { name: 'many addresses', text: 'a://'.repeat(16_000) },
      { name: 'many addresses with a password', text: 'a://b:'.repeat(10_000) },
      { name: 'many starts of a JWT', text: 'eyJ-'.repeat(16_000) },
      { name: 'many arguments', text: '--a-'.repeat(16_000) },
    ],
    ({ text }) => {
      const start = performance.now();

      remove(text);

      assert.ok(performance.now() - start < 1_000, `It took ${Math.round(performance.now() - start)} ms.`);
    },
  );
});

function readJsonError(document: string): string {
  try {
    JSON.parse(document);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('This text is valid JSON.');
}
