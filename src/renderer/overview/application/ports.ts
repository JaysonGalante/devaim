import type { InjectionKey } from 'vue';

// Keeps on this computer when the user last saw each project. The times are in milliseconds.
export interface SeenProjectStore {
  // Null when the user has not seen the project since devaim keeps it.
  read(projectId: string): number | null;
  write(projectId: string, seenAt: number): void;
  // When devaim began to keep it. What ended before is no news to the user.
  readStart(): number;
  // Forgets when a project was seen, once it is deleted.
  forgetProject(projectId: string): void;
}

export const SEEN_PROJECT_STORE: InjectionKey<SeenProjectStore> = Symbol('SeenProjectStore');
