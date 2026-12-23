import { describe, expect, it } from 'vitest';
import { h } from './dom.ts';
import { createTabGroup } from './tab-group.ts';

// Two tabs whose panels write down when they show and hide.
function setUpTabs() {
  const calls: string[] = [];
  const buildTab = (id: string) => ({
    id,
    label: id,
    create: () => ({ element: h('div'), onShow: () => calls.push(`${id} shows`), onHide: () => calls.push(`${id} hides`) }),
  });
  const tabs = createTabGroup([buildTab('files'), buildTab('tree')], { label: 'Documents', idPrefix: 'documents' });
  return { tabs, takeCalls: () => calls.splice(0) };
}

describe('createTabGroup', () => {
  it('tells a panel when another tab takes its place, but not when its own tab is picked again', () => {
    const { tabs, takeCalls } = setUpTabs();
    const onCreate = takeCalls();

    tabs.activate('tree');
    const onOther = takeCalls();
    tabs.activate('tree');

    expect({ onCreate, onOther, onSame: takeCalls() }).toEqual({
      onCreate: ['files shows'],
      onOther: ['files hides', 'tree shows'],
      onSame: ['tree shows'],
    });
  });

  it('tells the panel shown when the view that holds the tabs hides, and shows again', () => {
    const { tabs, takeCalls } = setUpTabs();
    tabs.activate('tree');
    takeCalls();

    tabs.hideActive();
    tabs.showActive();

    expect(takeCalls()).toEqual(['tree hides', 'tree shows']);
  });
});
