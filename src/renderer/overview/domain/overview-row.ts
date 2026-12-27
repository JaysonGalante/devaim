import type { Project } from '#shared/contract';
import type { Text } from '#shared/i18n/text.ts';
import type { LiveStatus } from './live-status.ts';

export interface RowWords {
  // Where the project stands, with the time that matters: how long its agent has worked, or how long ago it ended.
  readonly pill: Text;
  // What follows the pill of a project that asks for nothing. Null when there is nothing more to say.
  readonly detail: Text | null;
}

// A project of the Overview.
export interface OverviewRow {
  readonly project: Project;
  readonly status: LiveStatus;
  // What tells it from the others, under its title: its type, its issue and its pull request.
  readonly about: Text;
  readonly words: RowWords;
}
