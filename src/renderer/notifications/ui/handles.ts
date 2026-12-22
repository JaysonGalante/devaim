// What the view of the notifications asks of the bell and its list once Clear emptied it.
export interface NotificationCenterHandle {
  // Closes the list, and gives the focus back to the bell. It does nothing once the list is closed.
  close(): void;
}
