export type LogLevel = 'info' | 'warning' | 'error';

const LEVEL_WIDTH = 'warning'.length;
// What a command sends to color its messages or to move the cursor of a terminal.
const CONTROL_CHARACTERS = /\u001b\[[\d;?]*[A-Za-z]|[\u0000-\u0008\u000b-\u001f\u007f]/g;

// Before the secrets go: a color next to a key would hide where it starts.
export function removeControlCharacters(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(CONTROL_CHARACTERS, '');
}

// Each line has the time and the level, so also each line of a stack: a search for a level finds the whole error, and a
// message cannot pass for another entry.
export function buildLogLines({ time, level, text }: { time: Date; level: LogLevel; text: string }): string {
  return text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map((line) => `${time.toISOString()} ${level.padEnd(LEVEL_WIDTH)} ${line}\n`)
    .join('');
}
