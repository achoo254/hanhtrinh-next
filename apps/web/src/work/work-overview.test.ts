/** The work overview's rules: what counts as late, blocked or stalled, the focus suggestions, the time shares and the range. */
import { describe, expect, it } from 'vitest';
import type { Position } from '../career/career-types';
import type { WorkItem } from './work-items-api';
import { ACTIVE_MINUTES, addDays, STALLED_DAYS, workOverview } from './work-overview';
import type { FollowUp, WorkTimeEntry } from './work-tracking-api';

const TODAY = '2026-12-11';
const NOW = Date.parse(`${TODAY}T10:00:00`);
const item = (id: string, extra: Partial<WorkItem> = {}): WorkItem => ({
  id,
  title: id,
  note: null,
  project: null,
  status: 'doing',
  positionId: null,
  startedOn: '2026-12-01',
  dueOn: null,
  focusOn: null,
  blocker: null,
  doneOn: null,
  achievementId: null,
  updatedAt: `${TODAY}T08:00:00`,
  unreadable: false,
  ...extra,
});
const time = (workItemId: string, spentOn: string, minutes: number, updatedAt: string | null = null): WorkTimeEntry => ({
  id: `${workItemId}-${spentOn}`,
  workItemId,
  spentOn,
  minutes,
  updatedAt,
});
const positions = [{ id: 'p1', title: 'Platform' }] as unknown as Position[];
const overview = (items: WorkItem[], entries: WorkTimeEntry[] = [], followUps: FollowUp[] = [], range: 7 | 30 | 90 = 7) =>
  workOverview({ items, time: entries, followUps, positions, today: TODAY, now: NOW, range });

describe('workOverview', () => {
  it('flags late, blocked and stalled work, but never finished work', () => {
    const result = overview([
      item('late', { dueOn: '2026-12-08' }),
      item('blocked', { blocker: 'Waiting' }),
      item('stalled', { updatedAt: `${addDays(TODAY, -STALLED_DAYS)}T08:00:00` }),
      item('paused-old', { status: 'paused', updatedAt: '2026-10-01T08:00:00' }),
      item('done-late', { status: 'done', dueOn: '2026-12-01', doneOn: '2026-12-05', blocker: 'old' }),
      item('fine', { dueOn: TODAY }),
    ]);
    const reasons = Object.fromEntries(result.atRisk.map((risk) => [risk.item.id, risk.reasons]));
    expect(reasons).toEqual({ late: ['late'], blocked: ['blocked'], stalled: ['stalled'] });
    expect(result.atRisk.find((risk) => risk.item.id === 'late')?.daysLate).toBe(3);
  });

  it('suggests soon-due, unblocked work as a focus only when none is picked', () => {
    const items = [item('soon', { dueOn: addDays(TODAY, 2) }), item('far', { dueOn: addDays(TODAY, 10) }), item('stuck', { dueOn: TODAY, blocker: 'x' })];
    expect(overview(items).suggestedFocus.map((i) => i.id)).toEqual(['soon']);
    const picked = overview([...items, item('picked', { focusOn: TODAY }), item('yesterday', { focusOn: addDays(TODAY, -1) })]);
    expect(picked.focus.map((i) => i.id)).toEqual(['picked']);
    expect(picked.suggestedFocus).toEqual([]);
  });

  it('splits the time of the range by job and by project, ignoring older entries', () => {
    const items = [item('a', { positionId: 'p1', project: 'OneDash' }), item('b', { project: 'OneMail' })];
    const result = overview(items, [time('a', TODAY, 90), time('b', addDays(TODAY, -6), 30), time('a', addDays(TODAY, -7), 600)]);
    expect(result.rangeStart).toBe(addDays(TODAY, -6));
    expect(result.totalMinutes).toBe(120);
    expect(result.timeByPosition).toEqual([
      { key: 'p1', label: 'Platform', minutes: 90, share: 0.75 },
      { key: null, label: null, minutes: 30, share: 0.25 },
    ]);
    expect(result.timeByProject.map((share) => [share.label, share.minutes])).toEqual([
      ['OneDash', 90],
      ['OneMail', 30],
    ]);
  });

  it('lists projects with open work or work finished in the range, the unnamed group last', () => {
    const result = overview([
      item('x', { project: null }),
      item('y', { project: 'OneDash' }),
      item('z', { project: 'OneDash', status: 'paused' }),
      item('old', { project: 'Retired', status: 'done', doneOn: '2026-01-01' }),
    ]);
    expect(result.projects.map((p) => [p.name, p.doing, p.paused])).toEqual([
      ['OneDash', 1, 1],
      [null, 1, 0],
    ]);
  });

  it('gives each project its time today and its latest activity, and puts the projects active right now first', () => {
    const minutesAgo = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();
    const result = overview(
      [
        item('busy', { project: 'Busy', updatedAt: minutesAgo(600) }),
        item('busy2', { project: 'Busy', status: 'paused', updatedAt: minutesAgo(600) }),
        item('live', { project: 'Live', updatedAt: minutesAgo(600) }),
      ],
      [time('live', TODAY, 25, minutesAgo(ACTIVE_MINUTES - 5)), time('live', addDays(TODAY, -1), 40, minutesAgo(1500)), time('busy', addDays(TODAY, -2), 60, null)],
    );
    expect(result.projects.map((p) => [p.name, p.active, p.minutesToday, p.minutes])).toEqual([
      ['Live', true, 25, 65],
      ['Busy', false, 0, 60],
    ]);
    expect(result.projects[0]?.lastActiveAt).toBe(minutesAgo(ACTIVE_MINUTES - 5));
    expect(result.projects[1]?.lastActiveAt).toBe(minutesAgo(600));
  });

  it('keeps only open follow-ups and marks the overdue ones with their task', () => {
    const followUp = (id: string, extra: Partial<FollowUp>): FollowUp => ({ id, kind: 'task', title: id, note: null, workItemId: null, happenedOn: TODAY, dueOn: null, doneOn: null, unreadable: false, ...extra });
    const result = overview([item('a')], [], [followUp('late', { dueOn: addDays(TODAY, -1), workItemId: 'a' }), followUp('closed', { doneOn: TODAY })]);
    expect(result.openFollowUps).toEqual([expect.objectContaining({ overdue: true, itemTitle: 'a' })]);
    expect(result.counts.overdueFollowUps).toBe(1);
  });
});
