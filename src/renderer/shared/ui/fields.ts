import type { Text } from '#shared/i18n/text.ts';

// An option of BaseSelect or BaseRadioGroup: the value it sets, and what the user reads.
export interface SelectOption {
  readonly value: string;
  readonly label: Text | string;
}
