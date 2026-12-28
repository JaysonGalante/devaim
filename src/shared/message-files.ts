// The most that the files of one message can take together. OpenCode sends their content back in one event, and its client refuses an
// event over 16 MB, where the content takes a third more: the agent would end.
export const MAX_MESSAGE_FILES_BYTES = 10 * 1024 * 1024;
