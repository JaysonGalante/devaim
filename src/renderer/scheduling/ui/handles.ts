// What the list of tasks asks of the card of a task through its template ref: to give the focus to one of its buttons.
export interface TaskCardHandle {
  focusLogButton(): void;
  focusDeleteButton(): void;
}

// What the view asks of its screen through its template ref once a task is deleted: to give the focus to the task that
// takes the place of the one at that index, or to New task when none is left, unless the user moved it meanwhile.
export interface ScheduledTasksHandle {
  focusAfterDeletion(index: number): void;
}
