// What InvestigationDashboardView asks of its screen through its template ref.
export interface InvestigationDashboardHandle {
  // Gives the focus to the title of the fixes, when the fix that had it is gone.
  focusFixes(): void;
}
