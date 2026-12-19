import type { UpdateNextStep } from '#shared/contract';

// The download of the installer of the release that the last check found, once the user starts it: its size while it
// runs, then what the user does next, or why it failed.
export type InstallerDownload =
  | { status: 'downloading'; size: number }
  | { status: 'done'; nextStep: UpdateNextStep }
  | { status: 'failed'; error: Error };
