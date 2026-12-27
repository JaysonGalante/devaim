export interface LogFile {
  // Fails when the file cannot be written.
  append(lines: string): void;
}
