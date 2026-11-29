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

// 甲 and 乙 (two men) are married; 乙's parents, 乙's elder brother 兄 and 甲's sister 妹
const persons = [
  person('父', G.MALE, 1928, -1),
  person('母', G.FEMALE, 1930, -1),
  person('兄', G.MALE, 1958),
  person('甲', G.MALE, 1960),
  person('乙', G.MALE, 1962),
  person('妹', G.FEMALE, 1965),
  person('甲父', G.MALE, 1932, -1),
];
const relationships = [
  rel('甲', '乙', T.SPOUSE),
  rel('父', '乙', T.PARENT_CHILD),
  rel('母', '乙', T.PARENT_CHILD),
  rel('父', '兄', T.PARENT_CHILD),
  rel('母', '兄', T.PARENT_CHILD),
  rel('甲父', '甲', T.PARENT_CHILD),
  rel('甲父', '妹', T.PARENT_CHILD),
];
const term = (from: string, to: string) => getChineseRelationshipLabel(from, to, [...persons], relationships);

describe('spouses of the same gender', () => {
  it('call each other 配偶', () => {
    expect(term('甲', '乙')).toBe('配偶');
    expect(term('乙', '甲')).toBe('配偶');
  });

  it('give no kinship term through the marriage', () => {
    for (const [a, b] of [['甲', '母'], ['甲', '父'], ['甲', '兄'], ['兄', '甲'], ['母', '甲'], ['妹', '乙'], ['乙', '妹'], ['乙', '甲父']]) {
      expect(term(a, b), `${a} → ${b}`).toBe('未知关系');
    }
  });

  it('keep blood terms', () => {
    expect(term('乙', '兄')).toMatch(/哥/);
    expect(term('甲', '妹')).toBe('妹妹');
  });

  it('sit side by side', () => {
    const { positions } = layoutFamilyTree(persons, relationships);
    const row = persons
      .filter((p) => p.relativeGeneration === 0)
      .map((p) => p.id)
      .sort((a, b) => positions.get(a)!.x - positions.get(b)!.x);
    expect(Math.abs(row.indexOf('甲') - row.indexOf('乙'))).toBe(1);
  });
});
