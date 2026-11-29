/**
 * Geometry of the domains chart, kept apart from React so it can be checked on its own. Three domains or more make a
 * radar (one axis per domain, levels 1–5 as rings); one or two make bars instead, since a radar of two axes is a line.
 * The previous assessment is overlaid only on the domains it shares by name with this one.
 */

export const LEVEL_MAX = 5;
/** Fewer domains than this draw bars instead of a radar. */
export const RADAR_MIN_DOMAINS = 3;

export const RADAR_WIDTH = 440;
export const RADAR_HEIGHT = 360;
const CENTER_X = RADAR_WIDTH / 2;
const CENTER_Y = RADAR_HEIGHT / 2;
const RADIUS = 120;
const LABEL_GAP = 16;
/** Axis labels longer than this are cut with an ellipsis in the drawing; the hidden table has the full names. */
const LABEL_MAX_CHARS = 18;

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
  readonly label: string;
  readonly end: RadarPoint;
  readonly labelAt: RadarPoint;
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

function shortLabel(name: string): string {
  return name.length > LABEL_MAX_CHARS ? `${name.slice(0, LABEL_MAX_CHARS - 1)}…` : name;
}

function axisOf(name: string, index: number, count: number): RadarAxis {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / count;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    name,
    label: shortLabel(name),
    end: pointAt(index, count, LEVEL_MAX),
    labelAt: { x: round(CENTER_X + (RADIUS + LABEL_GAP) * cos), y: round(CENTER_Y + (RADIUS + LABEL_GAP) * sin) },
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
    current: { points: toPoints(currentVertices), vertices: currentVertices },
    previous: previousVertices.length > 0 ? { points: toPoints(previousVertices), vertices: previousVertices } : null,
  };
}

/** A level as a share of the scale, for a bar's width (0–100). */
export const levelPercent = (level: number): number => (Math.min(Math.max(level, 0), LEVEL_MAX) / LEVEL_MAX) * 100;
