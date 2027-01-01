export function buildAgentInstructionLines({
  agentLanguage,
  memoryIndexPath,
}: {
  agentLanguage: string;
  memoryIndexPath: string | null;
}): string[] {
  const language = buildAgentLanguageInstruction(agentLanguage);
  return [
    '- In a bug investigation, when the investigation is complete, set `status` to `done` in `.devaim/investigation-status.json`: devaim notifies me.',
    '- When you create another branch or worktree for this project, add `{ "branch": "<name>", "worktreePath": "<absolute path>" }` to the `branches` array in the project folder\'s `.devaim/branches.json` so devaim tracks it in Git tree, Changes and Delete.',
    ...(language ? [`- ${language}`] : []),
    ...(memoryIndexPath
      ? [
          `- My memories are listed in ${memoryIndexPath}, one line each. Read it first.`,
          '  Open a memory file, in the same folder, when its line is relevant to the task. Never quote a memory on GitHub, Trello or Confluence.',
        ]
      : []),
  ];
}

export function buildAgentLanguageInstruction(agentLanguage: string): string | null {
  if (!agentLanguage) return null;
  return `Write your messages, reports and status texts in ${agentLanguage}. Keep code, identifiers, JSON keys, branch names and commit messages in English.`;
}
