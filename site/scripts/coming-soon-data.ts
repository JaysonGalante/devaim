// The data of Coming soon, as build-content.ts writes it and the ComingSoon component reads it.
import type { ComingSoonIssue } from './github.ts';

export interface ComingSoonRow {
  what: string;
  idea: string;
  issues: ComingSoonIssue[];
}

export interface ComingSoonPhase {
  id: string;
  name: string;
  title: string;
  intro: string;
  rows: ComingSoonRow[];
}

export interface ComingSoonData {
  // false when the build could not read the board: the issues then have no status.
  hasBoard: boolean;
  readAt: string;
  phases: ComingSoonPhase[];
}
