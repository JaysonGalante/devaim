export interface Panel {
  element: HTMLElement;
  onShow?(): void;
  dispose?(): void | Promise<void>;
}
