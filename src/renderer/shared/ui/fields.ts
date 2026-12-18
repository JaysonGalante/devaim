import type { Text } from '#shared/i18n/text.ts';

// An option of BaseSelect or BaseRadioGroup: the value it sets, and what the user reads. A radio group keeps the type
// of its values, such as a theme.
export interface SelectOption<Value extends string> {
  readonly value: Value;
  readonly label: Text | string;
}
