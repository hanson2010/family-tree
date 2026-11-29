'use client';

import * as React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Maximize2, Minus, Plus } from 'lucide-react';
import type { Person, Relationship, GraphNode } from '@/types';
import { Gender as GenderEnum, RelationshipType } from '@/types';
import { getChineseRelationshipLabel } from '@/lib/chinese-kinship';
import { useKinshipSettings } from '@/components/KinshipSettingsProvider';
import { closeKinIds } from '@/lib/kinship-scope';
import { DEFAULT_LAYOUT_OPTIONS, PARENTAL_TYPES, PARTNER_TYPES, layoutFamilyTree } from '@/lib/tree-layout';
import { cn } from '@/lib/utils';
import { hiddenStubs, type HiddenReason, type HiddenStub, type StubDirection } from '@/lib/hidden-relatives';
import { marriageOrdinals } from '@/lib/marriage-order';
import { useLocale } from '@/components/LocaleProvider';

interface FamilyTreeCanvasProps {
  /** Persons to draw, with relativeGeneration set */
  persons: Person[];
  /** Persons drawn only to keep a filtered tree connected; shown faded */
  connectorIds?: Set<string>;
  /** Persons used to work out kinship terms; defaults to `persons` */
  allPersons?: Person[];
  relationships: Relationship[];
  selectedPersonId: string | null;
  /** Changes when the selected person is chosen again: the view centers on them once more */
  recenterRequest?: number;
  /**
   * Search results: where each of `persons` goes, instead of the family tree around the selected
   * person. Choosing a person then shows their details without moving the view.
   */
  forestPositions?: Map<string, { x: number; y: number }> | null;
  /** Where the search results are first viewed (in `forestPositions` terms) */
  forestFocus?: { x: number; y: number } | null;
  onSelectPerson: (personId: string) => void;
  onEditPerson?: (person: Person) => void;
  /** Why a person is not drawn: beyond the generation range, or not matching the filters; null otherwise */
  hiddenReason?: (personId: string) => HiddenReason | null;
  /** Whether the generation range can grow by one upward (above) or downward (below) */
  canExtendRange?: Record<'above' | 'below', boolean>;
  /** Grow the generation range by one, from an open-ended line */
  onExtendRange?: (direction: 'above' | 'below') => void;
}

type TreeNode = GraphNode & Pick<Person, 'birthYear' | 'deathYear'> & { kinship?: string };

interface TooltipState {
  x: number;
  y: number;
  name: string;
  years: string;
  kinship: string;
  /** A further line, in small type */
  note?: string;
}

/** Length of an open-ended line to relatives not drawn, beyond the person's circle */
const STUB_LENGTH = 28;
const STUB_UNIT: Record<StubDirection, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
/** Where a stub starts: at the circle's edge, or on a couple's line for their hidden children */
const stubStart = (stub: HiddenStub) => (stub.anchorIds.length > 1 ? 0 : NODE_RADIUS + 3);
const stubLine = (stub: HiddenStub) => {
  const [dx, dy] = STUB_UNIT[stub.direction];
  const s = stubStart(stub);
  return `M${dx * s},${dy * s}L${dx * (s + STUB_LENGTH)},${dy * (s + STUB_LENGTH)}`;
};

// Color scales for generations
const MALE_COLORS: Record<number, string> = {
  [-3]: '#1E3A8A',
  [-2]: '#1E40AF',
  [-1]: '#1D4ED8',
  0: '#2563EB',
  1: '#3B82F6',
  2: '#60A5FA',
  3: '#93C5FD',
};

const FEMALE_COLORS: Record<number, string> = {
  [-3]: '#D97706',
  [-2]: '#F59E0B',
  [-1]: '#FBBF24',
  0: '#FCD34D',
  1: '#FDE68A',
  2: '#FEF3C7',
  3: '#FFFBEB',
};

const UNKNOWN_COLOR = '#A8A29E';
const INK = '#2B2622';
const BRAND = '#B5402A';
const UNKNOWN_KINSHIP = '未知关系';

const NODE_RADIUS = 26;
/** Smallest text in the tree (kinship terms), in tree units */
const SMALLEST_FONT = 11;
/** The view never zooms out so far that text drops below this size on screen */
const MIN_SCREEN_FONT_PX = 9;
const MIN_FIT_SCALE = MIN_SCREEN_FONT_PX / SMALLEST_FONT;
const MAX_FIT_SCALE = 1.25;
/** Room around the persons for their labels and the arches above a row */
const TREE_PAD_X = 60;
const TREE_PAD_TOP = NODE_RADIUS + 24;
const TREE_PAD_BOTTOM = NODE_RADIUS + 48;
/** Space kept clear between the tree and the canvas edge */
const VIEW_MARGIN = 16;
const MOVE_DURATION = 600;
/** Persons shown only to connect a filtered tree */
const CONNECTOR_OPACITY = 0.5;
const CONNECTOR_RING = '#6B645B';
const LINK_OPACITY = 0.85;
/** Lines of other persons while one person is hovered */
const FADED_LINK_OPACITY = 0.12;

// Generation range to display: ancestors (negative) to descendants (positive)
const GENERATION_MIN = -3;
const GENERATION_MAX = 3;

/** A line between two persons, redrawn from their current positions */
interface TreeLink {
  id: string;
  type: RelationshipType;
  /** The persons this line belongs to, for highlighting */
  personIds: string[];
  path: () => string;
}

