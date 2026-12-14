import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildTitleBarOptions } from './title-bar.ts';

describe('buildTitleBarOptions', () => {
  it('hides the title bar behind the traffic lights on macOS', () => {
    const options = buildTitleBarOptions('darwin');

    assert.deepEqual(options, { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 14 } });
  });

  it('keeps the standard title bar on Linux', () => {
    const options = buildTitleBarOptions('linux');

    assert.deepEqual(options, {});
  });
});
