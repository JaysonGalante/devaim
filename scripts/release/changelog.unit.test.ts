import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { extractReleaseNotes, prepareRelease } from './changelog.ts';

const RELEASED = '## [0.1.0] - 2026-12-13\n\nFirst release.\n\n[0.1.0]: ../../releases/tag/v0.1.0\n';

describe('prepareRelease', () => {
  it('moves the unreleased entries under the new version, with its date and link', () => {
    const changelog = `# Changelog\n\n## [Unreleased]\n\n### Added\n\n- Themes.\n\n${RELEASED}`;

    const release = prepareRelease({ changelog, currentVersion: '0.1.0', date: '2026-12-20' });

    assert.deepEqual(release, {
      version: '0.2.0',
      changelog:
        '# Changelog\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-20\n\n### Added\n\n- Themes.\n\n## [0.1.0] - 2026-12-13\n\nFirst release.\n\n[0.2.0]: ../../releases/tag/v0.2.0\n[0.1.0]: ../../releases/tag/v0.1.0\n',
    });
  });

  itParam(
    'gives ${value.expected} from ${value.currentVersion} when the unreleased sections are ${value.label}',
    [
      { label: 'fixes only', currentVersion: '0.1.3', sections: '### Fixed\n\n- A crash.\n', expected: '0.1.4' },
      {
        label: 'fixes, then additions',
        currentVersion: '0.1.3',
        sections: '### Fixed\n\n- A crash.\n\n### Added\n\n- Themes.\n',
        expected: '0.2.0',
      },
      { label: 'changes', currentVersion: '0.1.3', sections: '### Changed\n\n- A wording.\n', expected: '0.2.0' },
    ],
    ({ currentVersion, sections, expected }) => {
      const changelog = `## [Unreleased]\n\n${sections}\n${RELEASED}`;

      const release = prepareRelease({ changelog, currentVersion, date: '2026-12-20' });

      assert.equal(release?.version, expected);
    },
  );

  itParam(
    'releases nothing when the unreleased section ${value.label}',
    [
      { label: 'is empty', sections: '' },
      { label: 'only has empty headings', sections: '### Added\n\n### Fixed\n' },
    ],
    ({ sections }) => {
      const changelog = `## [Unreleased]\n\n${sections}\n${RELEASED}`;

      const release = prepareRelease({ changelog, currentVersion: '0.1.0', date: '2026-12-20' });

      assert.equal(release, null);
    },
  );

  it('leaves the empty headings out of the release', () => {
    const changelog = `## [Unreleased]\n\n### Added\n\n### Fixed\n\n- A crash.\n\n${RELEASED}`;

    const release = prepareRelease({ changelog, currentVersion: '0.1.0', date: '2026-12-20' });

    assert.equal(extractReleaseNotes(release?.changelog ?? '', '0.1.1'), '### Fixed\n\n- A crash.');
  });

  it('refuses entries outside a ### section, instead of releasing nothing', () => {
    const changelog = `## [Unreleased]\n\n- Themes.\n\n${RELEASED}`;

    const act = () => prepareRelease({ changelog, currentVersion: '0.1.0', date: '2026-12-20' });

    assert.throws(act, /"- Themes\." outside a ### section/);
  });

  it('finds the Unreleased heading on its own line, even when the intro names it', () => {
    const changelog = `# Changelog\n\nNew entries go under \`## [Unreleased]\`.\n\n## [Unreleased]\n\n### Added\n\n- Themes.\n\n${RELEASED}`;

    const release = prepareRelease({ changelog, currentVersion: '0.1.0', date: '2026-12-20' });

    assert.equal(release?.version, '0.2.0');
  });

  it('adds the link references when the changelog has none', () => {
    const changelog = '## [Unreleased]\n\n### Added\n\n- Themes.\n';

    const release = prepareRelease({ changelog, currentVersion: '0.1.0', date: '2026-12-20' });

    assert.equal(
      release?.changelog,
      '## [Unreleased]\n\n## [0.2.0] - 2026-12-20\n\n### Added\n\n- Themes.\n\n[0.2.0]: ../../releases/tag/v0.2.0\n',
    );
  });
});

describe('extractReleaseNotes', () => {
  it('gives the entries of a version, without its heading or the next version', () => {
    const changelog = `## [Unreleased]\n\n## [0.2.0] - 2026-12-20\n\n### Added\n\n- Themes.\n\n${RELEASED}`;

    const notes = extractReleaseNotes(changelog, '0.2.0');

    assert.equal(notes, '### Added\n\n- Themes.');
  });

  it('gives the entries of the oldest version, without the link references below it', () => {
    const notes = extractReleaseNotes(`## [Unreleased]\n\n${RELEASED}`, '0.1.0');

    assert.equal(notes, 'First release.');
  });
});