/**
 * How each relationship's line is drawn. Lines have round caps, which lengthen each dash by the
 * line width and shorten each gap by as much; `legendDash` is the pattern in the legend's sample.
 * The partner lines differ in pattern as well: wife solid, concubine dashed, betrothed dotted,
 * partner dash-dot; so do the parent lines: birth solid, adoptive long dashes, foster dots.
 */
function linkStyle(type: RelationshipType): { stroke: string; width: number; dash: string | null; legendDash?: string } {
  switch (type) {
    case RelationshipType.PARENT_CHILD:
      return { stroke: '#8C857B', width: 1.5, dash: null };
    case RelationshipType.ADOPTIVE_PARENT:
      return { stroke: '#8C857B', width: 1.5, dash: '8,5', legendDash: '5,4' };
    case RelationshipType.FOSTER_PARENT:
      return { stroke: '#8C857B', width: 1.5, dash: '0.1,4', legendDash: '0.1,3.5' };
    case RelationshipType.SPOUSE:
      return { stroke: BRAND, width: 2, dash: null };
    case RelationshipType.BETROTHED:
      return { stroke: BRAND, width: 2, dash: '0.1,5', legendDash: '0.1,3.5' };
    case RelationshipType.PARTNER:
      return { stroke: BRAND, width: 2, dash: '6,5,0.1,5', legendDash: '4,4,0.1,4' };
    case RelationshipType.CONCUBINE:
      return { stroke: '#4D7C5B', width: 2, dash: '7,7', legendDash: '4,4' };
    default:
      return { stroke: '#B9B1A6', width: 1.5, dash: '3,5' };
  }
}

function nodeColor(node: Pick<TreeNode, 'gender' | 'relativeGeneration'>): string {
  const gen = node.relativeGeneration ?? 0;
  if (node.gender === GenderEnum.MALE) return MALE_COLORS[gen] ?? MALE_COLORS[0];
  if (node.gender === GenderEnum.FEMALE) return FEMALE_COLORS[gen] ?? FEMALE_COLORS[0];
  return UNKNOWN_COLOR;
}

/** Short text shown inside a node that has no avatar */
function shortName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  if (/[㐀-鿿]/.test(trimmed)) {
    return trimmed.length <= 2 ? trimmed : trimmed.slice(-2);
  }
  return trimmed
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');
}

function truncate(name: string, max: number): string {
  return name.length > max ? `${name.slice(0, max)}…` : name;
}

function lifeYears(node: Pick<Person, 'birthYear' | 'deathYear'>): string {
  if (!node.birthYear && !node.deathYear) return '';
  return `${node.birthYear ?? '?'} – ${node.deathYear ?? ''}`.trim();
}

/** Ids of everyone reachable from the center person through relationships */
function findConnectedPersons(centerId: string, persons: Person[], relationships: Relationship[]): Set<string> {
  const adjacency = new Map<string, string[]>();
  persons.forEach((p) => adjacency.set(p.id, []));
  relationships.forEach((rel) => {
    const aList = adjacency.get(rel.personAId);
    const bList = adjacency.get(rel.personBId);
    if (aList && bList) {
      aList.push(rel.personBId);
      bList.push(rel.personAId);
    }
  });

  const connected = new Set<string>([centerId]);
  const queue = [centerId];
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const neighborId of adjacency.get(currentId) ?? []) {
      if (!connected.has(neighborId)) {
        connected.add(neighborId);
        queue.push(neighborId);
      }
    }
  }
  return connected;
}

/**
 * One line per relationship, from person to person: an S-curve from parent to child, a straight
 * line otherwise. Two persons in the same row with someone between them get an arch over them.
 */
