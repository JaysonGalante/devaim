export interface Panel {
  element: HTMLElement;
  onShow?(options?: ShowOptions): void;
  dispose?(): void | Promise<void>;
}

export interface ShowOptions {
  isFocusKept?: boolean;
}
