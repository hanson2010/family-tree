import { describe, expect, it } from 'vitest';
import { hiddenStubs, type HiddenReason } from '../hidden-relatives';
import { Gender as G, RelationshipType as T, type Relationship } from '@/types';

let n = 0;
const rel = (a: string, b: string, type: T): Relationship => ({
  id: `r${n++}`,
  personAId: a,
  personBId: b,
  type,
  createdBy: 'u',
  createdAt: '',
  updatedAt: '',
});

// 祖父 → 父 (+ 母) → 子, 女; 父's concubine 妾; 子's wife 媳
const relationships = [
  rel('祖父', '父', T.PARENT_CHILD),
  rel('母', '父', T.SPOUSE),
  rel('妾', '父', T.CONCUBINE),
  rel('父', '子', T.PARENT_CHILD),
  rel('母', '子', T.PARENT_CHILD),
  rel('父', '女', T.PARENT_CHILD),
  rel('母', '女', T.PARENT_CHILD),
  rel('养父', '女', T.ADOPTIVE_PARENT),
  rel('媳', '子', T.SPOUSE),
];
const gender: Record<string, G> = { 祖父: G.MALE, 父: G.MALE, 母: G.FEMALE, 妾: G.FEMALE, 子: G.MALE, 女: G.FEMALE, 养父: G.MALE, 媳: G.FEMALE };
const positions: Record<string, { x: number; y: number }> = { 父: { x: 0, y: 0 }, 母: { x: 100, y: 0 }, 子: { x: 0, y: 150 } };

function stubs(drawn: string[], reasons: Record<string, HiddenReason>) {
  return hiddenStubs(
    new Set(drawn),
    relationships,
    (id) => reasons[id] ?? null,
    (id) => positions[id],
    (id) => gender[id],
    100
  );
}

describe('hiddenStubs', () => {
  it('leads up to hidden parents, and from a couple down to their hidden children', () => {
    const result = stubs(['父', '母', '子'], { 祖父: 'above', 女: 'filter', 妾: 'filter', 媳: 'filter' });
    const by = (id: string) => result.find((s) => s.id === id)!;
    expect(by('父|up')).toMatchObject({ direction: 'up', kind: 'parents', hidden: [{ id: '祖父', reason: 'above' }] });
    expect(by('母+父|down')).toMatchObject({ anchorIds: ['母', '父'], direction: 'down', hidden: [{ id: '女', reason: 'filter' }] });
    // 父's partners stand to his right, so a hidden one is drawn on his left
    expect(by('父|side')).toMatchObject({ direction: 'left', kind: 'partners', type: T.CONCUBINE });
    expect(by('子|side')).toMatchObject({ direction: 'right', hidden: [{ id: '媳', reason: 'filter' }] });
  });

  it('counts each hidden child once, and draws a mixed group as the birth line', () => {
    const result = stubs(['父', '母'], { 子: 'below', 女: 'below' });
    expect(result).toHaveLength(1);
    expect(result[0].hidden.map((h) => h.id).sort()).toEqual(['女', '子']);
    expect(result[0].type).toBe(T.PARENT_CHILD);
  });

  it('starts from the drawn parent when the other parent is not drawn', () => {
    const result = stubs(['父'], { 子: 'below', 女: 'below', 母: 'filter', 妾: 'filter' });
    expect(result.find((s) => s.kind === 'children')).toMatchObject({ anchorIds: ['父'] });
  });

  it('leaves out relatives hidden for no stated reason (such as other users’ private persons)', () => {
    expect(stubs(['父', '母', '子'], {})).toEqual([]);
  });
});