function treeLinks(
  relationships: Relationship[],
  at: (id: string) => { x: number; y: number },
  genderOf: (id: string) => GenderEnum | undefined
): TreeLink[] {
  const { nodeSpacing } = DEFAULT_LAYOUT_OPTIONS;
  type Point = { x: number; y: number };
  const sideBySide = (a: Point, b: Point) => Math.abs(a.y - b.y) < 1 && Math.abs(a.x - b.x) < 2 * nodeSpacing - 1;
  const curve = (from: Point, to: Point) => {
    const midY = (from.y + to.y) / 2;
    return `M${from.x},${from.y}C${from.x},${midY} ${to.x},${midY} ${to.x},${to.y}`;
  };
  const arePartners = (a: string, b: string) =>
    relationships.some(
      (r) =>
        PARTNER_TYPES.includes(r.type) &&
        ((r.personAId === a && r.personBId === b) || (r.personAId === b && r.personBId === a))
    );
  const links: TreeLink[] = [];

  // Parent and child: one curve per child from a couple, from the middle of their marriage line
  // when they sit side by side, else from the mother (a wife may sit between them); otherwise one
  // curve from each parent
  const parentLinks = new Map<string, Relationship[]>();
  relationships
    .filter((r) => PARENTAL_TYPES.includes(r.type))
    .forEach((r) => parentLinks.set(r.personBId, [...(parentLinks.get(r.personBId) ?? []), r]));
  parentLinks.forEach((rels, childId) => {
    // Pair parents who are partners, those of the same kind first (birth parents, adoptive
    // parents), so that a child with birth and adoptive parents still has one curve from each couple
    const left = [...new Map(rels.map((r) => [r.personAId, r])).values()];
    const pairs: [Relationship, Relationship][] = [];
    for (const sameKind of [true, false]) {
      for (let i = 0; i < left.length; i++) {
        const j = left.findIndex(
          (s, k) => k > i && (!sameKind || s.type === left[i].type) && arePartners(left[i].personAId, s.personAId)
        );
        if (j < 0) continue;
        pairs.push([left[i], left[j]]);
        left.splice(j, 1);
        left.splice(i, 1);
        i--;
      }
    }
    pairs.forEach(([r, s]) => {
      const [p, q] = [r.personAId, s.personAId];
      const mother = genderOf(p) === GenderEnum.FEMALE ? p : q;
      links.push({
        id: `couple-${childId}-${p}`,
        type: r.type === s.type ? r.type : RelationshipType.PARENT_CHILD,
        personIds: [p, q, childId],
        path: () => {
          const a = at(p);
          const b = at(q);
          const start = sideBySide(a, b) ? { x: (a.x + b.x) / 2, y: a.y } : at(mother);
          return curve(start, at(childId));
        },
      });
    });
    left.forEach((r) =>
      links.push({
        id: r.id,
        type: r.type,
        personIds: [r.personAId, r.personBId],
        path: () => curve(at(r.personAId), at(r.personBId)),
      })
    );
  });

  // Other relationships join the two persons; over persons in between, an arch whose height grows
  // with how many it passes, so arches from one person fan out
  relationships
    .filter((r) => !PARENTAL_TYPES.includes(r.type))
    .forEach((rel) =>
      links.push({
        id: rel.id,
        type: rel.type,
        personIds: [rel.personAId, rel.personBId],
        path: () => {
          const a = at(rel.personAId);
          const b = at(rel.personBId);
          const [left, right] = a.x <= b.x ? [a, b] : [b, a];
          if (Math.abs(a.y - b.y) < 1 && !sideBySide(a, b)) {
            const between = Math.max(1, Math.round((right.x - left.x) / nodeSpacing) - 1);
            const rise = Math.min(46, 12 + 11 * (between - 1));
            return `M${left.x},${left.y - NODE_RADIUS}Q${(left.x + right.x) / 2},${left.y - NODE_RADIUS - 2 * rise} ${right.x},${right.y - NODE_RADIUS}`;
          }
          return `M${a.x},${a.y}L${b.x},${b.y}`;
        },
      })
    );
  return links;
}

