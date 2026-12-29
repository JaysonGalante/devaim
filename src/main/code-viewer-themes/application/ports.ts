// The files of the themes, each named by the id of its theme.
export interface ThemeFileStore {
  listIds(): string[];
  read(themeId: string): string | null;
  write(themeId: string, content: string): void;
  remove(themeId: string): void;
}

// The files that the user chooses, anywhere on the computer.
export interface UserFiles {
  read(filePath: string): string;
  write(filePath: string, content: string): void;
}
