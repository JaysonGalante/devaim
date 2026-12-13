export function buildAgentInstructionLines({
  agentLanguage,
  memoryIndexPath,
}: {
  agentLanguage: string;
  memoryIndexPath: string | null;
}): string[] {
  return [
    '- In a bug investigation, when the investigation is complete, set `status` to `done` in `.devaim/investigation-status.json`: devaim notifies me.',
    ...(agentLanguage
      ? [
          `- Write your messages, reports and status texts in ${agentLanguage}. Keep code, identifiers, JSON keys, branch names and commit messages in English.`,
        ]
      : []),
    ...(memoryIndexPath
      ? [
          `- My memories are listed in ${memoryIndexPath}, one line each. Read it first.`,
          '  Open a memory file, in the same folder, when its line is relevant to the task. Never quote a memory on GitHub, Trello or Confluence.',
        ]
      : []),
  ];
}
