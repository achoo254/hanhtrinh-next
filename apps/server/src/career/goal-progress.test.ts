import { describe, expect, it } from 'vitest';
import { addDays, canCarryOver, computeGoalProgress, saigonToday, sameName, type GoalCriterion, type GoalProgressData } from './goal-progress';

const NO_DATA: GoalProgressData = { incomeYears: [], positions: [], skills: [] };

const goal = (overrides: Partial<GoalCriterion>): GoalCriterion => ({
  kind: 'other',
  targetYear: 2027,
  incomeField: null,
  incomeThreshold: null,
  positionTitle: null,
  skillName: null,
  skillLevel: null,
  milestones: [],
  ...overrides,
});

describe('computeGoalProgress', () => {
  describe('income', () => {
    const income = goal({ kind: 'income', incomeField: 'net', incomeThreshold: 400_000_000 });

    it('is 0 without income for the target year', () => {
      expect(computeGoalProgress(income, NO_DATA)).toEqual({ progress: 0, achieved: false });
      expect(computeGoalProgress(income, { ...NO_DATA, incomeYears: [{ year: 2026, net: 900_000_000, gross: null }] })).toEqual({ progress: 0, achieved: false });
      expect(computeGoalProgress(income, { ...NO_DATA, incomeYears: [{ year: 2027, net: null, gross: 900_000_000 }] })).toEqual({ progress: 0, achieved: false });
    });

    it('is the share of the threshold reached, on the chosen field', () => {
      const data = { ...NO_DATA, incomeYears: [{ year: 2027, net: 100_000_000, gross: 500_000_000 }] };
      expect(computeGoalProgress(income, data)).toEqual({ progress: 0.25, achieved: false });
      expect(computeGoalProgress({ ...income, incomeField: 'gross' }, data)).toEqual({ progress: 1, achieved: true });
    });

    it('is reached as soon as the actual income meets the threshold, and stays at 1 above it', () => {
      expect(computeGoalProgress(income, { ...NO_DATA, incomeYears: [{ year: 2027, net: 400_000_000, gross: null }] })).toEqual({ progress: 1, achieved: true });
      expect(computeGoalProgress(income, { ...NO_DATA, incomeYears: [{ year: 2027, net: 800_000_000, gross: null }] })).toEqual({ progress: 1, achieved: true });
    });

    it('is 0 when the threshold could not be decrypted', () => {
      const data = { ...NO_DATA, incomeYears: [{ year: 2027, net: 800_000_000, gross: null }] };
      expect(computeGoalProgress({ ...income, incomeThreshold: null }, data)).toEqual({ progress: 0, achieved: false });
    });
  });

  describe('position', () => {
    const lead = goal({ kind: 'position', positionTitle: 'Tech Lead' });

    it('is 0 without a matching job', () => {
      expect(computeGoalProgress(lead, NO_DATA)).toEqual({ progress: 0, achieved: false });
      expect(computeGoalProgress(lead, { ...NO_DATA, positions: [{ title: 'Engineer', startDate: '2020-01-01' }] })).toEqual({ progress: 0, achieved: false });
    });

    it('is reached by a job of that title, whatever the case and spacing, started by the end of the target year', () => {
      const data = { ...NO_DATA, positions: [{ title: '  tech   LEAD ', startDate: '2027-12-31' }] };
      expect(computeGoalProgress(lead, data)).toEqual({ progress: 1, achieved: true });
    });

    it('is not reached by a job that starts after the target year', () => {
      expect(computeGoalProgress(lead, { ...NO_DATA, positions: [{ title: 'Tech Lead', startDate: '2028-01-01' }] })).toEqual({ progress: 0, achieved: false });
    });
  });

  describe('skill', () => {
    const rust = goal({ kind: 'skill', skillName: 'Rust', skillLevel: 4 });

    it('is 0 without the skill', () => {
      expect(computeGoalProgress(rust, NO_DATA)).toEqual({ progress: 0, achieved: false });
    });

    it('is the recorded level over the wanted one, reached at or above it', () => {
      expect(computeGoalProgress(rust, { ...NO_DATA, skills: [{ name: 'rust', level: 2 }] })).toEqual({ progress: 0.5, achieved: false });
      expect(computeGoalProgress(rust, { ...NO_DATA, skills: [{ name: 'RUST', level: 4 }] })).toEqual({ progress: 1, achieved: true });
      expect(computeGoalProgress(rust, { ...NO_DATA, skills: [{ name: 'Rust', level: 5 }] })).toEqual({ progress: 1, achieved: true });
    });
  });

  describe('other', () => {
    it('is 0 without milestones, or with only dropped ones', () => {
      expect(computeGoalProgress(goal({}), NO_DATA)).toEqual({ progress: 0, achieved: false });
      expect(computeGoalProgress(goal({ milestones: [{ status: 'dropped' }] }), NO_DATA)).toEqual({ progress: 0, achieved: false });
    });

    it('is the share of milestones done, dropped ones left out', () => {
      const milestones = [{ status: 'done' }, { status: 'todo' }, { status: 'dropped' }, { status: 'todo' }] as const;
      expect(computeGoalProgress(goal({ milestones }), NO_DATA).progress).toBeCloseTo(1 / 3);
      expect(computeGoalProgress(goal({ milestones: [{ status: 'done' }, { status: 'dropped' }] }), NO_DATA)).toEqual({ progress: 1, achieved: true });
    });
  });
});

describe('canCarryOver', () => {
  it('offers an unfinished goal of this year or a past one, never a reached or future one', () => {
    const open = { progress: 0.5, achieved: false };
    expect(canCarryOver({ targetYear: 2026 }, open, 2026)).toBe(true);
    expect(canCarryOver({ targetYear: 2024 }, open, 2026)).toBe(true);
    expect(canCarryOver({ targetYear: 2027 }, open, 2026)).toBe(false);
    expect(canCarryOver({ targetYear: 2026 }, { progress: 1, achieved: true }, 2026)).toBe(false);
  });
});

describe('dates', () => {
  it('take today in Vietnam, not in UTC', () => {
    expect(saigonToday(new Date('2026-12-31T16:59:59Z'))).toBe('2026-12-31');
    expect(saigonToday(new Date('2026-12-31T17:00:00Z'))).toBe('2027-01-01');
  });

  it('add days across months and years', () => {
    expect(addDays('2026-12-15', 30)).toBe('2027-01-14');
    expect(addDays('2028-02-01', 29)).toBe('2028-03-01');
  });

  it('compare names without case or extra spaces', () => {
    expect(sameName('Kỹ sư  trưởng', 'kỹ sư trưởng')).toBe(true);
    expect(sameName('Lead', 'Leader')).toBe(false);
  });
});
