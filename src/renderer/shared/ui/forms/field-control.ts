import { type ComputedRef, type InjectionKey, type Ref, computed, inject, useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../../i18n/index.ts';

// What a field tells the control it holds: the id its label points to, the ids of its error and hint, and whether
// the value is invalid. BaseField and BaseInlineField provide it, to one control each.
// The ids come from useId(), unique within one Vue app: a second app mounted in the window needs its own
// app.config.idPrefix, or its labels and radio names would meet those of the first.
export interface FieldContext {
  readonly controlId: string;
  readonly describedBy: Readonly<Ref<string | undefined>>;
  readonly isInvalid: Readonly<Ref<boolean>>;
}

export const FIELD_CONTEXT: InjectionKey<FieldContext> = Symbol('field');

export interface FieldControl {
  readonly id: string;
  readonly ariaLabel: ComputedRef<string | undefined>;
  readonly describedBy: ComputedRef<string | undefined>;
  readonly ariaInvalid: ComputedRef<'true' | undefined>;
}

// A control takes its name from the field it sits in. Alone, as a search field in a toolbar, it takes its own label.
// describedBy adds the id of a text that also describes it, such as the warning of a model picker. isInvalid marks it
// invalid even while its field shows no error, such as when the error of its form shows under the fields.
export function useFieldControl(
  control: string,
  label: () => Text | string | undefined,
  describedBy: () => string | undefined = () => undefined,
  isInvalid: () => boolean = () => false,
): FieldControl {
  const field = inject(FIELD_CONTEXT, null);
  const ownId = useId();
  const render = useText();
  if (!field && label() === undefined)
    throw new Error(`${control} needs a name: put it in a BaseField or a BaseInlineField, or give it a label.`);
  return {
    id: field?.controlId ?? ownId,
    ariaLabel: computed(() => {
      const ownLabel = label();
      return field || ownLabel === undefined ? undefined : render(ownLabel);
    }),
    describedBy: computed(() => [field?.describedBy.value, describedBy()].filter(Boolean).join(' ') || undefined),
    ariaInvalid: computed(() => (field?.isInvalid.value || isInvalid() ? 'true' : undefined)),
  };
}
