export const FEATURE_PLAN_FILE = 'plan.md';

// The same revision in the window and in the main process, for the exact text the user reviewed.
export async function featurePlanRevision(markdown: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(markdown));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
