import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { computeContrast, readColors } from './support/contrast.ts';
import { launchDevaim } from './support/launch-devaim.ts';
import { openSettingsSection } from './support/settings-steps.ts';

const WCAG_AA_TEXT_CONTRAST = 4.5;

describe('primary button', () => {
  it('keeps its label at 4.5:1 on its darker blue, at rest and on hover', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Local models');
    const download = devaim.page.getByRole('button', { name: 'Download', exact: true });

    const rest = await readColors(download);
    await download.hover();
    const hover = await readColors(download);

    assert.deepEqual([rest.background, hover.background], ['rgb(13, 99, 242)', 'rgb(11, 87, 213)']);
    for (const { label, background } of [rest, hover]) {
      const contrast = computeContrast(label, background);
      assert.ok(contrast >= WCAG_AA_TEXT_CONTRAST, `${label} on ${background}: ${contrast.toFixed(2)}:1`);
    }
  });
});
