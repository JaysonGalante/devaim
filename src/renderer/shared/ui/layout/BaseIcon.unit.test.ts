import { describe, expect, it } from 'vitest';
import { renderComponent } from '#test-support/render-component.ts';
import BaseIcon from './BaseIcon.vue';
import { ICONS, type IconName } from '../icons.ts';

describe('BaseIcon', () => {
  it.each(Object.keys(ICONS) as IconName[])('draws the lines and dots of the %s icon', (name) => {
    const { container } = renderComponent(BaseIcon, { props: { name } });

    const drawn = [...container.querySelectorAll('svg > *')].map((shape) =>
      shape.tagName === 'path'
        ? { line: shape.getAttribute('d') }
        : { dot: ['cx', 'cy', 'r'].map((attribute) => Number(shape.getAttribute(attribute))) },
    );

    expect(drawn).toEqual(ICONS[name]);
  });

  it('is hidden from screen readers, which read the name of the control that holds it', () => {
    const { container } = renderComponent(BaseIcon, { props: { name: 'bell' } });

    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });
});
