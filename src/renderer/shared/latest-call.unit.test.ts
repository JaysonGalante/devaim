import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { trackLatestCall } from './latest-call.ts';

describe('trackLatestCall', () => {
  it('tells an older call of an owner that a newer call took over', () => {
    const owner = {};
    const isOlderCallLatest = trackLatestCall(owner);
    const isNewerCallLatest = trackLatestCall(owner);

    assert.deepEqual({ older: isOlderCallLatest(), newer: isNewerCallLatest() }, { older: false, newer: true });
  });

  it('keeps the calls of two owners apart', () => {
    const isFirstOwnerCallLatest = trackLatestCall({});
    const isSecondOwnerCallLatest = trackLatestCall({});

    assert.deepEqual({ first: isFirstOwnerCallLatest(), second: isSecondOwnerCallLatest() }, { first: true, second: true });
  });
});
