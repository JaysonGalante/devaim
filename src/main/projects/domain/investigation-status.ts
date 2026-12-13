export const INVESTIGATION_STATUS_FILE = 'investigation-status.json';

export function isInvestigationDone(statusContent: string | null): boolean {
  try {
    return (JSON.parse(statusContent ?? '') as { status?: unknown }).status === 'done';
  } catch {
    return false;
  }
}
