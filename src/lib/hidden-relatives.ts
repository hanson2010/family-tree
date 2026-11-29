import type { Relationship } from '@/types';
import { Gender, RelationshipType } from '@/types';

/**
 * Where the drawn tree is cut: relatives of drawn persons who are not drawn, because they are
 * beyond the generation range (above or below) or do not match the filters. Each place becomes a
 * short open-ended line: up from a person to their hidden parents, down from a person (or from
 * the middle of a couple's line) to hidden children, and out to the side to hidden partners.
 * Siblings have none of their own: they are the hidden children of drawn parents, or behind the
 * line to hidden parents.
 */

export type HiddenReason = 'above' | 'below' | 'filter';
export type StubDirection = 'up' | 'down' | 'left' | 'right';

export interface HiddenStub {
  id: string;
  /** The drawn person it starts from, or two drawn partners whose hidden children it leads to */
  anchorIds: string[];
  direction: StubDirection;
  kind: 'parents' | 'children' | 'partners';
  /** The relationship type its line is drawn as */
  type: RelationshipType;
  hidden: { id: string; reason: HiddenReason }[];
}

const PARENTAL = [RelationshipType.PARENT_CHILD, RelationshipType.ADOPTIVE_PARENT, RelationshipType.FOSTER_PARENT];
const COUPLES = [RelationshipType.SPOUSE, RelationshipType.CONCUBINE, RelationshipType.BETROTHED, RelationshipType.PARTNER];
/** A stub standing for several relationships is drawn as the first of their types here */
const TYPE_ORDER = [...PARENTAL, ...COUPLES];

export function hiddenStubs(
  drawn: Set<string>,
  relationships: Relationship[],
  reasonOf: (personId: string) => HiddenReason | null,
  positionOf: (personId: string) => { x: number; y: number } | undefined,
  genderOf: (personId: string) => Gender | undefined,
  /** Partners at most about this far apart sit side by side */
  nodeSpacing: number
): HiddenStub[] {
  const stubs = new Map<string, HiddenStub>();
  const add = (key: string, stub: Omit<HiddenStub, 'id' | 'hidden' | 'type'>, type: RelationshipType, hidden: string, reason: HiddenReason) => {
    let entry = stubs.get(key);
    if (!entry) stubs.set(key, (entry = { ...stub, id: key, type, hidden: [] }));
    if (TYPE_ORDER.indexOf(type) < TYPE_ORDER.indexOf(entry.type)) entry.type = type;
    if (!entry.hidden.some((h) => h.id === hidden)) entry.hidden.push({ id: hidden, reason });
  };
  const isPartners = (a: string, b: string) =>
    relationships.some(
      (r) => COUPLES.includes(r.type) && ((r.personAId === a && r.personBId === b) || (r.personAId === b && r.personBId === a))
    );
  const sideBySide = (a: string, b: string) => {
    const p = positionOf(a);
    const q = positionOf(b);
    return !!p && !!q && Math.abs(p.y - q.y) < 1 && Math.abs(p.x - q.x) < 2 * nodeSpacing - 1;
  };

  for (const r of relationships) {
    const aDrawn = drawn.has(r.personAId);
    const bDrawn = drawn.has(r.personBId);
    if (aDrawn === bDrawn) continue;
    const [shown, hidden] = aDrawn ? [r.personAId, r.personBId] : [r.personBId, r.personAId];
    const reason = reasonOf(hidden);
    if (!reason) continue;

    if (PARENTAL.includes(r.type) && hidden === r.personAId) {
      add(`${shown}|up`, { anchorIds: [shown], direction: 'up', kind: 'parents' }, r.type, hidden, reason);
    } else if (PARENTAL.includes(r.type)) {
      // A hidden child: from the middle of their drawn parents' line when those sit side by side,
      // else from the mother (or the parent drawn)
      const parents = relationships
        .filter((s) => s.type === r.type && s.personBId === hidden && drawn.has(s.personAId))
        .map((s) => s.personAId)
        .sort();
      const [p, q] = parents;
      if (q && isPartners(p, q) && sideBySide(p, q)) {
        add(`${p}+${q}|down`, { anchorIds: [p, q], direction: 'down', kind: 'children' }, r.type, hidden, reason);
      } else {
        const from = parents.find((id) => genderOf(id) === Gender.FEMALE) ?? parents[0] ?? shown;
        add(`${from}|down`, { anchorIds: [from], direction: 'down', kind: 'children' }, r.type, hidden, reason);
      }
    } else if (COUPLES.includes(r.type)) {
      add(`${shown}|side`, { anchorIds: [shown], direction: 'right', kind: 'partners' }, r.type, hidden, reason);
    }
  }

  // A hidden partner's line goes out on the side away from the drawn partners
  for (const stub of stubs.values()) {
    if (stub.kind !== 'partners') continue;
    const [id] = stub.anchorIds;
    const x = positionOf(id)?.x ?? 0;
    const partnersRight = relationships.some((r) => {
      if (!COUPLES.includes(r.type) || (r.personAId !== id && r.personBId !== id)) return false;
      const other = r.personAId === id ? r.personBId : r.personAId;
      return drawn.has(other) && (positionOf(other)?.x ?? x) > x;
    });
    stub.direction = partnersRight ? 'left' : 'right';
  }
  return [...stubs.values()];
}
