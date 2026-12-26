import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildTitleBarOptions } from './title-bar.ts';

describe('buildTitleBarOptions', () => {
  it('hides the title bar behind the traffic lights on macOS', () => {
    const options = buildTitleBarOptions('darwin');

    assert.deepEqual(options, { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 14 } });
  });

  itParam('hides the title bar and draws the window buttons over the page on ${value}', ['linux', 'win32'] as const, (platform) => {
    const options = buildTitleBarOptions(platform);

    assert.deepEqual(options, { titleBarStyle: 'hidden', titleBarOverlay: true });
  });
});
