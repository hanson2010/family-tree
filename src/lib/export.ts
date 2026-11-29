import type { Person, Relationship } from '@/types';
import { Gender, RelationshipType } from '@/types';

/**
 * Export of one family: GEDCOM 5.5.1 for genealogy programs, or JSON with every field.
 *
 * GEDCOM: each couple, and each pair (or single) parent of a child, is a FAM record. Marriages
 * and concubines give MARR, betrothals ENGA, with their start dates; the other couple types, end
 * dates, 字, 号, other names, descriptions and links go in NOTE lines, or NAME records of TYPE aka.
 * Adoptive and foster children are linked with PEDI. Sibling, half sibling and sworn sibling
 * relationships are ASSO links.
 */

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** A GEDCOM date: "15 JAN 1897", "JAN 1897" or "1897"; null without a year */
export function gedcomDate(year?: number | null, month?: number | null, day?: number | null): string | null {
  if (!year) return null;
  if (!month) return String(year);
  return day ? `${day} ${MONTHS[month - 1]} ${year}` : `${MONTHS[month - 1]} ${year}`;
}

const COUPLE_TYPES = [RelationshipType.SPOUSE, RelationshipType.CONCUBINE, RelationshipType.BETROTHED, RelationshipType.PARTNER];
const PARENT_TYPES = [RelationshipType.PARENT_CHILD, RelationshipType.ADOPTIVE_PARENT, RelationshipType.FOSTER_PARENT];
const PEDIGREE: Partial<Record<RelationshipType, string>> = {
  [RelationshipType.ADOPTIVE_PARENT]: 'adopted',
  [RelationshipType.FOSTER_PARENT]: 'foster',
};
/** Couple types without a GEDCOM event of their own, named in a note */
const COUPLE_NOTES: Partial<Record<RelationshipType, string>> = {
  [RelationshipType.CONCUBINE]: '妾 (concubine)',
  [RelationshipType.PARTNER]: '伴侣 (partner, not married)',
};
const ASSOCIATIONS: Partial<Record<RelationshipType, string>> = {
  [RelationshipType.SIBLING]: 'Sibling',
  [RelationshipType.HALF_SIBLING]: 'Half sibling',
  [RelationshipType.SWORN_SIBLING]: 'Sworn sibling (结拜)',
};

/** A text value at `level`, split into CONC (long lines) and CONT (line breaks) records */
function textLines(level: number, tag: string, text: string): string[] {
  const lines: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const chunks = line.match(/.{1,200}/gsu) ?? [''];
    chunks.forEach((chunk, j) => {
      if (i === 0 && j === 0) lines.push(`${level} ${tag} ${chunk}`.trimEnd());
      else lines.push(`${level + 1} ${j === 0 ? 'CONT' : 'CONC'} ${chunk}`.trimEnd());
    });
  });
  return lines;
}

export interface GedcomOptions {
  /** The app's version, for the header */
  version: string;
  /** The export's date */
  date: Date;
}

