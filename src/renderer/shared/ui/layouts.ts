import type { Text } from '#shared/i18n/text.ts';

// A tab of BaseTabs, or a section of BaseSectionedLayout: the id of its slot, and its name. Id is the union of the ids,
// so a slot or a model with another id does not compile.
export interface ViewPart<Id extends string> {
  readonly id: Id;
  readonly label: Text | string;
}

// The template ref of a header or a card whose title can take the focus.
export interface TitleHandle {
  focusTitle(): void;
}

// The template ref of BaseSectionedLayout: gives the focus to the name of a section in the navigation, such as when a
// link of another section shows it.
export interface SectionedLayoutHandle {
  focusSection(sectionId: string): void;
}

// How a tab or a section shows: isFocusKept when the keyboard selected its tab, which keeps the focus.
export interface ShowOptions {
  readonly isFocusKept: boolean;
}
