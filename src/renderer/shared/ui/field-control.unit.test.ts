import { describe, expect, it } from 'vitest';
import { defineComponent } from 'vue';
import { renderComponent } from '#test-support/render-component.ts';
import { useFieldControl } from './field-control.ts';

describe('useFieldControl', () => {
  it('fails with a clear message for a control with no name: no field around it, and no label', () => {
    let failure: unknown;
    const NamelessControl = defineComponent(() => {
      try {
        useFieldControl('BaseTextInput', () => undefined);
      } catch (error) {
        failure = error;
      }
      return () => null;
    });

    renderComponent(NamelessControl);

    expect(failure).toEqual(new Error('BaseTextInput needs a name: put it in a BaseField or a BaseInlineField, or give it a label.'));
  });
});
