// What MockupsView asks of its screen through its template ref.
export interface MockupsPanelHandle {
  // Gives the focus to the mockup, which the arrow keys change.
  focus(): void;
}
