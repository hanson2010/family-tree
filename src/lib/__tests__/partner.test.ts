import { describe, expect, it } from 'vitest';
import { getChineseRelationshipLabel } from '../chinese-kinship';
import { layoutFamilyTree } from '../tree-layout';
import { Gender as G, RelationshipType as T, type Person, type Relationship } from '@/types';

const person = (id: string, gender: G, birthYear?: number, relativeGeneration = 0): Person => ({
  id,
  name: id,
  gender,
  birthYear,
  isPrivate: false,
  createdBy: 'u',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  relativeGeneration,
});
let n = 0;
const rel = (a: string, b: string, type: T): Relationship => ({
  id: `r${n++}`,
  personAId: a,
  personBId: b,
  type,
  createdBy: 'u',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

// 甲 and 乙 are partners (two men); 乙's mother and son
const persons = [
  person('母', G.FEMALE, 1930, -1),
  person('甲', G.MALE, 1960),
  person('丙', G.MALE, 1955),
  person('乙', G.MALE, 1962),
  person('子', G.MALE, 1990, 1),
];
const relationships = [
  rel('甲', '乙', T.PARTNER),
  rel('母', '乙', T.PARENT_CHILD),
  rel('乙', '子', T.PARENT_CHILD),
];
const term = (from: string, to: string) => getChineseRelationshipLabel(from, to, [...persons], relationships);

describe('PARTNER', () => {
  it('names a partner 伴侣, either way', () => {
    expect(term('甲', '乙')).toBe('伴侣');
    expect(term('乙', '甲')).toBe('伴侣');
  });

  it("gives no kinship term for a partner's relatives", () => {
    // 未知关系: the app shows no term
    expect(term('甲', '母')).toBe('未知关系');
    expect(term('甲', '子')).toBe('未知关系');
  });

  it('seats partners of the same gender side by side', () => {
    const { positions } = layoutFamilyTree(persons, relationships);
    const row = persons
      .filter((p) => p.relativeGeneration === 0)
      .map((p) => p.id)
      .sort((a, b) => positions.get(a)!.x - positions.get(b)!.x);
    expect(Math.abs(row.indexOf('甲') - row.indexOf('乙'))).toBe(1);
  });
});
