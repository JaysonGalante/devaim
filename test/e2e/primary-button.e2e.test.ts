import assert from 'node:assert/strict';
import { after, describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { computeContrast, readColors } from './support/contrast.ts';
import { launchDevaim } from './support/launch-devaim.ts';
import { openSettingsSection } from './support/settings-steps.ts';

const WCAG_AA_TEXT_CONTRAST = 4.5;
const THEMES = [
  { theme: 'dark', rest: 'rgb(74, 201, 148)', hover: 'rgb(109, 214, 170)' },
  { theme: 'light', rest: 'rgb(19, 122, 79)', hover: 'rgb(14, 106, 67)' },
] as const;

describe('primary button', () => {
  itParam('keeps its label at 4.5:1 on the brand green in the ${value.theme} theme, at rest and on hover', THEMES, async (expected) => {
    const devaim = await launchDevaim({ settings: { theme: expected.theme } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Local models');
    const download = devaim.page.getByRole('button', { name: 'Download', exact: true });

    const rest = await readColors(download);
    await download.hover();
    const hover = await readColors(download);

    assert.deepEqual([rest.background, hover.background], [expected.rest, expected.hover]);
    for (const { label, background } of [rest, hover]) {
      const contrast = computeContrast(label, background);
      assert.ok(contrast >= WCAG_AA_TEXT_CONTRAST, `${label} on ${background}: ${contrast.toFixed(2)}:1`);
    }
  });
});
