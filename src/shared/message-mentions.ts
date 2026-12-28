export interface Mention {
  start: number;
  end: number;
  text: string;
}

// Where a message names something, such as "@src/count.ts" or "/review". What goes on after it is another name, such as
// "@src/count.ts.bak", but a sentence can end there. Null when the message does not name it.
export function findMention(message: string, name: string): Mention | null {
  for (let start = message.indexOf(name); start >= 0; start = message.indexOf(name, start + 1)) {
    const end = start + name.length;
    if (/(?:^|[\s([{"'«])$/.test(message.slice(0, start)) && /^(?:$|[\s,;:!?)\]}"'»]|\.(?:\s|$))/.test(message.slice(end)))
      return { start, end, text: name };
  }
  return null;
}
