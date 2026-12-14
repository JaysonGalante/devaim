const PRIVATE_SERVER_FLAG = '--standalone';

export function buildOpencodeArgs(args: string[]): string[] {
  return [...args, PRIVATE_SERVER_FLAG];
}
