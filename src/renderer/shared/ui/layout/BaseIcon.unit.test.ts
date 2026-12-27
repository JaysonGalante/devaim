import { describe, expect, it } from 'vitest';
import { findShownIcon, parseIcon, readIconFile } from '#test-support/icons.ts';
import { renderComponent } from '#test-support/render-component.ts';
import BaseIcon from './BaseIcon.vue';
import { ICONS, type IconName } from '../icons.ts';

describe('BaseIcon', () => {
  it.each(Object.keys(ICONS) as IconName[])('draws the file of the %s icon, on its grid and in its colors', (name) => {
    const { container } = renderComponent(BaseIcon, { props: { name } });

    const drawing = container.querySelector('svg');

    expect({ icon: findShownIcon(container), attributes: readAttributes(drawing) }).toEqual({
      icon: name,
      attributes: { ...readAttributes(parseIcon(readIconFile(name))), focusable: 'false' },
    });
  });

  it('is hidden from screen readers, which read the name of the control that holds it', () => {
    const { container } = renderComponent(BaseIcon, { props: { name: 'bell' } });

    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });
});

// The plugin of the icons leaves out the class of a file.
function readAttributes(element: Element | null): Record<string, string> {
  const attributes = [...(element?.attributes ?? [])].filter(({ name }) => name !== 'class');
  return Object.fromEntries(attributes.map(({ name, value }) => [name, value]));
}
