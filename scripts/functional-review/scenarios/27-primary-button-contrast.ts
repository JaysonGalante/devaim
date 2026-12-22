import { computeContrast, computeLabelContrast, readColors } from '#e2e-support/contrast.ts';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { openSettingsSection } from '#e2e-support/settings-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const WCAG_AA_TEXT_CONTRAST = 4.5;
const WCAG_AA_NON_TEXT_CONTRAST = 3;

export const scenario: ReviewScenario = {
  issue: 27,
  title: 'Primary buttons fall below the WCAG AA contrast',
  setup: ['devaim starts on demo data, with the fake Ollama running, so **Settings → Local models** shows its **Download** button.'],
  notes: [],
  launch: {},
  accessibility: { label: 'Settings → Local models', open: openLocalModels, selector: '.settings-section' },
  cases: [
    {
      name: 'The label of a primary button reaches 4.5:1',
      steps: 'Open **Settings → Local models** and measure the white label of **Download** against its blue.',
      expected: 'At least 4.5:1. It was 3.32:1.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openLocalModels(devaim);
        await assertLabelContrast(devaim, 'at rest');
        await capture('1-download-at-rest', devaim.page.locator('.settings-section:visible .card').filter({ hasText: 'Download a model' }));
      },
    },
    {
      name: 'It keeps 4.5:1 on hover',
      steps: 'Point at **Download**.',
      expected: 'The blue darkens, so the hover shows, and the label stays at 4.5:1 or more.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const restBackground = (await readColors(findDownloadButton(devaim))).background;
        await findDownloadButton(devaim).hover();
        const hoverBackground = (await readColors(findDownloadButton(devaim))).background;
        if (hoverBackground === restBackground) throw new Error('The blue does not change on hover.');
        await assertLabelContrast(devaim, 'on hover');
        await capture(
          '2-download-on-hover',
          devaim.page.locator('.settings-section:visible .card').filter({ hasText: 'Download a model' }),
        );
      },
    },
    {
      name: 'The focus ring stays visible around the button',
      steps: 'Press Tab from the model field to **Download**.',
      expected: 'The focus ring shows around the button, at 3:1 or more against the card it sits on.',
      isIssueTest: true,
      async run({ devaim }) {
        await devaim.page.getByLabel('Model to download').focus();
        await devaim.page.keyboard.press('Tab');
        const { outlineColor, outlineStyle, cardColor } = await findDownloadButton(devaim).evaluate((button) => ({
          outlineColor: getComputedStyle(button).outlineColor,
          outlineStyle: getComputedStyle(button).outlineStyle,
          cardColor: getComputedStyle(button.closest('.card') ?? document.body).backgroundColor,
        }));
        const contrast = computeContrast(outlineColor, cardColor);
        if (outlineStyle === 'none' || contrast < WCAG_AA_NON_TEXT_CONTRAST) {
          throw new Error(`The focus ring is ${outlineStyle} at ${contrast.toFixed(2)}:1.`);
        }
      },
    },
    {
      name: 'Primary buttons still read as the main action',
      steps: 'Open **Scheduled tasks** and look at **New task**.',
      expected: 'It keeps the accent blue, darker than before, stands out from the other buttons, and its label reaches 4.5:1.',
      async run({ devaim, capture }) {
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Scheduled tasks', exact: true }).click();
        const newTask = devaim.page.getByRole('button', { name: 'New task', exact: true });
        await newTask.waitFor();
        const contrast = await computeLabelContrast(newTask);
        if (contrast < WCAG_AA_TEXT_CONTRAST) throw new Error(`New task is at ${contrast.toFixed(2)}:1.`);
        await capture('3-new-task', devaim.page.locator('main.workspace-host'));
      },
    },
  ],
};

async function openLocalModels(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, 'Local models');
  await findDownloadButton(devaim).waitFor();
}

function findDownloadButton(devaim: DevaimSession) {
  return devaim.page.getByRole('button', { name: 'Download', exact: true });
}

async function assertLabelContrast(devaim: DevaimSession, state: string): Promise<void> {
  const contrast = await computeLabelContrast(findDownloadButton(devaim));
  if (contrast < WCAG_AA_TEXT_CONTRAST) throw new Error(`Download is at ${contrast.toFixed(2)}:1 ${state}.`);
}