export function toGedcom(persons: Person[], relationships: Relationship[], options: GedcomOptions): string {
  const ids = new Map(persons.map((p, i) => [p.id, `@I${i + 1}@`]));
  const byId = new Map(persons.map((p) => [p.id, p]));
  const inside = relationships.filter((r) => ids.has(r.personAId) && ids.has(r.personBId));

  // Families: keyed by their parents (one or two, sorted), with the couple's relationships and children
  interface Fam {
    parents: string[];
    unions: Relationship[];
    children: { id: string; type: RelationshipType }[];
  }
  const fams = new Map<string, Fam>();
  const famOf = (parents: string[]): Fam => {
    const sorted = [...parents].sort();
    const key = sorted.join('+');
    let fam = fams.get(key);
    if (!fam) fams.set(key, (fam = { parents: sorted, unions: [], children: [] }));
    return fam;
  };
  inside.filter((r) => COUPLE_TYPES.includes(r.type)).forEach((r) => famOf([r.personAId, r.personBId]).unions.push(r));

  const parentsOf = new Map<string, Relationship[]>();
  inside
    .filter((r) => PARENT_TYPES.includes(r.type))
    .forEach((r) => parentsOf.set(r.personBId, [...(parentsOf.get(r.personBId) ?? []), r]));
  parentsOf.forEach((rels, child) => {
    // Parents of the same kind go together, at most two to a family
    for (const type of PARENT_TYPES) {
      const parents = [...new Set(rels.filter((r) => r.type === type).map((r) => r.personAId))];
      for (let i = 0; i < parents.length; i += 2) famOf(parents.slice(i, i + 2)).children.push({ id: child, type });
    }
  });

  const famIds = new Map<Fam, string>();
  [...fams.values()].forEach((fam, i) => famIds.set(fam, `@F${i + 1}@`));

  const lines: string[] = [
    '0 HEAD',
    '1 SOUR FAMILY_TREE',
    '2 NAME 家谱',
    `2 VERS ${options.version}`,
    `1 DATE ${gedcomDate(options.date.getUTCFullYear(), options.date.getUTCMonth() + 1, options.date.getUTCDate())}`,
    '1 GEDC',
    '2 VERS 5.5.1',
    '2 FORM LINEAGE-LINKED',
    '1 CHAR UTF-8',
  ];

  for (const person of persons) {
    lines.push(`0 ${ids.get(person.id)} INDI`, ...textLines(1, 'NAME', person.name));
    const aka: [string | undefined, string][] = [
      [person.courtesyName, '字'],
      [person.artName, '号'],
      ...(person.otherNames ?? []).map((name): [string, string] => [name, 'other name']),
    ];
    for (const [name, label] of aka) {
      if (name) lines.push(...textLines(1, 'NAME', name), '2 TYPE aka', `2 NOTE ${label}`);
    }
    lines.push(`1 SEX ${person.gender === Gender.MALE ? 'M' : person.gender === Gender.FEMALE ? 'F' : 'U'}`);
    const birth = gedcomDate(person.birthYear, person.birthMonth, person.birthDay);
    if (birth) lines.push('1 BIRT', `2 DATE ${birth}`);
    const death = gedcomDate(person.deathYear, person.deathMonth, person.deathDay);
    if (death) lines.push('1 DEAT', `2 DATE ${death}`);
    if (person.description) lines.push(...textLines(1, 'NOTE', person.description));
    if (person.link) lines.push(...textLines(1, 'NOTE', person.link));
    for (const [fam, id] of famIds) {
      if (fam.parents.includes(person.id)) lines.push(`1 FAMS ${id}`);
      const asChild = fam.children.find((c) => c.id === person.id);
      if (asChild) {
        lines.push(`1 FAMC ${id}`);
        const pedigree = PEDIGREE[asChild.type];
        if (pedigree) lines.push(`2 PEDI ${pedigree}`);
      }
    }
    for (const r of inside) {
      const rela = ASSOCIATIONS[r.type];
      if (!rela || (r.personAId !== person.id && r.personBId !== person.id)) continue;
      const other = r.personAId === person.id ? r.personBId : r.personAId;
      lines.push(`1 ASSO ${ids.get(other)}`, `2 RELA ${rela}`);
    }
  }

  for (const [fam, id] of famIds) {
    lines.push(`0 ${id} FAM`);
    // HUSB for a man, WIFE for a woman; a person of unknown gender takes the free one
    const men = fam.parents.filter((p) => byId.get(p)?.gender === Gender.MALE);
    const women = fam.parents.filter((p) => byId.get(p)?.gender === Gender.FEMALE);
    const others = fam.parents.filter((p) => !men.includes(p) && !women.includes(p));
    others.forEach((p) => (men.length <= women.length ? men : women).push(p));
    men.forEach((p) => lines.push(`1 HUSB ${ids.get(p)}`));
    women.forEach((p) => lines.push(`1 WIFE ${ids.get(p)}`));
    for (const union of fam.unions) {
      const start = gedcomDate(union.startYear, union.startMonth, union.startDay);
      const event = union.type === RelationshipType.BETROTHED ? 'ENGA' : union.type === RelationshipType.PARTNER ? null : 'MARR';
      if (event) lines.push(`1 ${event}`, ...(start ? [`2 DATE ${start}`] : []));
      const note = COUPLE_NOTES[union.type];
      if (note) lines.push(`1 NOTE ${note}${start && !event ? `, from ${start}` : ''}`);
      const end = gedcomDate(union.endYear, union.endMonth, union.endDay);
      if (end) lines.push(`1 NOTE Ended ${end}`);
    }
    fam.children.forEach((c) => lines.push(`1 CHIL ${ids.get(c.id)}`));
  }

  lines.push('0 TRLR');
  return lines.join('\r\n') + '\r\n';
}

export interface ExportJsonOptions {
  /** The app's address, so avatar addresses are complete */
  origin: string;
  version: string;
  date: Date;
  /** The person the family was exported for */
  rootId: string;
}

/** Every field the app has, without fields left empty */
export function toExportJson(persons: Person[], relationships: Relationship[], options: ExportJsonOptions): string {
  const clean = <T extends object>(item: T) =>
    Object.fromEntries(
      Object.entries(item).filter(
        ([key, value]) =>
          !['relativeGeneration', 'rev'].includes(key) &&
          value !== null &&
          value !== undefined &&
          value !== '' &&
          !(Array.isArray(value) && value.length === 0)
      )
    );
  return JSON.stringify(
    {
      app: '家谱',
      version: options.version,
      exportedAt: options.date.toISOString(),
      rootPersonId: options.rootId,
      persons: persons.map((p) => clean({ ...p, avatar: p.avatar ? new URL(p.avatar, options.origin).href : null })),
      relationships: relationships.map(clean),
    },
    null,
    2
  );
}
