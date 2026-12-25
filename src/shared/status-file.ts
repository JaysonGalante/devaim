// A status file that the agent writes in the .devaim folder of a project, such as investigation-status.json: a JSON object.
// The agent can forget a field, or give it another type.
export type StatusFile = Readonly<Record<string, unknown>>;

// What a status file holds. Null when it holds no JSON object, such as while the agent writes it.
export function parseStatusFile(content: string): StatusFile | null {
  try {
    const value: unknown = JSON.parse(content);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

// The text of a field: empty when the agent left it out.
export function toStatusText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : String(value);
}

// The date of a field, as the agent wrote it. Null when it holds none.
export function toStatusDate(value: unknown): string | null {
  const date = toStatusText(value);
  return Number.isNaN(Date.parse(date)) ? null : date;
}

// The objects of a field that holds a list, without what the agent wrote among them that is no object.
export function toStatusObjects(value: unknown): StatusFile[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

// Gives a key to each object of a list, from what names it, so that a screen keeps it apart from the others. The agent can
// give the same name to two of them.
export function createStatusKeys(): (name: string) => string {
  const uses = new Map<string, number>();
  return (name) => {
    const use = (uses.get(name) ?? 0) + 1;
    uses.set(name, use);
    return `${name} ${String(use)}`;
  };
}

function isObject(value: unknown): value is StatusFile {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
