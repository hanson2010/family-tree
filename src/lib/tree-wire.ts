import type { Person, Relationship } from '@/types';

/**
 * Persons and relationships as /api/tree sends them: without timestamps or empty fields, and with
 * `createdBy` only on the user's own, so other accounts' IDs stay on the server.
 */
export type WirePerson = Partial<Person> & Pick<Person, 'id' | 'name' | 'gender'>;
export type WireRelationship = Partial<Relationship> & Pick<Relationship, 'id' | 'personAId' | 'personBId' | 'type'>;

export interface WireTree {
  persons: WirePerson[];
  relationships: WireRelationship[];
}

/** The changes after the version a browser holds (see treeChanges in family-service.ts) */
export interface WireChanges extends WireTree {
  /** The version they follow */
  since: number;
  removedPersons: string[];
  removedRelationships: string[];
}

/** Bumped when the format changes, so browsers holding the old one load the tree again */
export const TREE_FORMAT = 2;

/** The ETag of a tree: the format, the store's version and the user (a hash, or anon) */
export const treeEtag = (version: number, user: string) => `"${TREE_FORMAT}-${version}-${user}"`;

/** The version and user an ETag names, when it is of the current format */
export function parseTreeEtag(etag: string | null): { version: number; user: string } | null {
  const match = etag?.match(/^"(\d+)-(\d+)-([\w]+)"$/);
  if (!match || Number(match[1]) !== TREE_FORMAT) return null;
  return { version: Number(match[2]), user: match[3] };
}

/** A tree with the changes applied; relationships left without a person are dropped */
export function applyChanges(tree: WireTree, changes: WireChanges): WireTree {
  const persons = new Map(tree.persons.map((p) => [p.id, p]));
  changes.removedPersons.forEach((id) => persons.delete(id));
  changes.persons.forEach((p) => persons.set(p.id, p));
  const relationships = new Map(tree.relationships.map((r) => [r.id, r]));
  changes.removedRelationships.forEach((id) => relationships.delete(id));
  changes.relationships.forEach((r) => relationships.set(r.id, r));
  return {
    persons: [...persons.values()],
    relationships: [...relationships.values()].filter((r) => persons.has(r.personAId) && persons.has(r.personBId)),
  };
}

export function toWire<T extends { createdBy: string }>(item: T, userId?: string): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item) as [string, unknown][]) {
    if (key === 'createdAt' || key === 'updatedAt' || key === 'rev') continue;
    if (key === 'createdBy') {
      if (userId && value === userId) out.createdBy = value;
      continue;
    }
    if (value === null || value === undefined || value === '' || value === false) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out as Partial<T>;
}

const DEFAULTS = { isPrivate: false, createdBy: '', createdAt: '', updatedAt: '' };

export function personFromWire(person: WirePerson): Person {
  return { ...DEFAULTS, ...person };
}

export function relationshipFromWire(relationship: WireRelationship): Relationship {
  return { ...DEFAULTS, ...relationship };
}
