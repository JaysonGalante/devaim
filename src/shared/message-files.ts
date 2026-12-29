// The most that the files of one message can take together. They stay in the conversation, so each step of the agent sends them to the
// model again.
export const MAX_MESSAGE_FILES_BYTES = 10 * 1024 * 1024;
