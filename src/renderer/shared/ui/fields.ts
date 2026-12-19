import type { Text } from '#shared/i18n/text.ts';

// An option of BaseSelect or BaseRadioGroup: the value it sets, and what the user reads. A radio group keeps the type
// of its values, such as a theme.
export interface SelectOption<Value extends string> {
  readonly value: Value;
  readonly label: Text | string;
}

// Options of BaseSelect under the name of their group, such as the models of one provider.
export interface SelectOptionGroup<Value extends string> {
  readonly label: Text | string;
  readonly options: readonly SelectOption<Value>[];
}

// An option of BaseCheckboxList: the value it checks, what the user reads, the hint that describes it, and whether the
// user can check it.
export interface CheckboxOption<Value extends string> {
  readonly value: Value;
  readonly label: Text | string;
  readonly hint?: Text | string;
  readonly disabled?: boolean;
}
