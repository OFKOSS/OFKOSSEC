import type { Election } from "@/types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** "SRC PRESIDENT ELECTION" -> "src-president-election". */
export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Readable public path for an election. A title made only of punctuation has no
 * slug to speak of, so the id is kept as the last resort.
 */
export function electionSlug(election: Pick<Election, "id" | "title">): string {
  return slugify(election.title) || election.id;
}

export function electionPath(election: Pick<Election, "id" | "title">): string {
  return `/elections/${electionSlug(election)}`;
}

export function resultsPath(election: Pick<Election, "id" | "title">): string {
  return `${electionPath(election)}/results`;
}
