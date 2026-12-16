import { describe, expect, it } from 'vitest';
import { trackLatestCall } from './latest-call.ts';

describe('trackLatestCall', () => {
  it('tells an older call of an owner that a newer call took over', () => {
    const owner = {};
    const isOlderCallLatest = trackLatestCall(owner);
    const isNewerCallLatest = trackLatestCall(owner);

    expect({ older: isOlderCallLatest(), newer: isNewerCallLatest() }).toEqual({ older: false, newer: true });
  });

  it('keeps the calls of two owners apart', () => {
    const isFirstOwnerCallLatest = trackLatestCall({});
    const isSecondOwnerCallLatest = trackLatestCall({});

    expect({ first: isFirstOwnerCallLatest(), second: isSecondOwnerCallLatest() }).toEqual({ first: true, second: true });
  });
});
