import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { openSettingsSection } from '#e2e-support/settings-steps.ts';
import { buildUnpackedAppPath } from '#main/shared/infrastructure/unpacked-app-path.ts';
import { createBundledSkills } from '#main/skills/infrastructure/bundled-skills.ts';
import type { ReviewScenario } from '../review-kit.ts';

const ROOT_DIRECTORY = path.join(import.meta.dirname, '..', '..', '..');
const PACKAGED_APP_PATH = path.join(ROOT_DIRECTORY, 'release', 'mac-arm64', 'devaim.app', 'Contents', 'Resources', 'app.asar');
const PACKAGING_LOG = path.join(ROOT_DIRECTORY, 'review-output', '36-unpacked-skills', 'packaging.log');
const FUNDAMENTALS = ['investigation-fundamentals', 'feature-fundamentals', 'dri-fundamentals'];

export const scenario: ReviewScenario = {
  issue: 36,
  title: 'The agent cannot read the skills shipped with the packaged app',
  setup: [
    'The app is packaged for macOS arm64 with `electron-builder --mac dir`, the build of the release without its DMG. It replaces `release/mac-arm64/devaim.app`, and its output goes to `packaging.log`.',
    'The checks run with plain Node, as OpenCode reads files: Node does not see inside `app.asar`, unlike Electron.',
  ],
  notes: [],
  launch: {},
  accessibility: { label: 'Settings → Skills', open: openSkills, selector: '.settings-section' },
  cases: [
    {
      name: 'The fallback gives the agent a path it can read',
      steps: 'Package the app, then ask devaim for the copy shipped with the app of each fundamentals skill, and read its `SKILL.md`.',
      expected: 'devaim finds each copy under `app.asar.unpacked`, and each file reads.',
      isIssueTest: true,
      async run() {
        const log = fs.openSync(PACKAGING_LOG, 'w');
        execFileSync('npx', ['electron-builder', '--mac', 'dir', '--arm64'], { cwd: ROOT_DIRECTORY, stdio: ['ignore', log, log] });
        fs.closeSync(log);
        const bundledSkills = createBundledSkills({ appPath: () => PACKAGED_APP_PATH });
        for (const name of FUNDAMENTALS) {
          const skillPath = bundledSkills.findBundledSkillPath(name);
          if (!skillPath) throw new Error(`devaim finds no readable copy of ${name} in the packaged app.`);
          if (!skillPath.includes('app.asar.unpacked')) throw new Error(`${skillPath} is inside the archive.`);
          if (!fs.readFileSync(skillPath, 'utf8').startsWith(`---\nname: ${name}\n`)) {
            throw new Error(`${skillPath} does not hold ${name}.`);
          }
        }
      },
    },
    {
      name: 'Why the old path failed',
      steps: 'Read the same file at the path devaim gave before, inside `app.asar`.',
      expected: 'The read fails with `ENOTDIR`: plain Node cannot see inside the archive. This shows the bug, it does not test the fix.',
      async run() {
        try {
          fs.readFileSync(path.join(PACKAGED_APP_PATH, 'skills', 'investigation-fundamentals', 'SKILL.md'), 'utf8');
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOTDIR') return;
          throw error;
        }
        throw new Error('The file inside app.asar could be read.');
      },
    },
    {
      name: 'The mirrored skills stay out of the app',
      steps: 'Look for `skills/mirrored` in the unpacked folder.',
      expected: 'It is not there.',
      async run() {
        if (fs.existsSync(path.join(buildUnpackedAppPath(PACKAGED_APP_PATH), 'skills', 'mirrored'))) {
          throw new Error('The app ships skills/mirrored.');
        }
      },
    },
  ],
};

async function openSkills(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, 'Skills');
  await devaim.page.getByRole('list', { name: 'Skills of Bug investigation' }).waitFor();
}
