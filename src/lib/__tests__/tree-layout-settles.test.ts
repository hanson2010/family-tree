import { describe, expect, it } from 'vitest';
import { layoutFamilyTree } from '../tree-layout';
import { Gender as G, RelationshipType as T, type Person, type Relationship } from '@/types';

const base = { isPrivate: false, createdBy: 'u', createdAt: '', updatedAt: '' };
const person = (id: string, gender: G, birthYear: number, relativeGeneration: number): Person => ({
  id,
  name: id,
  gender,
  birthYear,
  relativeGeneration,
  ...base,
});
let n = 0;
const rel = (a: string, b: string, type = T.PARENT_CHILD): Relationship => ({ id: `r${n++}`, personAId: a, personBId: b, type, ...base });

// Two families joined twice: 毛泽东 + 杨开慧's sons 毛岸英 and 毛岸青 married 张文秋's daughters 刘思齐
// and 邵华. 毛岸青 + 邵华 → 毛新宇, who married 刘滨; here 毛东东 and 毛甜甜 are recorded as his
// children only, to test a single parent.
const persons = [
  person('毛泽东', G.MALE, 1893, -2),
  person('杨开慧', G.FEMALE, 1901, -2),
  person('张文秋', G.FEMALE, 1903, -2),
  person('刘谦初', G.MALE, 1897, -2),
  person('陈振亚', G.MALE, 1910, -2),
  person('毛岸英', G.MALE, 1922, -1),
  person('刘思齐', G.FEMALE, 1930, -1),
  person('毛岸青', G.MALE, 1923, -1),
  person('邵华', G.FEMALE, 1938, -1),
  person('毛新宇', G.MALE, 1970, 0),
  person('刘滨', G.FEMALE, 1972, 0),
  person('毛东东', G.MALE, 2003, 1),
  person('毛甜甜', G.FEMALE, 2005, 1),
];
const relationships = [
  rel('杨开慧', '毛泽东', T.SPOUSE),
  rel('张文秋', '刘谦初', T.SPOUSE),
  rel('张文秋', '陈振亚', T.SPOUSE),
  ...['毛岸英', '毛岸青'].flatMap((son) => [rel('毛泽东', son), rel('杨开慧', son)]),
  rel('刘谦初', '刘思齐'),
  rel('张文秋', '刘思齐'),
  rel('陈振亚', '邵华'),
  rel('张文秋', '邵华'),
  rel('刘思齐', '毛岸英', T.SPOUSE),
  rel('邵华', '毛岸青', T.SPOUSE),
  rel('毛岸青', '毛新宇'),
  rel('邵华', '毛新宇'),
  rel('刘滨', '毛新宇', T.SPOUSE),
  rel('毛新宇', '毛东东'),
  rel('毛新宇', '毛甜甜'),
];

describe('horizontal positions', () => {
  const { positions } = layoutFamilyTree(persons, relationships);
  const x = (id: string) => positions.get(id)!.x;

  it('put a child of a couple standing side by side under the middle of their line', () => {
    expect(x('毛新宇')).toBeCloseTo((x('毛岸青') + x('邵华')) / 2, 0);
  });

  it('put children of one parent centered under that parent', () => {
    expect((x('毛东东') + x('毛甜甜')) / 2).toBeCloseTo(x('毛新宇'), 0);
  });

  it('settle near where they started instead of drifting sideways', () => {
    const xs = persons.map((p) => x(p.id));
    expect(Math.abs(xs.reduce((s, v) => s + v, 0) / xs.length)).toBeLessThan(1000);
  });
});

describe('a child of a wife standing apart from her husband', () => {
  // 张云逸 married 王碧珍 (1914), then took 韩碧 (1923), who stands beyond 王碧珍: 张琼 is
  // 王碧珍's, 张远之 and 张光东 韩碧's
  const family = [
    person('张云逸', G.MALE, 1892, 0),
    person('王碧珍', G.FEMALE, 1895, 0),
    person('韩碧', G.FEMALE, 1905, 0),
    person('张琼', G.FEMALE, 1915, 1),
    person('张远之', G.MALE, 1928, 1),
    person('张光东', G.MALE, 1946, 1),
  ];
  const links = [
    { ...rel('王碧珍', '张云逸', T.SPOUSE), startYear: 1914 },
    { ...rel('韩碧', '张云逸', T.CONCUBINE), startYear: 1923 },
    rel('张云逸', '张琼'),
    rel('王碧珍', '张琼'),
    ...['张远之', '张光东'].flatMap((child) => [rel('张云逸', child), rel('韩碧', child)]),
  ];
  const { positions } = layoutFamilyTree(family, links);
  const x = (id: string) => positions.get(id)!.x;

  // Siblings keep their spacing, so each comes as close as that allows
  const near = (a: number, b: number) => Math.abs(a - b) < 20;

  it('stands under its mother, where its line starts, not between her and the husband', () => {
    const sons = (x('张远之') + x('张光东')) / 2;
    expect(x('王碧珍')).toBeLessThan(x('韩碧'));
    expect(near(sons, x('韩碧'))).toBe(true);
    expect(Math.abs(sons - x('韩碧'))).toBeLessThan(Math.abs(sons - x('王碧珍')));
  });

  it('leaves the child of the couple side by side under the middle of their line', () => {
    expect(near(x('张琼'), (x('张云逸') + x('王碧珍')) / 2)).toBe(true);
  });
});

describe('a parent the child is not drawn under', () => {
  // 袁世凯 is drawn under his birth parents 袁保中 and 袁刘氏; his adoptive father 袁保庆
  // stands on his own
  const family = [
    person('袁保庆', G.MALE, 1825, -1),
    person('袁保中', G.MALE, 1823, -1),
    person('袁刘氏', G.FEMALE, 1830, -1),
    person('袁世凯', G.MALE, 1859, 0),
  ];
  const links = [
    rel('袁刘氏', '袁保中', T.CONCUBINE),
    rel('袁保中', '袁世凯'),
    rel('袁刘氏', '袁世凯'),
    rel('袁保庆', '袁世凯', T.ADOPTIVE_PARENT),
  ];
  const { positions } = layoutFamilyTree(family, links);
  const x = (id: string) => positions.get(id)!.x;

  it('stands next to the birth parents, not far off', () => {
    const nearest = Math.min(Math.abs(x('袁保庆') - x('袁保中')), Math.abs(x('袁保庆') - x('袁刘氏')));
    expect(nearest).toBeLessThan(200);
  });

  it('leaves the child under its birth parents', () => {
    expect(Math.abs(x('袁世凯') - (x('袁保中') + x('袁刘氏')) / 2)).toBeLessThan(20);
  });
});
