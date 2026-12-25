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

// The objects of a field that holds a list, without what the agent wrote among them that is no object.
export function toStatusObjects(value: unknown): StatusFile[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

function isObject(value: unknown): value is StatusFile {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
