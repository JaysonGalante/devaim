// What the list of the pages asks of the page on screen, through its template ref.
export interface OpenPageHandle {
  // Shows the page to read once the text of the user is saved. Gives false when it cannot be: the editor stays, and says
  // why.
  showPage(): Promise<boolean>;
}
