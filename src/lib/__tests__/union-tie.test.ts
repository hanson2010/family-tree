import { describe, expect, it } from 'vitest';
import { layoutFamilyTree } from '../tree-layout';
import { marriageOrdinals } from '../marriage-order';
import { getChineseRelationshipLabel } from '../chinese-kinship';
import { Gender as G, RelationshipType as T, type Person, type Relationship } from '@/types';

const base = { isPrivate: false, createdBy: 'u', createdAt: '', updatedAt: '' };
const person = (id: string, gender: G, birthYear?: number): Person => ({ id, name: id, gender, birthYear, relativeGeneration: 0, ...base });
const rel = (id: string, a: string, b: string, type: T, startYear?: number): Relationship => ({ id, personAId: a, personBId: b, type, startYear, ...base });

// 刘协: concubines 曹宪 and 曹华 from 213 (stored in that order), wife 曹节 from 215
const persons = [person('刘协', G.MALE, 181), person('曹宪', G.FEMALE), person('曹华', G.FEMALE), person('曹节', G.FEMALE)];
const relationships = [
  rel('r1', '曹宪', '刘协', T.CONCUBINE, 213),
  rel('r2', '曹华', '刘协', T.CONCUBINE, 213),
  rel('r3', '曹节', '刘协', T.SPOUSE, 215),
];

describe('unions that began in the same year', () => {
  it('stand in the order of their marriage numbers', () => {
    const { positions } = layoutFamilyTree(persons, relationships);
    const row = persons.map((p) => p.id).sort((a, b) => positions.get(a)!.x - positions.get(b)!.x);
    const ordinals = marriageOrdinals(relationships, new Map(persons.map((p) => [p.id, p])));
    const numberOf = (partner: string) => {
      const r = relationships.find((x) => x.personAId === partner)!;
      return ordinals.get(r.id)!.find((o) => o.personId === '刘协')!.ordinal;
    };
    const partners = row.filter((id) => id !== '刘协');
    expect(partners.map(numberOf)).toEqual([1, 2, 3]);
    expect(partners.at(-1)).toBe('曹节');
  });
});

describe('a husband and his concubine', () => {
  it('call each other 妾 and 夫君, not 妻子 and 丈夫', () => {
    const term = (a: string, b: string) => getChineseRelationshipLabel(a, b, persons, relationships);
    expect(term('刘协', '曹宪')).toBe('妾');
    expect(term('曹宪', '刘协')).toBe('夫君');
    expect(term('刘协', '曹节')).toBe('妻子');
  });
});