export function FamilyTreeCanvas({
  persons,
  connectorIds,
  allPersons,
  relationships,
  selectedPersonId,
  recenterRequest = 0,
  forestPositions = null,
  forestFocus = null,
  onSelectPerson,
  onEditPerson,
  hiddenReason,
  canExtendRange,
  onExtendRange,
}: FamilyTreeCanvasProps) {
  // Read when a line is clicked, so changing them does not redraw the tree
  const extendRef = useRef({ canExtendRange, onExtendRange });
  extendRef.current = { canExtendRange, onExtendRange };
  const { t } = useLocale();
  const { options: kinshipOptions } = useKinshipSettings();
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const nodesRef = useRef<TreeNode[]>([]);
  // Node positions survive redraws, so the tree moves instead of being reshuffled
  const positionsRef = useRef(new Map<string, { x: number; y: number }>());
  // The center person and the persons drawn when the view was last aimed
  const lastViewRef = useRef<string | null>(null);
  // Where the persons drawn are heading, so a view aimed while they glide aims at the end
  const targetRef = useRef(new Map<string, { x: number; y: number }>());

  const [isEmpty, setIsEmpty] = useState(false);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [hasMarriageOrder, setHasMarriageOrder] = useState(false);
  const [hasHiddenStubs, setHasHiddenStubs] = useState(false);
  // What the legend lists: the genders and relationship types drawn, joined into one string so
  // an unchanged view does not render again
  const [legendKeys, setLegendKeys] = useState('');
  const inLegend = new Set(legendKeys.split(','));

  const kinshipPersons = allPersons ?? persons;
  const selfLabel = t('self');

  /**
   * Show the whole tree, zoomed out no further than the minimum text size, with `focus` (a person,
   * at their position in `positions`, or a point) as close to the middle as possible; a point is
   * for search results, which are centered as a whole when they fit. The view
   * stops where the tree's edge meets the canvas edge: a tree that fits stays fully in view,
   * and a larger one never shows empty space beyond its edge. Positions are where the persons
   * are heading unless given.
   */
  const centerOn = useCallback((
    focus: string | { x: number; y: number } | null,
    duration: number,
    positions?: Map<string, { x: number; y: number }>
  ) => {
    const svgEl = svgRef.current;
    const zoom = zoomRef.current;
    const nodes = nodesRef.current;
    if (!svgEl || !zoom || nodes.length === 0) return;

    const { width, height } = svgEl.getBoundingClientRect();
    if (!width || !height) return;

    const target = positions ?? targetRef.current;
    const points = nodes.map((n) => target.get(n.id) ?? { x: n.x ?? 0, y: n.y ?? 0 });
    const minX = Math.min(...points.map((p) => p.x)) - TREE_PAD_X;
    const maxX = Math.max(...points.map((p) => p.x)) + TREE_PAD_X;
    const minY = Math.min(...points.map((p) => p.y)) - TREE_PAD_TOP;
    const maxY = Math.max(...points.map((p) => p.y)) + TREE_PAD_BOTTOM;
    const viewWidth = Math.max(1, width - 2 * VIEW_MARGIN);
    const viewHeight = Math.max(1, height - 2 * VIEW_MARGIN);

    const fitScale = Math.min(viewWidth / (maxX - minX), viewHeight / (maxY - minY));
    const k = Math.max(MIN_FIT_SCALE, Math.min(MAX_FIT_SCALE, fitScale));

    // The view's center may move between the two positions that put a tree edge on a view edge
    const clampCenter = (value: number, low: number, high: number, viewSize: number) => {
      const a = low + viewSize / (2 * k);
      const b = high - viewSize / (2 * k);
      return Math.min(Math.max(value, Math.min(a, b)), Math.max(a, b));
    };
    let at: { x: number; y: number };
    if (focus !== null && typeof focus === 'object') {
      const fits = fitScale >= k;
      at = fits ? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 } : focus;
    } else {
      at = points[Math.max(0, nodes.findIndex((n) => n.id === focus))];
    }
    const cx = clampCenter(at.x, minX, maxX, viewWidth);
    const cy = clampCenter(at.y, minY, maxY, viewHeight);

    const transform = d3.zoomIdentity.translate(width / 2 - k * cx, height / 2 - k * cy).scale(k);
    const svg = d3.select(svgEl);
    if (duration > 0) {
      svg.transition().duration(duration).call(zoom.transform, transform);
    } else {
      svg.call(zoom.transform, transform);
    }
  }, []);

  const zoomBy = useCallback((factor: number) => {
    const svgEl = svgRef.current;
    const zoom = zoomRef.current;
    if (!svgEl || !zoom) return;
    d3.select(svgEl).transition().duration(200).call(zoom.scaleBy, factor);
  }, []);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    setTooltip(null);

    // The layout is centered on (0, 0); the zoom transform places it in the viewport.
    const isForest = !!forestPositions;
    const centerId = isForest
      ? selectedPersonId && forestPositions.has(selectedPersonId)
        ? selectedPersonId
        : persons[0]?.id ?? null
      : selectedPersonId || (persons.length > 0 ? persons[0].id : null);
    // The tree is the selected person's own piece of the persons that may be drawn (within the
    // generation range, the filters and their connectors): connected to them through drawn persons
    // only, so a relative linked only through someone outside the range (蒋介卿, through his
    // father, for 蒋万安) is left out rather than drawn apart
    const inRange = persons.filter((person) => {
      const gen = person.relativeGeneration ?? 0;
      return gen >= GENERATION_MIN && gen <= GENERATION_MAX;
    });
    const connectedIds =
      !isForest && centerId ? findConnectedPersons(centerId, inRange, relationships) : new Set<string>();
    const visiblePersons = isForest
      ? persons.filter((person) => forestPositions.has(person.id))
      : inRange.filter((person) => connectedIds.has(person.id));
    const visibleIds = new Set(visiblePersons.map((p) => p.id));
    // Search results keep their view while persons are chosen in them
    const viewKey = `${isForest ? 'forest' : centerId}|${[...visibleIds].sort().join(',')}`;
    // Search results are viewed from their largest tree, not from whoever happens to be selected
    const aim = isForest && forestFocus ? forestFocus : centerId;

    const saved = positionsRef.current;
    const isFreshLayout = visiblePersons.every((p) => !saved.has(p.id));

    const visibleRelationships = relationships.filter(
      (rel) => visibleIds.has(rel.personAId) && visibleIds.has(rel.personBId)
    );
    const settled = isForest ? forestPositions : layoutFamilyTree(visiblePersons, visibleRelationships).positions;
    targetRef.current = settled;
    // Kinship terms only for relatives within 四代 of the selected person (and their spouses)
    const closeIds = !isForest && selectedPersonId ? closeKinIds(selectedPersonId, relationships) : null;

    const nodes: TreeNode[] = visiblePersons.map((person) => {
      const position = settled.get(person.id)!;
      let kinship: string | undefined;
      // Search results have no center person, so no kinship terms
      if (isForest) {
        kinship = undefined;
      } else if (person.id === selectedPersonId) {
        kinship = selfLabel;
      } else if (selectedPersonId && closeIds?.has(person.id)) {
        try {
          const term = getChineseRelationshipLabel(selectedPersonId, person.id, kinshipPersons, relationships, kinshipOptions);
          if (term && term !== UNKNOWN_KINSHIP) kinship = term;
        } catch {
          // No kinship term for this pair
        }
      }
      return { ...person, kinship, x: position.x, y: position.y };
    });
    const previous = new Map(Array.from(saved).filter(([id]) => visibleIds.has(id)));

    nodesRef.current = nodes;
    setIsEmpty(nodes.length === 0);
    if (nodes.length === 0) {
      setLegendKeys('');
      return;
    }

    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const at = (id: string) => {
      const n = nodeById.get(id)!;
      return { x: n.x ?? 0, y: n.y ?? 0 };
    };
    const links = treeLinks(visibleRelationships, at, (id) => nodeById.get(id)?.gender);

    const g = svg.append('g');
    const defs = svg.append('defs');
    let glide: d3.Timer | null = null;

    // Links
    const link = g
      .append('g')
      .attr('fill', 'none')
      .attr('stroke-linecap', 'round')
      .attr('stroke-linejoin', 'round')
      .selectAll('path')
      .data(links)
      .enter()
      .append('path')
      .attr('stroke', (d) => linkStyle(d.type).stroke)
      .attr('stroke-width', (d) => linkStyle(d.type).width)
      .attr('stroke-dasharray', (d) => linkStyle(d.type).dash)
      .attr('stroke-opacity', LINK_OPACITY);

    // Open-ended lines where relatives are not drawn (hidden-relatives.ts), fading out; not for
    // search results
    const personById = new Map(kinshipPersons.map((p) => [p.id, p]));
    const stubs =
      !isForest && hiddenReason
        ? hiddenStubs(visibleIds, relationships, hiddenReason, (id) => settled.get(id), (id) => personById.get(id)?.gender, DEFAULT_LAYOUT_OPTIONS.nodeSpacing)
        : [];
    setHasHiddenStubs(stubs.length > 0);
    setLegendKeys(
      [...new Set([...nodes.map((n) => n.gender), ...links.map((l) => l.type), ...stubs.map((s) => s.type)])].sort().join(',')
    );
    const maskId = (stub: HiddenStub) => `stub-fade-${stub.direction}-${stubStart(stub)}`;
    new Map(stubs.map((s) => [maskId(s), s])).forEach((s, id) => {
      // White at the start, black at the end, in the stub's own coordinates
      const [dx, dy] = STUB_UNIT[s.direction];
      const start = stubStart(s);
      const gradient = defs
        .append('linearGradient')
        .attr('id', `${id}-gradient`)
        .attr('gradientUnits', 'userSpaceOnUse')
        .attr('x1', dx * start)
        .attr('y1', dy * start)
        .attr('x2', dx * (start + STUB_LENGTH))
        .attr('y2', dy * (start + STUB_LENGTH));
      gradient.append('stop').attr('offset', 0).attr('stop-color', '#FFFFFF');
      gradient.append('stop').attr('offset', 1).attr('stop-color', '#000000');
      const extent = NODE_RADIUS + STUB_LENGTH + 20;
      defs
        .append('mask')
        .attr('id', id)
        .attr('maskUnits', 'userSpaceOnUse')
        .attr('x', -extent)
        .attr('y', -extent)
        .attr('width', 2 * extent)
        .attr('height', 2 * extent)
        .append('rect')
        .attr('x', -extent)
        .attr('y', -extent)
        .attr('width', 2 * extent)
        .attr('height', 2 * extent)
        .attr('fill', `url(#${id}-gradient)`);
    });
    const rangeReason = (s: HiddenStub) => s.hidden.find((h) => h.reason !== 'filter')?.reason as 'above' | 'below' | undefined;
    const canClick = (s: HiddenStub) => {
      const reason = rangeReason(s);
      return !!reason && !!extendRef.current.onExtendRange && !!extendRef.current.canExtendRange?.[reason];
    };
    const stub = g
      .append('g')
      .selectAll<SVGGElement, HiddenStub>('g')
      .data(stubs)
      .enter()
      .append('g')
      .style('cursor', (s) => (canClick(s) ? 'pointer' : 'default'));
    stub
      .append('path')
      .attr('d', stubLine)
      .attr('fill', 'none')
      .attr('stroke', (s) => linkStyle(s.type).stroke)
      .attr('stroke-width', (s) => linkStyle(s.type).width)
      .attr('stroke-dasharray', (s) => linkStyle(s.type).dash)
      .attr('stroke-linecap', 'round')
      .attr('stroke-opacity', LINK_OPACITY)
      .attr('mask', (s) => `url(#${maskId(s)})`);
    // A wider, invisible line to point at
    stub.append('path').attr('d', stubLine).attr('fill', 'none').attr('stroke', 'transparent').attr('stroke-width', 14);
    stub
      .filter((s) => s.hidden.length > 1)
      .append('text')
      .attr('x', (s) => STUB_UNIT[s.direction][0] * (stubStart(s) + STUB_LENGTH + 8))
      .attr('y', (s) => STUB_UNIT[s.direction][1] * (stubStart(s) + STUB_LENGTH + 8))
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'central')
      .attr('font-size', '10px')
      .attr('font-weight', '600')
      .attr('fill', '#8C857B')
      .text((s) => s.hidden.length);

    // Nodes
    const node = g
      .append('g')
      .selectAll<SVGGElement, TreeNode>('g')
      .data(nodes)
      .enter()
      .append('g')
      .attr('class', (d) => (d.id === selectedPersonId ? 'tree-node is-selected' : 'tree-node'))
      // Connectors do not match the filters: faded and in grey
      .attr('opacity', (d) => (connectorIds?.has(d.id) ? CONNECTOR_OPACITY : null))
      .style('filter', (d) => (connectorIds?.has(d.id) ? 'grayscale(1)' : null));

    // Halo behind the selected person
    node
      .filter((d) => d.id === selectedPersonId)
      .append('circle')
      .attr('r', NODE_RADIUS + 11)
      .attr('fill', BRAND)
      .attr('opacity', 0.12);

    // Ring shown on hover and on the selected person
    node
      .append('circle')
      .attr('class', 'node-ring')
      .attr('r', NODE_RADIUS + 5)
      .attr('fill', 'none')
      .attr('stroke', BRAND)
      .attr('stroke-width', 2.5);

    node
      .append('circle')
      .attr('r', NODE_RADIUS)
      .attr('fill', (d) => (d.avatar ? '#F3F0EA' : nodeColor(d)))
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 2.5)
      .style('filter', 'drop-shadow(0 1px 2px rgba(43, 38, 34, 0.25))');

    // Dashed ring marking a connector
    node
      .filter((d) => !!connectorIds?.has(d.id))
      .append('circle')
      .attr('r', NODE_RADIUS + 4)
      .attr('fill', 'none')
      .attr('stroke', CONNECTOR_RING)
      .attr('stroke-width', 1.5)
      .attr('stroke-dasharray', '4,3');

    node.each(function (d) {
      const nodeGroup = d3.select(this);

      if (d.avatar) {
        const clipId = `clip-${d.id}`;
        defs.append('clipPath').attr('id', clipId).append('circle').attr('r', NODE_RADIUS - 1.5);
        nodeGroup
          .append('image')
          .attr('href', d.avatar)
          .attr('width', NODE_RADIUS * 2)
          .attr('height', NODE_RADIUS * 2)
          .attr('x', -NODE_RADIUS)
          .attr('y', -NODE_RADIUS)
          .attr('clip-path', `url(#${clipId})`)
          .attr('preserveAspectRatio', 'xMidYMid slice');
      } else {
        const fill = nodeColor(d);
        nodeGroup
          .append('text')
          .attr('text-anchor', 'middle')
          .attr('dominant-baseline', 'central')
          .attr('font-size', '14px')
          .attr('font-weight', '600')
          .attr('fill', d3.hsl(fill).l > 0.62 ? INK : '#FFFFFF')
          .text(shortName(d.name));
      }

      // Name and kinship term below the node
      nodeGroup
        .append('text')
        .attr('class', 'node-label')
        .attr('y', NODE_RADIUS + 17)
        .attr('text-anchor', 'middle')
        .attr('font-size', '12.5px')
        .attr('font-weight', '600')
        .attr('fill', INK)
        .text(truncate(d.name, 8));

      if (d.kinship) {
        nodeGroup
          .append('text')
          .attr('class', 'node-label')
          .attr('y', NODE_RADIUS + 32)
          .attr('text-anchor', 'middle')
          .attr('font-size', `${SMALLEST_FONT}px`)
          .attr('fill', BRAND)
          .text(truncate(d.kinship, 10));
      }

      // Lock badge for private persons
      if (d.isPrivate) {
        const badge = nodeGroup
          .append('g')
          .attr('transform', `translate(${NODE_RADIUS * 0.72}, ${-NODE_RADIUS * 0.72})`);
        badge.append('circle').attr('r', 8).attr('fill', '#FFFFFF').attr('stroke', '#D6CFC4');
        badge
          .append('path')
          .attr('d', 'M-3.2,-0.6h6.4v4.4h-6.4z M-1.9,-0.6v-1.5a1.9,1.9 0 0 1 3.8,0v1.5')
          .attr('fill', 'none')
          .attr('stroke', '#6B645B')
          .attr('stroke-width', 1.1)
          .attr('stroke-linejoin', 'round');
      }
    });

    node.on('click', (event, d) => {
      event.stopPropagation();
      if (d.id !== selectedPersonId) onSelectPerson(d.id);
    });

    if (onEditPerson) {
      node.on('dblclick', (event, d) => {
        event.stopPropagation();
        const person = persons.find((p) => p.id === d.id);
        if (person) onEditPerson(person);
      });
    }

    // Hover tooltip
    const tooltipPosition = (event: MouseEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      return { x: event.clientX - (rect?.left ?? 0) + 14, y: event.clientY - (rect?.top ?? 0) - 12 };
    };
    // While a person is hovered, their own lines stay strong and the rest fade
    const linkById = new Map(links.map((l) => [l.id, l]));
    const highlight = (personId: string | null) => {
      const isTheirs = (l: TreeLink) => !personId || l.personIds.includes(personId);
      link.attr('stroke-opacity', (l) => (isTheirs(l) ? LINK_OPACITY : FADED_LINK_OPACITY));
      stub.attr('opacity', (s) => (!personId || s.anchorIds.includes(personId) ? 1 : FADED_LINK_OPACITY));
      badge.attr('opacity', (b) => (isTheirs(linkById.get(b.linkId)!) ? 1 : FADED_LINK_OPACITY));
    };

    node
      .on('mouseenter', (event: MouseEvent, d) => {
        setTooltip({ ...tooltipPosition(event), name: d.name, years: lifeYears(d), kinship: d.kinship ?? '' });
        highlight(d.id);
      })
      .on('mousemove', (event: MouseEvent) => {
        setTooltip((prev) => (prev ? { ...prev, ...tooltipPosition(event) } : prev));
      })
      .on('mouseleave', () => {
        setTooltip(null);
        highlight(null);
      });

    const STUB_TITLES = { parents: 'hiddenParents', children: 'hiddenChildren', partners: 'hiddenPartners' } as const;
    const MAX_NAMES = 6;
    stub
      .on('mouseenter', (event: MouseEvent, s) => {
        const names = s.hidden.map((h) => personById.get(h.id)?.name ?? '?');
        const reasons = new Set(s.hidden.map((h) => (h.reason === 'filter' ? 'filter' : 'range')));
        const note = [
          reasons.has('range') ? t(canClick(s) ? 'hiddenByRangeClick' : 'hiddenByRange') : null,
          reasons.has('filter') ? t('hiddenByFilter') : null,
        ]
          .filter(Boolean)
          .join(' · ');
        setTooltip({
          ...tooltipPosition(event),
          name: t(STUB_TITLES[s.kind]).replace('{n}', String(s.hidden.length)),
          years: names.slice(0, MAX_NAMES).join('、') + (names.length > MAX_NAMES ? '…' : ''),
          kinship: '',
          note,
        });
        highlight(s.anchorIds[0]);
      })
      .on('mousemove', (event: MouseEvent) => {
        setTooltip((prev) => (prev ? { ...prev, ...tooltipPosition(event) } : prev));
      })
      .on('mouseleave', () => {
        setTooltip(null);
        highlight(null);
      })
      .on('click', (event: MouseEvent, s) => {
        event.stopPropagation();
        const reason = rangeReason(s);
        if (reason && canClick(s)) {
          setTooltip(null);
          extendRef.current.onExtendRange?.(reason);
        }
      });

    // Marriage order: a numbered badge on each marriage line, near the end of the partner whose
    // marriages it counts (by start date, for persons married more than once)
    const ordinals = marriageOrdinals(relationships, new Map(kinshipPersons.map((p) => [p.id, p])));
    const pathById = new Map<string, SVGPathElement>();
    link.each(function (d) {
      pathById.set(d.id, this as SVGPathElement);
    });
    const badges = links.flatMap((l) =>
      (ordinals.get(l.id) ?? []).filter((o) => nodeById.has(o.personId)).map((o) => ({ ...o, linkId: l.id, type: l.type }))
    );
    const badge = g
      .append('g')
      .attr('pointer-events', 'none')
      .selectAll('g')
      .data(badges)
      .enter()
      .append('g');
    badge
      .append('circle')
      .attr('r', 7.5)
      .attr('fill', '#FFFFFF')
      .attr('stroke', (d) => linkStyle(d.type).stroke)
      .attr('stroke-width', 1.2);
    badge
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'central')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .attr('fill', (d) => linkStyle(d.type).stroke)
      .text((d) => d.ordinal);
    setHasMarriageOrder(badges.length > 0);

    const placeBadges = () =>
      badge.attr('transform', (d) => {
        const path = pathById.get(d.linkId)!;
        const length = path.getTotalLength();
        const who = at(d.personId);
        const start = path.getPointAtLength(0);
        const end = path.getPointAtLength(length);
        const distance = (p: DOMPoint) => Math.hypot(p.x - who.x, p.y - who.y);
        const fromStart = distance(start) <= distance(end);
        // A third of the way along, where lines from the same person have spread apart, and at
        // least clear of the person's circle (lines start at its edge or at its centre)
        const clear = Math.max(0, NODE_RADIUS + 11 - distance(fromStart ? start : end));
        const along = Math.min(length * 0.45, Math.max(clear, length * 0.3));
        const point = path.getPointAtLength(fromStart ? along : length - along);
        return `translate(${point.x}, ${point.y})`;
      });

    const render = () => {
      link.attr('d', (d) => d.path());
      stub.attr('transform', (s) => {
        const points = s.anchorIds.map(at);
        const x = points.reduce((sum, p) => sum + p.x, 0) / points.length;
        const y = points.reduce((sum, p) => sum + p.y, 0) / points.length;
        return `translate(${x}, ${y})`;
      });
      placeBadges();
      node.attr('transform', (d) => `translate(${d.x ?? 0}, ${d.y ?? 0})`);
      nodes.forEach((n) => saved.set(n.id, { x: n.x ?? 0, y: n.y ?? 0 }));
    };

    // Zoom and pan
    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 3])
      .on('zoom', (event) => {
        g.attr('transform', event.transform.toString());
      });
    zoomRef.current = zoom;
    svg.call(zoom).on('dblclick.zoom', null);
    g.attr('transform', d3.zoomTransform(svgEl).toString());

    if (isFreshLayout) {
      render();
      centerOn(aim, 0);
    } else {
      // When the center person or the persons drawn change (e.g. a filter), aim the view at the
      // new layout, then glide everyone there
      if (lastViewRef.current !== viewKey) centerOn(aim, MOVE_DURATION, settled);
      const place = (progress: number) => {
        nodes.forEach((n) => {
          const to = settled.get(n.id)!;
          const from = previous.get(n.id) ?? to;
          n.x = from.x + (to.x - from.x) * progress;
          n.y = from.y + (to.y - from.y) * progress;
        });
        render();
      };
      place(0);
      glide = d3.timer((elapsed) => {
        const progress = Math.min(1, elapsed / MOVE_DURATION);
        place(d3.easeCubicInOut(progress));
        if (progress >= 1) glide?.stop();
      });
    }
    lastViewRef.current = viewKey;

    return () => {
      glide?.stop();
      svg.interrupt();
    };
  }, [persons, connectorIds, kinshipPersons, relationships, selectedPersonId, forestPositions, forestFocus, onSelectPerson, onEditPerson, selfLabel, centerOn, kinshipOptions, hiddenReason, t]);

  // The selected person chosen again (from search, say): glide back to them
  const selectedRef = useRef(selectedPersonId);
  selectedRef.current = selectedPersonId;
  useEffect(() => {
    if (recenterRequest > 0) centerOn(selectedRef.current, MOVE_DURATION);
  }, [recenterRequest, centerOn]);

  return (
    <div ref={containerRef} className="tree-canvas relative h-full w-full overflow-hidden">
      <svg ref={svgRef} className="h-full w-full" />

      {isEmpty && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <p className="text-sm text-muted-foreground">{t('noPersons')}</p>
        </div>
      )}

      {/* Legend */}
      {/* Only what the current view draws */}
      <div
        className={cn(
          'absolute left-3 top-3 hidden rounded-lg border bg-card/90 px-3 py-2.5 text-xs shadow-sm backdrop-blur-sm',
          legendKeys && 'sm:block'
        )}
      >
        <div className="mb-1.5 font-medium text-muted-foreground">{t('legend')}</div>
        <div className="space-y-1.5">
          {inLegend.has(GenderEnum.MALE) && (
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-full" style={{ background: MALE_COLORS[0] }} />
              <span>{t('male')}</span>
            </div>
          )}
          {inLegend.has(GenderEnum.FEMALE) && (
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-full" style={{ background: FEMALE_COLORS[0] }} />
              <span>{t('female')}</span>
            </div>
          )}
          {[
            { type: RelationshipType.PARENT_CHILD, label: t('parentChild') },
            { type: RelationshipType.ADOPTIVE_PARENT, label: t('adoptiveParent') },
            { type: RelationshipType.FOSTER_PARENT, label: t('fosterParent') },
            { type: RelationshipType.SPOUSE, label: t('spouse') },
            { type: RelationshipType.CONCUBINE, label: t('concubine') },
            { type: RelationshipType.BETROTHED, label: t('betrothed') },
            { type: RelationshipType.PARTNER, label: t('partner') },
            // Siblings, half siblings and sworn siblings share one style
            {
              type: RelationshipType.SIBLING,
              label: t('otherRelations'),
              also: [RelationshipType.HALF_SIBLING, RelationshipType.SWORN_SIBLING],
            },
          ]
            .filter(({ type, also = [] }) => [type, ...also].some((x) => inLegend.has(x)))
            .map(({ type, label }) => {
            const style = linkStyle(type);
            return (
              <div key={type} className="flex items-center gap-2">
                <svg width="16" height="6" aria-hidden="true">
                  <line
                    x1="1"
                    y1="3"
                    x2="15"
                    y2="3"
                    stroke={style.stroke}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={style.dash ? (style.legendDash ?? '3,4') : undefined}
                  />
                </svg>
                <span>{label}</span>
              </div>
            );
          })}
          {hasMarriageOrder && (
            <div className="flex items-center gap-2">
              <svg width="12" height="12" aria-hidden="true">
                <circle cx="6" cy="6" r="5.5" fill="#FFFFFF" stroke={BRAND} strokeWidth="1" />
                <text x="6" y="6.5" textAnchor="middle" dominantBaseline="central" fontSize="8" fontWeight="700" fill={BRAND}>
                  1
                </text>
              </svg>
              <span>{t('marriageOrder')}</span>
            </div>
          )}
          {hasHiddenStubs && (
            <div className="flex items-center gap-2">
              <svg width="16" height="6" aria-hidden="true">
                <defs>
                  <linearGradient id="legend-stub-fade" gradientUnits="userSpaceOnUse" x1="1" y1="0" x2="15" y2="0">
                    <stop offset="0" stopColor="#8C857B" stopOpacity="1" />
                    <stop offset="1" stopColor="#8C857B" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <line x1="1" y1="3" x2="15" y2="3" stroke="url(#legend-stub-fade)" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <span>{t('relativesNotShown')}</span>
            </div>
          )}
          {connectorIds && connectorIds.size > 0 && (
            <div className="flex items-center gap-2">
              <svg width="12" height="12" aria-hidden="true">
                <circle cx="6" cy="6" r="4" fill="#A8A29E" opacity={CONNECTOR_OPACITY} />
                <circle cx="6" cy="6" r="5.25" fill="none" stroke={CONNECTOR_RING} strokeWidth="1" strokeDasharray="2,1.5" />
              </svg>
              <span>{t('connectorLegend')}</span>
            </div>
          )}
        </div>
      </div>

      {/* View controls */}
      <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-lg border bg-card/90 shadow-sm backdrop-blur-sm">
        {[
          { label: t('zoomIn'), icon: Plus, onClick: () => zoomBy(1.3) },
          { label: t('zoomOut'), icon: Minus, onClick: () => zoomBy(1 / 1.3) },
          { label: t('fitView'), icon: Maximize2, onClick: () => centerOn(forestPositions && forestFocus ? forestFocus : selectedPersonId, 400) },
        ].map(({ label, icon: Icon, onClick }) => (
          <button
            key={label}
            type="button"
            title={label}
            aria-label={label}
            onClick={onClick}
            className="flex h-9 w-9 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&:not(:first-child)]:border-t"
          >
            <Icon className="h-4 w-4" />
          </button>
        ))}
      </div>

      {/* Tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-10 -translate-y-full rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          <div className="font-medium">{tooltip.name}</div>
          {(tooltip.kinship || tooltip.years) && (
            <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
              {tooltip.kinship && <span className="text-brand">{tooltip.kinship}</span>}
              {tooltip.years && <span>{tooltip.years}</span>}
            </div>
          )}
          {tooltip.note && <div className="mt-0.5 text-xs text-muted-foreground">{tooltip.note}</div>}
        </div>
      )}
    </div>
  );
}
