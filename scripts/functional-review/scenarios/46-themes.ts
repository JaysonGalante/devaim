import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeContrast } from '#e2e-support/contrast.ts';
import { type DevaimSession, readFirstWindowBackground } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from '#e2e-support/project-steps.ts';
import { chooseTheme, openSettingsSection } from '#e2e-support/settings-steps.ts';
import { type ReviewScenario, runAccessibilityCheck } from '../review-kit.ts';

type Scheme = 'dark' | 'light';

const CAPTURE_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'help-images', 'capture.ts');
const FEATURE_ISSUE_TITLE = 'Bulk unlock of path steps';
const BUG_ISSUE_TITLE = 'CSV invite ignores the new users limit';
const BACKGROUNDS: Record<Scheme, string> = { dark: 'rgb(30, 31, 34)', light: 'rgb(247, 248, 250)' };
const WINDOW_BACKGROUNDS: Record<Scheme, string> = { dark: '#1E1F22', light: '#F7F8FA' };
const WCAG_AA_NON_TEXT_CONTRAST = 3;

let systemScheme: Scheme | undefined;

export const scenario: ReviewScenario = {
  issue: 46,
  title: 'Offer light and dark themes that follow the system',
  setup: [
    'devaim starts on demo data with no saved theme, so it uses the default, **System**. The other reviews start in the dark theme.',
    'Playwright leaves the color scheme to devaim, so the window shows the theme devaim applies.',
  ],
  notes: [],
  launch: { settings: { theme: undefined } },
  accessibility: { label: 'the whole window on Settings → Appearance, in the dark theme', open: openDarkAppearance, selector: '#app' },
  cases: [
    {
      name: 'Settings → Appearance offers System, Dark and Light, with System by default',
      steps: 'Open **Settings → Appearance**.',
      expected: 'Three choices, **System**, **Dark** and **Light**, under **Theme**. **System** is selected.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openSettingsSection(devaim, 'Appearance');
        const choices = await devaim.page
          .getByRole('group', { name: 'Theme' })
          .getByRole('radio')
          .evaluateAll((inputs) =>
            inputs.map((input) => `${input.closest('label')?.textContent}${(input as HTMLInputElement).checked ? ' (selected)' : ''}`),
          );
        if (choices.join(', ') !== 'System (selected), Dark, Light') throw new Error(`The choices are ${choices.join(', ')}.`);
        await capture('1-appearance-system', devaim.page.locator('main.workspace-host'));
      },
    },
    {
      name: 'System follows the theme of the system, live',
      steps:
        'Keep **System**. Compare the theme with the one of macOS, then switch the color scheme the window sees, as when the macOS appearance changes.',
      expected: 'devaim shows the macOS theme, then repaints in the other theme at once, with no reload.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const isSystemDark = await devaim.app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors);
        systemScheme = isSystemDark ? 'dark' : 'light';
        const otherScheme: Scheme = isSystemDark ? 'light' : 'dark';
        await assertPageBackground(devaim, systemScheme);
        await devaim.page.evaluate(() => Object.assign(window, { isSamePage: true }));
        await devaim.page.emulateMedia({ colorScheme: otherScheme });
        try {
          await assertPageBackground(devaim, otherScheme);
          if (!(await devaim.page.evaluate(() => 'isSamePage' in window))) throw new Error('The page reloaded.');
          await capture(`2-system-turns-${otherScheme}`, devaim.page.locator('main.workspace-host'));
        } finally {
          await devaim.page.emulateMedia({ colorScheme: null });
        }
      },
    },
    {
      name: 'Dark repaints the app at once',
      steps: 'Choose **Dark**.',
      expected: 'The app and the window behind it turn dark, with no reload.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await chooseTheme(devaim, 'dark');
        await assertPageBackground(devaim, 'dark');
        await assertWindowBackground(devaim, 'dark');
        await capture('3-settings-dark', devaim.page.locator('main.workspace-host'));
      },
    },
    {
      name: 'The main screens in the dark theme',
      steps: 'Create a feature project from the issue #103, open its **Shell**, then open **New project** and cancel.',
      expected: 'The workspace, the terminal and the dialog keep the dark look of the help screenshots.',
      async run({ devaim, capture }) {
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
        await capture('4-workspace-dark');
        await openShell(devaim);
        await capture('4-terminal-dark', devaim.page.locator('.terminal-panel:visible'));
        await inspectNewProjectDialog(devaim, () => capture('4-dialog-dark', devaim.page.locator('dialog.dialog')));
      },
    },
    {
      name: 'The terminals follow the theme',
      steps:
        'With the **Agent** and **Shell** terminals of the feature project running, choose **Light** in Settings, then come back to the project.',
      expected: 'Both running terminals are repainted in the light colors, with their sessions still running.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const terminals = await devaim.page
          .locator('.project-workspace:visible .terminal-screen .xterm-scrollable-element')
          .elementHandles();
        if (terminals.length < 2) throw new Error(`The project shows ${terminals.length} terminals, not 2.`);
        await chooseTheme(devaim, 'light');
        await findSidebarProject(devaim, FEATURE_ISSUE_TITLE).click();
        const backgrounds = await Promise.all(
          terminals.map((terminal) => terminal.evaluate((element) => getComputedStyle(element as Element).backgroundColor)),
        );
        if (backgrounds.some((background) => background !== BACKGROUNDS.light)) {
          throw new Error(`The terminals are ${backgrounds.join(' and ')}.`);
        }
        await capture('5-terminal-light', devaim.page.locator('.terminal-panel:visible'));
      },
    },
    {
      name: 'Every text and control meets WCAG 2.2 AA in the light theme',
      steps:
        'In the light theme, run axe-core on the feature workspace with its terminal, on **Settings → Appearance** and on the **New project** dialog.',
      expected: 'No violation on any of them. A unit test checks the contrast of the token pairs of both themes.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const violations: string[] = [];
        const collectViolations = async (label: string, selector: string) =>
          violations.push(...(await runAccessibilityCheck(devaim, selector)).map((violation) => `${violation.id} in ${label}`));
        await capture('6-workspace-light');
        await collectViolations('the workspace', '#app');
        await openSettingsSection(devaim, 'Appearance');
        await capture('6-settings-light', devaim.page.locator('main.workspace-host'));
        await collectViolations('Settings', '#app');
        await inspectNewProjectDialog(devaim, async () => {
          await capture('6-dialog-light', devaim.page.locator('dialog.dialog'));
          await collectViolations('the dialog', 'dialog.dialog');
        });
        if (violations.length > 0) throw new Error(`axe-core finds ${violations.join(', ')}.`);
      },
    },
    {
      name: 'Focus rings, input borders and type colors reach 3:1 in the light theme',
      steps:
        'In the light theme, open **Settings → Local models**, press Tab from **Model to download** to **Download**, and measure the focus ring, the border of the field and the type marker of the project in the sidebar.',
      expected: 'Each one reaches 3:1 against what it sits on.',
      isIssueTest: true,
      async run({ devaim }) {
        await openSettingsSection(devaim, 'Local models');
        const modelField = devaim.page.getByLabel('Model to download');
        await modelField.focus();
        await devaim.page.keyboard.press('Tab');
        const download = devaim.page.getByRole('button', { name: 'Download', exact: true });
        const measures = [
          {
            label: 'the focus ring',
            ...(await download.evaluate((button) => ({
              color: getComputedStyle(button).outlineColor,
              background: getComputedStyle(button.closest('.card') ?? document.body).backgroundColor,
            }))),
          },
          {
            label: 'the border of the field',
            ...(await modelField.evaluate((field) => ({
              color: getComputedStyle(field).borderTopColor,
              background: getComputedStyle(field.closest('.card') ?? document.body).backgroundColor,
            }))),
          },
          {
            label: 'the type marker',
            ...(await devaim.page
              .locator('.sidebar .type-marker')
              .first()
              .evaluate((marker) => ({
                color: getComputedStyle(marker).backgroundColor,
                background: getComputedStyle(marker.closest('.sidebar') ?? document.body).backgroundColor,
              }))),
          },
        ];
        const failures = measures
          .map(({ label, color, background }) => ({ label, contrast: computeContrast(color, background) }))
          .filter(({ contrast }) => contrast < WCAG_AA_NON_TEXT_CONTRAST);
        if (failures.length > 0) {
          throw new Error(failures.map(({ label, contrast }) => `${label} is at ${contrast.toFixed(2)}:1`).join(', '));
        }
      },
    },
    {
      name: 'The choice survives a restart, with no flash',
      steps: 'Choose the theme opposite to the one of macOS, quit devaim and start it again on the same data.',
      expected: 'The window has the background of the chosen theme when its page starts loading, and the app starts in that theme.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        if (!systemScheme) throw new Error('The theme of macOS is unknown: the case that reads it did not run.');
        const scheme: Scheme = systemScheme === 'dark' ? 'light' : 'dark';
        await chooseTheme(devaim, scheme);
        await devaim.restart();
        const firstWindowBackground = await readFirstWindowBackground(devaim.app);
        if (firstWindowBackground !== WINDOW_BACKGROUNDS[scheme]) {
          throw new Error(`The window started ${firstWindowBackground}, not the ${scheme} ${WINDOW_BACKGROUNDS[scheme]}.`);
        }
        await assertPageBackground(devaim, scheme);
        await capture(`8-after-restart-${scheme}`);
      },
    },
    {
      name: 'The help screenshots stay in the dark theme',
      steps: 'Read the settings that `scripts/help-images/capture.ts` gives devaim.',
      expected: "They set `theme: 'dark'`, so `npm run docs:images` captures the dark theme even on a light system.",
      isIssueTest: true,
      async run() {
        const captureScript = fs.readFileSync(CAPTURE_SCRIPT, 'utf8');
        if (!captureScript.includes("theme: 'dark'")) throw new Error('The capture script does not set the dark theme.');
      },
    },
  ],
};

