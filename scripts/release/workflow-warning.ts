// A warning on the page of the run: a command of GitHub Actions, which needs %, CR and LF escaped.
export function formatWorkflowWarning(title: string, text: string): string {
  return `::warning title=${title}::${text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`;
}

// The same warning in the summary of the run, which is Markdown.
export function formatSummaryWarning(text: string): string {
  return `> [!WARNING]\n> ${text.replaceAll('\n', '\n> ')}\n`;
}
