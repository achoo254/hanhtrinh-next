import { describe, expect, it } from 'vitest';
import type { CareerSummary } from '../career/career-types';
import { buildIncomeChart, fractionalYear, niceStep } from './income-chart-model';
import { buildTimeline } from './timeline-model';

const amounts = (net: number | null) => ({ gross: null, net, bonus: null, side: null });

const summary: CareerSummary = {
  incomeSeries: [
    { year: 2022, estimated: true, unreadable: false, actual: amounts(300_000_000), target: amounts(null) },
    { year: 2023, estimated: false, unreadable: false, actual: amounts(400_000_000), target: amounts(420_000_000) },
    { year: 2024, estimated: false, unreadable: false, actual: amounts(null), target: amounts(500_000_000) },
  ],
  salarySteps: [
    { id: 'a', effectiveOn: '2022-01-01', monthlySalary: 20_000_000, reason: 'joined', estimated: false },
    { id: 'b', effectiveOn: '2023-07-01', monthlySalary: 30_000_000, reason: 'raise', estimated: true },
  ],
  skillCount: 2,
};

describe('income chart geometry', () => {
  it('has a point per recorded amount, oldest first, higher amounts higher up', () => {
    const model = buildIncomeChart(summary, '2024-06-01');
    if (!model) throw new Error('expected a chart');
    expect(model.actual.points.map((p) => [p.year, p.value])).toEqual([
      [2022, 300_000_000],
      [2023, 400_000_000],
    ]);
    expect(model.target.points.map((p) => p.year)).toEqual([2023, 2024]);
    const [a2022, a2023] = model.actual.points;
    expect(a2023?.x).toBeGreaterThan(a2022?.x ?? Infinity);
    expect(a2023?.y).toBeLessThan(a2022?.y ?? -Infinity);
    for (const p of [...model.actual.points, ...model.target.points]) {
      expect(p.y).toBeGreaterThanOrEqual(model.plot.top);
      expect(p.y).toBeLessThanOrEqual(model.plot.bottom);
    }
  });

  it('dashes segments that touch an estimated point', () => {
    const model = buildIncomeChart(summary, '2024-06-01');
    expect(model?.actual.segments.map((s) => s.dashed)).toEqual([true]);
    expect(model?.target.segments.map((s) => s.dashed)).toEqual([false]);
    expect(model?.salary?.segments.map((s) => s.dashed)).toEqual([false, true]);
  });

  it('draws salary as steps: across, then up to the next level', () => {
    const steps = buildIncomeChart(summary, '2024-06-01')?.salary?.segments ?? [];
    expect(steps[0]?.d).toMatch(/^M[\d.]+,[\d.]+H[\d.]+V[\d.]+$/);
  });

  it('draws nothing without amounts', () => {
    expect(buildIncomeChart({ incomeSeries: [], salarySteps: [], skillCount: 0 }, '2024-06-01')).toBeNull();
  });

  it('picks round axis steps', () => {
    expect(niceStep(420_000_000, 4)).toBe(200_000_000);
    expect(niceStep(9, 4)).toBe(5);
    expect(fractionalYear('2024-01-01')).toBe(2024);
    expect(fractionalYear('2023-07-02')).toBeCloseTo(2023.5, 1);
  });
});

describe('timeline years', () => {
  it('orders years oldest first and puts future targets at the end', () => {
    const years = buildTimeline(
      {
        positions: [
          { id: 'p1', company: 'A', title: 'Dev', startDate: '2019-03-01', endDate: '2022-01-31', description: null, leaveReason: null, estimated: false, achievements: [] },
          { id: 'p2', company: 'B', title: 'Lead', startDate: '2022-02-01', endDate: null, description: null, leaveReason: null, estimated: false, achievements: [] },
        ],
        skills: [{ id: 's1', name: 'Go', startedYear: 2020, level: 3 }],
        journal: ['2022-01-01', '2022-05-01', '2022-03-01', '2022-09-01'].map((d, i) => ({ id: `j${i}`, happenedOn: d, content: d, tags: [] })),
        summary: { ...summary, incomeSeries: [...summary.incomeSeries, { year: 2027, estimated: false, unreadable: false, actual: amounts(null), target: amounts(900_000_000) }] },
      },
      2024,
    );
    expect(years.map((y) => [y.year, y.future])).toEqual([
      [2019, false],
      [2020, false],
      [2022, false],
      [2027, true],
    ]);
    expect(years[2]?.journal.map((j) => j.happenedOn)).toEqual(['2022-09-01', '2022-05-01', '2022-03-01']);
    expect(years[3]?.targetNet).toBe(900_000_000);
  });
});
