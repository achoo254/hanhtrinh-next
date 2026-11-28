/**
 * Geometry of the income chart, kept apart from React so it can be tested with numbers: yearly net actual and net
 * target as two lines (left axis), and the monthly salary at each change as a step line (right axis, its own scale
 * because a month's pay is a twelfth of a year's). A segment touching an estimated point is dashed.
 */
import type { CareerSummary } from '../career/career-types';

export const CHART_WIDTH = 720;
export const CHART_HEIGHT = 300;
const PAD = { top: 16, right: 72, bottom: 32, left: 72 } as const;

export interface ChartPoint {
  readonly x: number;
  readonly y: number;
  readonly year: number;
  readonly value: number;
  readonly estimated: boolean;
}

export interface ChartSegment {
  readonly d: string;
  readonly dashed: boolean;
}

export interface ChartLine {
  readonly points: readonly ChartPoint[];
  readonly segments: readonly ChartSegment[];
}

export interface ChartTick {
  /** x for the year axis, y for the amount axes. */
  readonly at: number;
  readonly value: number;
}

export interface ChartModel {
  readonly plot: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
  readonly actual: ChartLine;
  readonly target: ChartLine;
  readonly salary: ChartLine | null;
  readonly yearTicks: readonly ChartTick[];
  readonly amountTicks: readonly ChartTick[];
  readonly salaryTicks: readonly ChartTick[];
}

/** The smallest 1, 2 or 5 × 10^n step that splits `max` into at most `count` parts. */
export function niceStep(max: number, count: number): number {
  if (max <= 0) return 1;
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((candidate) => candidate >= raw);
  return step ?? 10 * magnitude;
}

function ticks(max: number, toY: (value: number) => number): { readonly top: number; readonly list: ChartTick[] } {
  const step = niceStep(max, 4);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const list: ChartTick[] = [];
  for (let value = 0; value <= top + step / 2; value += step) list.push({ at: toY(value / top), value });
  return { top, list };
}

/** Year plus the fraction of it gone by on the date: 2021-07-02 → about 2021.5. */
export function fractionalYear(iso: string): number {
  const year = Number(iso.slice(0, 4));
  const start = Date.UTC(year, 0, 1);
  const date = Date.parse(`${iso}T00:00:00Z`);
  return year + (date - start) / (Date.UTC(year + 1, 0, 1) - start);
}

const round = (n: number): number => Math.round(n * 10) / 10;

function lineSegments(points: readonly ChartPoint[]): ChartSegment[] {
  const segments: ChartSegment[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (a && b) segments.push({ d: `M${a.x},${a.y}L${b.x},${b.y}`, dashed: a.estimated || b.estimated });
  }
  return segments;
}

/** Null when there is nothing to draw (no amount at all). */
export function buildIncomeChart(summary: CareerSummary, today: string): ChartModel | null {
  const actualData = summary.incomeSeries.flatMap((p) => (p.actual.net === null ? [] : [{ year: p.year, value: p.actual.net, estimated: p.estimated }]));
  const targetData = summary.incomeSeries.flatMap((p) => (p.target.net === null ? [] : [{ year: p.year, value: p.target.net, estimated: p.estimated }]));
  const steps = summary.salarySteps;
  if (actualData.length === 0 && targetData.length === 0 && steps.length === 0) return null;

  const xs = [...actualData, ...targetData].map((p) => p.year);
  const stepXs = steps.map((s) => fractionalYear(s.effectiveOn));
  const end = fractionalYear(today);
  const lastStep = stepXs.length > 0 ? Math.max(...stepXs) : null;
  const minX = Math.min(...xs, ...stepXs.map(Math.floor)) - 0.5;
  const maxX = Math.max(...xs, ...(lastStep === null ? [] : [Math.max(lastStep, Math.min(end, Math.floor(lastStep) + 1))])) + 0.5;

  const plot = { left: PAD.left, right: CHART_WIDTH - PAD.right, top: PAD.top, bottom: CHART_HEIGHT - PAD.bottom };
  const toX = (x: number): number => round(plot.left + ((x - minX) / (maxX - minX)) * (plot.right - plot.left));
  const toY = (share: number): number => round(plot.bottom - share * (plot.bottom - plot.top));

  const amount = ticks(Math.max(0, ...actualData.map((p) => p.value), ...targetData.map((p) => p.value)), toY);
  const point = (p: { readonly year: number; readonly value: number; readonly estimated: boolean }): ChartPoint => ({
    x: toX(p.year),
    y: toY(p.value / amount.top),
    year: p.year,
    value: p.value,
    estimated: p.estimated,
  });
  const actualPoints = actualData.map(point);
  const targetPoints = targetData.map(point);

  let salary: ChartLine | null = null;
  let salaryTicks: ChartTick[] = [];
  const readable = steps.flatMap((s, i) => (s.monthlySalary === null ? [] : [{ step: s, monthlySalary: s.monthlySalary, x: toX(stepXs[i] ?? minX), next: i + 1 }]));
  if (readable.length > 0) {
    const scale = ticks(Math.max(...readable.map((r) => r.monthlySalary)), toY);
    salaryTicks = scale.list;
    const points = readable.map((r) => ({
      x: r.x,
      y: toY(r.monthlySalary / scale.top),
      year: Number(r.step.effectiveOn.slice(0, 4)),
      value: r.monthlySalary,
      estimated: r.step.estimated,
    }));
    // Each step holds its level until the next change; the last one runs to the chart's end. A change whose amount is
    // unreadable is not drawn: the level before it stops there, with no jump to a value nobody can read.
    const segments = points.map((p, i) => {
      const nextIndex = readable[i]?.next ?? steps.length;
      const nextStepX = stepXs[nextIndex];
      const until = nextStepX === undefined ? toX(maxX - 0.5) : toX(nextStepX);
      const nextPoint = steps[nextIndex]?.monthlySalary === null ? undefined : points[i + 1];
      return { d: nextPoint ? `M${p.x},${p.y}H${until}V${nextPoint.y}` : `M${p.x},${p.y}H${Math.max(until, p.x)}`, dashed: p.estimated };
    });
    salary = { points, segments };
  }

  const yearTicks: ChartTick[] = [];
  for (let year = Math.ceil(minX); year <= Math.floor(maxX); year += 1) yearTicks.push({ at: toX(year), value: year });
  // Many years: label every other one (or fewer) so the labels never overlap.
  const every = Math.ceil(yearTicks.length / 12);

  return {
    plot,
    actual: { points: actualPoints, segments: lineSegments(actualPoints) },
    target: { points: targetPoints, segments: lineSegments(targetPoints) },
    salary,
    yearTicks: yearTicks.filter((_, i) => i % every === 0),
    amountTicks: amount.list,
    salaryTicks,
  };
}
