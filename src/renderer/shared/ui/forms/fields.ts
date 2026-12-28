import type { Text } from '#shared/i18n/text.ts';

// An option of BaseSelect, BaseRadioGroup, BaseRadioList or BaseCheckboxGroup: the value it sets, and what the user reads. The groups
// keep the type of their values, such as a theme or the number of a day.
export interface SelectOption<Value extends string | number> {
  readonly value: Value;
  readonly label: Text | string;
}

// Options of BaseSelect under the name of their group, such as the models of one provider.
export interface SelectOptionGroup<Value extends string> {
  readonly label: Text | string;
  readonly options: readonly SelectOption<Value>[];
}

// What a screen asks of BaseTextInput through its template ref, as useTemplateRef<TextInputHandle>('name'): to give
// the focus to the field, such as the first field of a form as it shows.
export interface TextInputHandle {
  focus(): void;
}

// What a screen asks of BaseTextarea through its template ref: to give the focus to the field, and to read or move the place where the
// user types, as a number of characters from the start.
export interface TextareaHandle {
  focus(): void;
  readCaret(): number;
  moveCaret(position: number): void;
}

// What a screen asks of BaseSelect through its template ref: to give the focus to the select, such as the first field
// of a form as it shows.
export interface SelectHandle {
  focus(): void;
}

// What a screen asks of BaseSwitch through its template ref: to give the focus to the switch, such as when a save
// that disabled it ends.
export interface SwitchHandle {
  focus(): void;
}

// An option of BaseCheckboxList: the value it checks, what the user reads, the hint that describes it, and whether the
// user can check it.
export interface CheckboxOption<Value extends string> {
  readonly value: Value;
  readonly label: Text | string;
  readonly hint?: Text | string;
  readonly disabled?: boolean;
}

// The options of BaseCombobox under the name of their group. The id tells the group from the others. Only the screen readers get
// a hidden name.
export interface ComboboxGroup<Option extends { readonly id: string }> {
  readonly id: string;
  readonly label: Text | string;
  readonly isLabelHidden?: boolean;
  readonly options: readonly Option[];
}

// The options of BaseRadioList under the name of their group. The id tells the group from the others. Without a label, the options stand
// alone, such as Auto.
export interface RadioListGroup<Value extends string> {
  readonly id: string;
  readonly label?: Text | string;
  readonly options: readonly SelectOption<Value>[];
}

// A card of BaseRadioCards: the value it sets, its name and what it is about. A badge says a word on it, such as "Suggested".
export interface RadioCard<Value extends string> {
  readonly value: Value;
  readonly label: Text | string;
  readonly description: Text | string;
  readonly badge?: Text | string;
  readonly disabled?: boolean;
}

// What a screen asks of BaseRadioCards through its template ref: to give the focus to the card chosen, or to the first one.
export interface RadioCardsHandle {
  focus(): void;
}