async function openDarkAppearance(devaim: DevaimSession): Promise<void> {
  await chooseTheme(devaim, 'dark');
}

async function openShell(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('tab', { name: 'Shell' }).click();
  await devaim.page.locator('.terminal-panel:visible .xterm').waitFor();
}

async function inspectNewProjectDialog(devaim: DevaimSession, inspect: () => Promise<void>): Promise<void> {
  await startNewProject(devaim);
  await devaim.page
    .locator('dialog.dialog')
    .getByRole('button', { name: new RegExp(`^${BUG_ISSUE_TITLE}`) })
    .first()
    .waitFor();
  await inspect();
  await devaim.page.locator('dialog.dialog').getByRole('button', { name: 'Cancel' }).click();
  await devaim.page.locator('dialog').waitFor({ state: 'detached' });
}

async function assertPageBackground(devaim: DevaimSession, scheme: Scheme): Promise<void> {
  const background = await devaim.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  if (background !== BACKGROUNDS[scheme]) throw new Error(`The page is ${background}, not the ${scheme} ${BACKGROUNDS[scheme]}.`);
}

async function assertWindowBackground(devaim: DevaimSession, scheme: Scheme): Promise<void> {
  const background = await devaim.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getBackgroundColor());
  if (background !== WINDOW_BACKGROUNDS[scheme])
    throw new Error(`The window is ${background}, not the ${scheme} ${WINDOW_BACKGROUNDS[scheme]}.`);
}
