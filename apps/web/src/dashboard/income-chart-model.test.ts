import { describe, expect, it } from 'vitest';
import { currentSalaryStep, readSummary, type CareerSummary, type SalaryStep } from '../career/career-types';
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
    { id: 'a', effectiveOn: '2022-01-01', monthlySalary: 20_000_000, reason: 'joined', estimated: false, unreadable: false },
    { id: 'b', effectiveOn: '2023-07-01', monthlySalary: 30_000_000, reason: 'raise', estimated: true, unreadable: false },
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

  it('leaves an unreadable salary step out: the level before it stops there, no jump drawn', () => {
    const unreadable: SalaryStep = { id: 'x', effectiveOn: '2023-01-01', monthlySalary: null, reason: 'raise', estimated: false, unreadable: true };
    const [first, second] = summary.salarySteps;
    if (!first || !second) throw new Error('expected two steps');
    const model = buildIncomeChart({ ...summary, salarySteps: [first, unreadable, second] }, '2024-06-01');
    const salary = model?.salary;
    expect(salary?.points.map((p) => p.value)).toEqual([20_000_000, 30_000_000]);
    expect(salary?.segments[0]?.d).toMatch(/^M[\d.]+,[\d.]+H[\d.]+$/);
    expect(Number(salary?.segments[0]?.d.split('H')[1])).toBeLessThan(salary?.points[1]?.x ?? 0);
    expect(Number(salary?.segments[0]?.d.split('H')[1])).toBeGreaterThan(salary?.points[0]?.x ?? Infinity);
    // Only unreadable steps: no salary line, nothing to scale.
    expect(buildIncomeChart({ incomeSeries: [], salarySteps: [unreadable], skillCount: 0 }, '2024-06-01')?.salary).toBeNull();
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
          { id: 'p1', company: 'A', title: 'Dev', startDate: '2019-03-01', endDate: '2022-01-31', description: null, industry: null, leaveReason: null, estimated: false, translations: null, cvShown: false, cvText: null, achievements: [] },
          { id: 'p2', company: 'B', title: 'Lead', startDate: '2022-02-01', endDate: null, description: null, industry: null, leaveReason: null, estimated: false, translations: null, cvShown: false, cvText: null, achievements: [] },
        ],
        skills: [{ id: 's1', name: 'Go', startedYear: 2020, level: 3, translations: null }],
        journal: [
          ...['2022-01-01', '2022-05-01', '2022-03-01', '2022-09-01'].map((d, i) => ({ id: `j${i}`, happenedOn: d, content: d, tags: [], showOnTimeline: true })),
          // Reference notes: neither pushes a moment out, nor adds a year.
          ...['2022-12-01', '2010-01-01'].map((d) => ({ id: d, happenedOn: d, content: d, tags: [], showOnTimeline: false })),
        ],
        summary: { ...summary, incomeSeries: [...summary.incomeSeries, { year: 2027, estimated: false, unreadable: false, actual: amounts(null), target: amounts(900_000_000) }] },
      },
      2024,
    );
    // Every year up to this one while the second job is still going, not only the years something began.
    expect(years.map((y) => [y.year, y.future])).toEqual([
      [2019, false],
      [2020, false],
      [2021, false],
      [2022, false],
      [2023, false],
      [2024, false],
      [2027, true],
    ]);
    const byYear = (year: number) => years.find((y) => y.year === year);
    expect(byYear(2022)?.journal.map((j) => j.happenedOn)).toEqual(['2022-09-01', '2022-05-01', '2022-03-01']);
    expect(byYear(2022)?.journalMore).toBe(1);
    expect(byYear(2010)).toBeUndefined();
    expect(byYear(2027)?.targetNet).toBe(900_000_000);
    // A job begun earlier and still held shows as continuing; the year it begins it is a new job instead.
    expect(byYear(2021)?.continuing.map((p) => p.id)).toEqual(['p1']);
    expect(byYear(2022)?.continuing.map((p) => p.id)).toEqual(['p1']);
    expect(byYear(2022)?.positions.map((p) => p.id)).toEqual(['p2']);
    expect(byYear(2024)?.continuing.map((p) => p.id)).toEqual(['p2']);
    expect(byYear(2027)?.continuing).toEqual([]);
  });
});

describe('summary from the API', () => {
  // Shaped exactly like GET /api/summary: an unreadable year carries the flag with null amounts, an unreadable salary
  // step stays in the list with a null amount; readable ones carry no flag at all.
  const body = {
    incomeSeries: [
      { year: 2023, estimated: false, actual: { gross: null, net: 400, bonus: null, side: null }, target: { gross: null, net: 500, bonus: null, side: null } },
      { year: 2024, estimated: false, unreadable: true, actual: { gross: null, net: null, bonus: null, side: null }, target: { gross: null, net: 600, bonus: null, side: null } },
    ],
    salarySteps: [
      { id: 'a', effectiveOn: '2023-01-01', monthlySalary: 20, reason: 'joined', positionId: null, estimated: false },
      { id: 'b', effectiveOn: '2024-01-01', monthlySalary: null, reason: 'raise', positionId: null, estimated: false, unreadable: true },
      { id: 'c', effectiveOn: '2030-01-01', monthlySalary: 90, reason: 'promotion', positionId: null, estimated: true },
    ],
    skillCount: 3,
  };

  it('keeps unreadable years and salary steps, with their flag', () => {
    const read = readSummary(body);
    expect(read.incomeSeries.map((p) => [p.year, p.unreadable, p.actual.net])).toEqual([
      [2023, false, 400],
      [2024, true, null],
    ]);
    expect(read.salarySteps.map((s) => [s.id, s.monthlySalary, s.unreadable])).toEqual([
      ['a', 20, false],
      ['b', null, true],
      ['c', 90, false],
    ]);
  });

  it('takes the current salary from the latest step in force, never a future one', () => {
    const steps = readSummary(body).salarySteps;
    expect(currentSalaryStep(steps, '2023-06-01')?.id).toBe('a');
    expect(currentSalaryStep(steps, '2026-01-01')).toMatchObject({ id: 'b', monthlySalary: null, unreadable: true });
    expect(currentSalaryStep(steps, '2030-01-01')?.id).toBe('c');
    expect(currentSalaryStep(steps, '2022-12-31')).toBeNull();
  });

  it('marks a future year whose target is unreadable on the timeline', () => {
    const summaryRead = readSummary({ ...body, incomeSeries: [...body.incomeSeries, { ...body.incomeSeries[1], year: 2031, target: { gross: null, net: null, bonus: null, side: null } }] });
    const future = buildTimeline({ positions: [], skills: [], journal: [], summary: summaryRead }, 2026).at(-1);
    expect(future).toMatchObject({ year: 2031, future: true, targetNet: null, unreadable: true });
  });
});
