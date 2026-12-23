export interface Panel {
  element: HTMLElement;
  onShow?(options?: ShowOptions): void;
  // Runs when another tab takes the place of the panel, and when the view that holds its tabs hides, even hidden already.
  onHide?(): void;
  dispose?(): void | Promise<void>;
}

export interface ShowOptions {
  isFocusKept?: boolean;
}
