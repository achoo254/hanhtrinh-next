/**
 * Geometry of the domains chart, kept apart from React so it can be checked on its own. Three domains or more make a
 * radar (one axis per domain, levels 1–5 as rings); one or two make bars instead, since a radar of two axes is a line.
 * The previous assessment is overlaid only on the domains it shares by name with this one.
 */

export const LEVEL_MAX = 5;
/** Fewer domains than this draw bars instead of a radar. */
export const RADAR_MIN_DOMAINS = 3;

export const RADAR_WIDTH = 600;
export const RADAR_HEIGHT = 460;
const CENTER_X = RADAR_WIDTH / 2;
const CENTER_Y = RADAR_HEIGHT / 2;
const RADIUS = 150;
const LABEL_GAP = 20;
const INDEX_GAP = 30;
/** An axis label wraps at word boundaries into lines this long, at most LABEL_MAX_LINES of them; the rest is cut with an
 * ellipsis (the list beside the radar has the full names). */
const LABEL_LINE_CHARS = 16;
const LABEL_MAX_LINES = 2;

export interface DomainLevel {
  readonly name: string;
  readonly level: number;
}

export interface RadarPoint {
  readonly x: number;
  readonly y: number;
}

export interface RadarAxis {
  readonly name: string;
  /** The name wrapped into one or two lines for the drawing. */
  readonly lines: readonly string[];
  readonly end: RadarPoint;
  readonly labelAt: RadarPoint;
  /** Where the axis's number sits on narrow screens, which show numbers instead of names. */
  readonly indexAt: RadarPoint;
  readonly anchor: 'start' | 'middle' | 'end';
  readonly baseline: 'auto' | 'middle' | 'hanging';
}

export interface RadarLayer {
  /** SVG `points` attribute of the polygon. */
  readonly points: string;
  readonly vertices: readonly RadarPoint[];
}

export interface RadarModel {
  readonly axes: readonly RadarAxis[];
  /** One polygon per level 1…5, as SVG `points`. */
  readonly rings: readonly string[];
  /** Where to write each ring's level, just right of the first (upward) axis. */
  readonly ringLabels: readonly (RadarPoint & { readonly level: number })[];
  readonly current: RadarLayer;
  /** Null when the previous assessment shares no domain with this one. */
  readonly previous: RadarLayer | null;
}

const nameKey = (name: string): string => name.trim().toLocaleLowerCase();

/**
 * The previous assessment's level of each of this assessment's domains, by name (trimmed, case-insensitive). Null
 * when there is no previous assessment or it shares no domain name.
 */
export function previousLevels(current: readonly DomainLevel[], previous: readonly DomainLevel[] | null): ReadonlyMap<string, number> | null {
  if (!previous) return null;
  const byName = new Map(previous.map((d) => [nameKey(d.name), d.level]));
  const shared = new Map<string, number>();
  for (const domain of current) {
    const level = byName.get(nameKey(domain.name));
    if (level !== undefined) shared.set(domain.name, level);
  }
  return shared.size > 0 ? shared : null;
}

const round = (n: number): number => Math.round(n * 10) / 10;

function pointAt(index: number, count: number, level: number): RadarPoint {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / count;
  const r = (Math.min(Math.max(level, 0), LEVEL_MAX) / LEVEL_MAX) * RADIUS;
  return { x: round(CENTER_X + r * Math.cos(angle)), y: round(CENTER_Y + r * Math.sin(angle)) };
}

const toPoints = (vertices: readonly RadarPoint[]): string => vertices.map((p) => `${p.x},${p.y}`).join(' ');

