import type { Text } from '#shared/i18n/text.ts';
import type { IconName } from '../icons.ts';

// A tab of BaseTabs, or a section of BaseSectionedLayout: the id of its slot and its name. Id is the union of the ids,
// so a slot or a model with another id does not compile.
export interface ViewPart<Id extends string> {
  readonly id: Id;
  readonly label: Text | string;
}

// A section of BaseSectionedLayout: adds optional icon, description and bottom placement in the navigation.
export interface SectionPart<Id extends string> extends ViewPart<Id> {
  readonly icon?: IconName;
  readonly description?: Text | string;
  readonly isPinnedBottom?: boolean;
}

// The level of the title of a card. It is 3 under the title of a section, and 2 in a tab with no title of its own. So the
// headings of the window follow each other.
export type TitleLevel = 2 | 3;

// The template ref of a header or a card whose title can take the focus.
export interface TitleHandle {
  focusTitle(): void;
}

// The template ref of BaseSectionedLayout: gives the focus to the name of a section in the navigation, such as when a
// link of another section shows it, or scrolls the shown content back to the top.
export interface SectionedLayoutHandle {
  focusSection(sectionId: string): void;
  scrollContentToTop(): void;
}

// The template ref of BaseTabs: gives the focus to the selected tab, such as when the screen opens on it, unless something in the
// tabs has it already.
export interface TabsHandle {
  takeFocus(): void;
}

// How a tab or a section shows: isFocusKept when the keyboard selected its tab, which keeps the focus.
export interface ShowOptions {
  readonly isFocusKept: boolean;
}
