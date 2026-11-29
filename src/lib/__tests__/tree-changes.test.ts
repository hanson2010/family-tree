import { describe, expect, it } from 'vitest';
import { BucketTable } from '../bucket-table';
import { recordChanges, type Removals, type Store, type StoredPerson } from '../store';
import { treeChanges } from '../family-service';
import { applyChanges, parseTreeEtag, toWire, treeEtag, type WireTree } from '../tree-wire';
import { Gender, RelationshipType, type Relationship } from '@/types';

let n = 0;
const newId = () => `b${n++}`;
const stamp = { createdAt: 't', updatedAt: 't' };
const person = (id: string, extra: Partial<StoredPerson> = {}): StoredPerson =>
  ({ id, name: id, gender: Gender.MALE, isPrivate: false, createdBy: 'u1', ...stamp, ...extra }) as StoredPerson;
const rel = (id: string, a: string, b: string, extra: Partial<Relationship> = {}): Relationship => ({
  id,
  personAId: a,
  personBId: b,
  type: RelationshipType.PARENT_CHILD,
  createdBy: 'u1',
  ...stamp,
  ...extra,
});

/** A store at version 1 holding 甲 → 乙, 甲 → 丙; then `change` makes version 2 as writeStore does */
function twoVersions(change: (work: Store) => void, removals?: Removals) {
  const persons = new BucketTable<StoredPerson>(newId);
  const relationships = new BucketTable<Relationship>(newId);
  ['甲', '乙', '丙'].forEach((id) => persons.put(person(id)));
  relationships.put(rel('r1', '甲', '乙'));
  relationships.put(rel('r2', '甲', '丙'));
  persons.clearChanges();
  relationships.clearChanges();
  const base: Store = { version: 1, persons, relationships, removals: removals ?? { since: 1, persons: {}, relationships: {} } };
  const work: Store = { version: 2, persons: persons.clone(), relationships: relationships.clone(), removals: base.removals };
  change(work);
  const recorded = recordChanges(work, base.removals);
  if (recorded) work.removals = recorded;
  return { base, work, recorded };
}

describe('changes between versions', () => {
  it('stamps changed items and lists removed ones', () => {
    const { work, recorded } = twoVersions((w) => {
      w.persons.put({ ...w.persons.get('乙')!, name: '乙2' });
      w.persons.remove('丙');
      w.relationships.remove('r2');
    });
    expect(work.persons.get('乙')!.rev).toBe(2);
    expect(work.persons.get('甲')!.rev).toBeUndefined();
    expect(recorded).toEqual({ since: 1, persons: { 丙: 2 }, relationships: { r2: 2 } });
  });

  it('stores the removal list on the first change, with changes told from the version before', () => {
    const { recorded } = twoVersions(
      (w) => w.persons.put({ ...w.persons.get('乙')!, name: '乙2' }),
      { since: 1, persons: {}, relationships: {}, unsaved: true }
    );
    expect(recorded).toEqual({ since: 1, persons: {}, relationships: {} });
  });

  it('gives a user the changes since their version, and nothing it cannot tell', () => {
    const { work } = twoVersions((w) => {
      w.persons.put({ ...w.persons.get('乙')!, name: '乙2' });
      w.persons.remove('丙');
      w.relationships.remove('r2');
    });
    const changes = treeChanges(work, 1, 'u2')!;
    expect(changes.persons.map((p) => p.name)).toEqual(['乙2']);
    expect(changes.relationships.map((r) => r.id)).toEqual(['r1']);
    expect(changes.removedPersons).toEqual(['丙']);
    expect(changes.removedRelationships).toEqual(['r2']);
    expect(treeChanges(work, 2, 'u2')).toEqual({ persons: [], relationships: [], removedPersons: [], removedRelationships: [] });
    expect(treeChanges(work, 0, 'u2')).toBeNull();
    expect(treeChanges(work, 3, 'u2')).toBeNull();
  });

  it('removes a person made private, with their relationships, for other users only', () => {
    const { work } = twoVersions((w) => w.persons.put({ ...w.persons.get('乙')!, isPrivate: true }));
    const other = treeChanges(work, 1, 'u2')!;
    expect(other.removedPersons).toEqual(['乙']);
    expect(other.removedRelationships).toEqual(['r1']);
    const owner = treeChanges(work, 1, 'u1')!;
    expect(owner.persons.map((p) => p.id)).toEqual(['乙']);
    expect(owner.relationships.map((r) => r.id)).toEqual(['r1']);
  });

  it('applies to the tree the browser holds, giving what a full load gives', () => {
    const { base, work } = twoVersions((w) => {
      w.persons.put({ ...w.persons.get('乙')!, name: '乙2' });
      w.persons.put(person('丁'));
      w.relationships.put(rel('r3', '丙', '丁'));
      w.persons.remove('甲');
      w.relationships.remove('r1');
      w.relationships.remove('r2');
    });
    const full = (store: Store) =>
      ({
        persons: store.persons.all().map((p) => toWire(p, 'u2')),
        relationships: store.relationships.all().map((r) => toWire(r, 'u2')),
      }) as WireTree;
    const changes = treeChanges(work, 1, 'u2')!;
    const applied = applyChanges(full(base), {
      since: 1,
      persons: changes.persons.map((p) => toWire(p, 'u2')),
      relationships: changes.relationships.map((r) => toWire(r, 'u2')),
      removedPersons: changes.removedPersons,
      removedRelationships: changes.removedRelationships,
    } as Parameters<typeof applyChanges>[1]);
    const sorted = (tree: WireTree) => ({
      persons: [...tree.persons].sort((a, b) => a.id.localeCompare(b.id)).map((p) => ({ ...p, avatar: undefined })),
      relationships: [...tree.relationships].sort((a, b) => a.id.localeCompare(b.id)),
    });
    expect(sorted(applied)).toEqual(sorted(full(work)));
  });

  it('forgets the oldest removals past the limit, raising since', () => {
    const many: Record<string, number> = {};
    for (let i = 0; i < 5000; i++) many[`x${i}`] = 1 + (i % 2);
    const { recorded } = twoVersions((w) => w.persons.remove('丙'), { since: 0, persons: many, relationships: {} });
    expect(Object.keys(recorded!.persons)).toHaveLength(5000);
    expect(recorded!.persons['丙']).toBe(2);
    expect(recorded!.since).toBe(1);
  });
});

describe('tree ETags', () => {
  it('name the version and user, of the current format only', () => {
    expect(parseTreeEtag(treeEtag(42, 'anon'))).toEqual({ version: 42, user: 'anon' });
    expect(parseTreeEtag('"1-42-anon"')).toBeNull();
    expect(parseTreeEtag(null)).toBeNull();
  });
});
