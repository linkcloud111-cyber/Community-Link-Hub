/**
 * Zero-dependency URL slug helper extracted from firestore.ts so contexts and
 * public pages do not pull the Firestore SDK merely to slugify taxonomy labels.
 */
export function slugify(text: string): string {
  return (text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