const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** `name` wrapped at spaces into lines of at most LABEL_LINE_CHARS, at most LABEL_MAX_LINES lines; what does not fit is cut with an ellipsis. */
export function wrapLabel(name: string): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of name.trim().split(/\s+/)) {
    if (!line) line = word;
    else if (line.length + 1 + word.length <= LABEL_LINE_CHARS) line = `${line} ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  const kept = lines.slice(0, LABEL_MAX_LINES).map((l) => cut(l, LABEL_LINE_CHARS));
  if (lines.length > LABEL_MAX_LINES) {
    const last = kept.length - 1;
    kept[last] = `${(kept[last] ?? '').replace(/…$/, '').slice(0, LABEL_LINE_CHARS - 1).trimEnd()}…`;
  }
  return kept;
}

function axisOf(name: string, index: number, count: number): RadarAxis {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / count;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    name,
    lines: wrapLabel(name),
    end: pointAt(index, count, LEVEL_MAX),
    labelAt: { x: round(CENTER_X + (RADIUS + LABEL_GAP) * cos), y: round(CENTER_Y + (RADIUS + LABEL_GAP) * sin) },
    indexAt: { x: round(CENTER_X + (RADIUS + INDEX_GAP) * cos), y: round(CENTER_Y + (RADIUS + INDEX_GAP) * sin) },
    anchor: cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle',
    baseline: sin > 0.3 ? 'hanging' : sin < -0.3 ? 'auto' : 'middle',
  };
}

/** The radar of `domains` (three or more), with the previous levels overlaid on the axes that have one. */
export function buildRadar(domains: readonly DomainLevel[], previous: ReadonlyMap<string, number> | null): RadarModel {
  const count = domains.length;
  const rings = Array.from({ length: LEVEL_MAX }, (_, i) => toPoints(domains.map((_d, index) => pointAt(index, count, i + 1))));
  const currentVertices = domains.map((d, index) => pointAt(index, count, d.level));
  const previousVertices = previous
    ? domains.flatMap((d, index) => {
        const level = previous.get(d.name);
        return level === undefined ? [] : [pointAt(index, count, level)];
      })
    : [];
  return {
    axes: domains.map((d, index) => axisOf(d.name, index, count)),
    rings,
    ringLabels: Array.from({ length: LEVEL_MAX }, (_, i) => ({ level: i + 1, x: CENTER_X + 6, y: round(CENTER_Y - ((i + 1) / LEVEL_MAX) * RADIUS) })),
    current: { points: toPoints(currentVertices), vertices: currentVertices },
    previous: previousVertices.length > 0 ? { points: toPoints(previousVertices), vertices: previousVertices } : null,
  };
}

/** A level as a share of the scale, for a bar's width (0–100). */
export const levelPercent = (level: number): number => (Math.min(Math.max(level, 0), LEVEL_MAX) / LEVEL_MAX) * 100;

/** How a domain's level moved since the previous assessment: null when there is no previous assessment to compare. */
export type LevelChange = { readonly kind: 'up' | 'down'; readonly by: number } | { readonly kind: 'same' | 'new' } | null;

export function levelChange(level: number, before: number | undefined, hasPrevious: boolean): LevelChange {
  if (!hasPrevious) return null;
  if (before === undefined) return { kind: 'new' };
  if (level === before) return { kind: 'same' };
  return level > before ? { kind: 'up', by: level - before } : { kind: 'down', by: before - level };
}

export interface DomainStats {
  readonly average: number;
  readonly strongest: DomainLevel;
  /** Null when every domain has the same level. */
  readonly weakest: DomainLevel | null;
}

/** The average level and the highest and lowest domains (the first one on a tie); null for no domains. */
export function domainStats(domains: readonly DomainLevel[]): DomainStats | null {
  const [first] = domains;
  if (!first) return null;
  let strongest = first;
  let weakest = first;
  for (const d of domains) {
    if (d.level > strongest.level) strongest = d;
    if (d.level < weakest.level) weakest = d;
  }
  const average = domains.reduce((sum, d) => sum + d.level, 0) / domains.length;
  return { average, strongest, weakest: weakest.level === strongest.level ? null : weakest };
}

/** A point of the drawing as a share of its width and height (0–100), to place HTML over the SVG. */
export const percentOf = (p: RadarPoint): { readonly left: number; readonly top: number } => ({ left: (p.x / RADAR_WIDTH) * 100, top: (p.y / RADAR_HEIGHT) * 100 });
