import { describe, expect, it } from 'vitest';
import { gedcomDate, toExportJson, toGedcom } from '../export';
import { Gender as G, RelationshipType as T, type Person, type Relationship } from '@/types';

const base = { isPrivate: false, createdBy: '', createdAt: '', updatedAt: '' };
const p = (id: string, gender: G, extra: Partial<Person> = {}): Person => ({ id, name: id, gender, ...base, ...extra });
const r = (id: string, a: string, b: string, type: T, extra: Partial<Relationship> = {}): Relationship => ({
  id,
  personAId: a,
  personBId: b,
  type,
  ...base,
  ...extra,
});

// 载沣 + 幼兰 → 溥仪; 载湉 adopted 溥仪; 溥仪 married 婉容 (1922); 溥仪 and 溥杰 are sworn brothers (for the test)
const persons = [
  p('载沣', G.MALE, { birthYear: 1883, birthMonth: 2, birthDay: 12 }),
  p('幼兰', G.FEMALE),
  p('载湉', G.MALE),
  p('溥仪', G.MALE, { birthYear: 1906, birthMonth: 2, courtesyName: '曜之', artName: '浩然', description: '宣统帝' }),
  p('婉容', G.FEMALE),
  p('溥杰', G.MALE),
];
const relationships = [
  r('m1', '幼兰', '载沣', T.SPOUSE, { startYear: 1902 }),
  r('c1', '载沣', '溥仪', T.PARENT_CHILD),
  r('c2', '幼兰', '溥仪', T.PARENT_CHILD),
  r('a1', '载湉', '溥仪', T.ADOPTIVE_PARENT),
  r('m2', '婉容', '溥仪', T.SPOUSE, { startYear: 1922, startMonth: 12, startDay: 1 }),
  r('s1', '溥仪', '溥杰', T.SWORN_SIBLING),
];
const date = new Date('2026-11-29T00:00:00Z');

describe('GEDCOM export', () => {
  const lines = toGedcom(persons, relationships, { version: '1.2.0', date }).split('\r\n');
  const record = (start: string) => {
    const i = lines.indexOf(start);
    const end = lines.findIndex((l, k) => k > i && l.startsWith('0 '));
    return lines.slice(i, end);
  };

  it('writes dates as GEDCOM does', () => {
    expect(gedcomDate(1897, 1, 15)).toBe('15 JAN 1897');
    expect(gedcomDate(1897, 1)).toBe('JAN 1897');
    expect(gedcomDate(1897)).toBe('1897');
    expect(gedcomDate(null, 1, 15)).toBeNull();
  });

  it('has a UTF-8 5.5.1 header and a trailer', () => {
    expect(lines.slice(0, 9)).toContain('1 CHAR UTF-8');
    expect(lines).toContain('2 VERS 5.5.1');
    expect(lines.at(-2)).toBe('0 TRLR');
  });

  it('describes a person with names, sex, birth and note', () => {
    const puyi = record('0 @I4@ INDI');
    expect(puyi).toEqual(
      expect.arrayContaining(['1 NAME 溥仪', '1 NAME 曜之', '2 TYPE aka', '2 NOTE 字', '1 NAME 浩然', '2 NOTE 号', '1 SEX M', '1 BIRT', '2 DATE FEB 1906', '1 NOTE 宣统帝'])
    );
  });

  it('puts birth parents in a married family, and adoptive parents in another with PEDI', () => {
    const fams = lines.filter((l) => l.endsWith(' FAM')).map((l) => record(l));
    const parents = fams.find((f) => f.includes('1 HUSB @I1@'))!;
    expect(parents).toEqual(expect.arrayContaining(['1 WIFE @I2@', '1 MARR', '2 DATE 1902', '1 CHIL @I4@']));
    const adoptive = fams.find((f) => f.includes('1 HUSB @I3@'))!;
    expect(adoptive).toContain('1 CHIL @I4@');
    const puyi = record('0 @I4@ INDI');
    const adoptiveId = adoptive[0].split(' ')[1];
    expect(puyi.slice(puyi.indexOf(`1 FAMC ${adoptiveId}`), puyi.indexOf(`1 FAMC ${adoptiveId}`) + 2)).toEqual([
      `1 FAMC ${adoptiveId}`,
      '2 PEDI adopted',
    ]);
    const marriage = fams.find((f) => f.includes('1 WIFE @I5@'))!;
    expect(marriage).toEqual(expect.arrayContaining(['1 HUSB @I4@', '1 MARR', '2 DATE 1 DEC 1922']));
  });

  it('links sworn siblings with ASSO', () => {
    expect(record('0 @I4@ INDI')).toEqual(expect.arrayContaining(['1 ASSO @I6@', '2 RELA Sworn sibling (结拜)']));
  });

  it('leaves out relationships to persons outside the export', () => {
    const out = toGedcom(persons.slice(3), relationships, { version: '1', date });
    expect(out).not.toContain('@I0@');
    expect(out.match(/ FAM\r\n/g)).toHaveLength(1);
  });
});

describe('JSON export', () => {
  it('keeps every field, without empty ones, with complete avatar addresses', () => {
    const json = JSON.parse(
      toExportJson([{ ...persons[3], avatar: '/api/persons/溥仪/avatar?v=1', relativeGeneration: 0 }], relationships.slice(0, 1), {
        origin: 'https://example.org',
        version: '1.2.0',
        date,
        rootId: '溥仪',
      })
    );
    expect(json.rootPersonId).toBe('溥仪');
    expect(json.persons[0]).toEqual({
      id: '溥仪',
      name: '溥仪',
      gender: G.MALE,
      isPrivate: false,
      birthYear: 1906,
      birthMonth: 2,
      courtesyName: '曜之',
      artName: '浩然',
      description: '宣统帝',
      avatar: 'https://example.org/api/persons/%E6%BA%A5%E4%BB%AA/avatar?v=1',
    });
    expect(json.relationships[0]).toEqual({ id: 'm1', personAId: '幼兰', personBId: '载沣', type: T.SPOUSE, isPrivate: false, startYear: 1902 });
  });
});
