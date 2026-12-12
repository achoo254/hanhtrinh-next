/** Reading Claude Code transcripts into work time and today's focus: what counts as active, who gets the time, and only what is new. */
import { describe, expect, it } from 'vitest';
import { activeMinutesByDay, dayOf, isSkipped, nextSettleAt, parseSession, pendingTime, readSettings, workedToday, type SyncSettings } from './claude-work-sync';

/** The server's defaults (WORK_SYNC_DEFAULTS). */
const SETTINGS: SyncSettings = { idleGapMinutes: 10, settledAfterMinutes: 20, scanDays: 3, minLogMinutes: 5, skipFolders: [] };
const ITEM_A = '11111111-1111-4111-8111-111111111111';
const ITEM_B = '22222222-2222-4222-8222-222222222222';
const at = (iso: string): string => new Date(`${iso}+07:00`).toISOString();
const line = (record: object): string => JSON.stringify(record);
const event = (iso: string, content: object[] = []): string => line({ timestamp: at(iso), cwd: '/work/repo', message: { content } });
/** An event every five minutes for `count` steps, starting at `from` (Vietnam time). */
const minutes = (from: string, count: number): string[] =>
  Array.from({ length: count + 1 }, (_, i) => line({ timestamp: new Date(Date.parse(at(from)) + i * 5 * 60_000).toISOString(), message: { content: [] } }));

describe('parseSession', () => {
  it('finds items updated by id and items added (read back from the tool result), and ignores other tools', () => {
    const session = parseSession('s1', [
      event('2026-12-11T09:00:00', [{ type: 'tool_use', id: 'u1', name: 'mcp__hanhtrinh__update_work_item', input: { id: ITEM_A, note: 'x' } }]),
      event('2026-12-11T09:01:00', [{ type: 'tool_use', id: 'a1', name: 'mcp__hanhtrinh__add_work_item', input: { title: 'New' } }]),
      event('2026-12-11T09:01:05', [{ type: 'tool_result', tool_use_id: 'a1', content: [{ type: 'text', text: JSON.stringify({ workItem: { id: ITEM_B, title: 'New' } }) }] }]),
      event('2026-12-11T09:02:00', [{ type: 'tool_use', id: 'l1', name: 'mcp__hanhtrinh__list_work_items', input: { id: 'ignored' } }]),
      'not json',
    ]);
    expect(session.cwd).toBe('/work/repo');
    expect(session.items).toEqual([ITEM_A, ITEM_B]);
    expect(session.stamps).toHaveLength(4);
  });

  it('leaves out an item named only by calls Hành Trình refused, or by an id that is not a work item id', () => {
    const session = parseSession('s2', [
      event('2026-12-11T09:00:00', [{ type: 'tool_use', id: 'u1', name: 'mcp__hanhtrinh__update_work_item', input: { id: ITEM_A } }]),
      event('2026-12-11T09:00:05', [{ type: 'tool_result', tool_use_id: 'u1', content: '{"workItem":{}}' }]),
      event('2026-12-11T09:01:00', [{ type: 'tool_use', id: 'u2', name: 'mcp__hanhtrinh__update_work_item', input: { id: ITEM_B } }]),
      event('2026-12-11T09:01:05', [{ type: 'tool_result', tool_use_id: 'u2', is_error: true, content: '{"error":{"code":"work-item-not-found"}}' }]),
      event('2026-12-11T09:02:00', [{ type: 'tool_use', id: 'u3', name: 'mcp__hanhtrinh__update_work_item', input: { id: 'c52b7a7d' } }]),
    ]);
    expect(session.items).toEqual([ITEM_A]);
  });

  it('keeps an item when one call naming it was refused and another went through', () => {
    const session = parseSession('s3', [
      event('2026-12-11T09:00:00', [{ type: 'tool_use', id: 'u1', name: 'mcp__hanhtrinh__update_work_item', input: { id: ITEM_B } }]),
      event('2026-12-11T09:00:05', [{ type: 'tool_result', tool_use_id: 'u1', is_error: true, content: 'refused' }]),
      event('2026-12-11T09:01:00', [{ type: 'tool_use', id: 'u2', name: 'mcp__hanhtrinh__update_work_item', input: { id: ITEM_B } }]),
    ]);
    expect(session.items).toEqual([ITEM_B]);
  });
});

describe('activeMinutesByDay', () => {
  it('adds up the time between events, leaving out pauses over ten minutes, per Vietnam day', () => {
    const stamps = ['2026-12-10T23:50:00', '2026-12-10T23:58:00', '2026-12-11T00:04:00', '2026-12-11T01:00:00', '2026-12-11T01:05:00'].map((iso) => Date.parse(at(iso)));
    expect(Object.fromEntries(activeMinutesByDay(stamps, 10))).toEqual({ '2026-12-10': 14, '2026-12-11': 5 });
    expect(Object.fromEntries(activeMinutesByDay(stamps, 60))).toEqual({ '2026-12-10': 14, '2026-12-11': 61 });
    expect(dayOf(Date.parse(at('2026-12-11T00:30:00')))).toBe('2026-12-11');
  });
});

describe('pendingTime and workedToday', () => {
  const touch = (id: string, iso: string) => event(iso, [{ type: 'tool_use', id: `t-${id}`, name: 'mcp__hanhtrinh__update_work_item', input: { id } }]);
  const session = parseSession('s1', [touch(ITEM_A, '2026-12-11T08:00:00'), touch(ITEM_B, '2026-12-11T08:01:00'), ...minutes('2026-12-11T08:01:00', 12)]);

  it('shares a quiet session’s time between its items and logs only what was not logged before', () => {
    const now = Date.parse(at('2026-12-11T10:00:00'));
    const entries = pendingTime([session], {}, now, SETTINGS);
    expect(entries.map((e) => [e.workItemId, e.spentOn, e.minutes])).toEqual([
      [ITEM_A, '2026-12-11', 31],
      [ITEM_B, '2026-12-11', 31],
    ]);
    const state = Object.fromEntries(entries.map((e) => [e.key, e.minutes]));
    expect(pendingTime([session], state, now, SETTINGS)).toEqual([]);
    expect(pendingTime([session], { [entries[0]?.key ?? '']: 20 }, now, SETTINGS).map((e) => e.minutes)).toEqual([11, 31]);
  });

  it('redoes a share that shrank or went away, by deleting the entries it logged, but leaves older bare numbers alone', () => {
    const now = Date.parse(at('2026-12-11T10:00:00'));
    const keyA = `s1|2026-12-11|${ITEM_A}`;
    const keyB = `s1|2026-12-11|${ITEM_B}`;
    const keyGone = 's1|2026-12-11|33333333-3333-4333-8333-333333333333';
    const state = { [keyA]: { minutes: 62, entries: ['e1', 'e2'] }, [keyB]: 62, [keyGone]: { minutes: 20, entries: ['e3'] } };
    expect(pendingTime([session], state, now, SETTINGS).map((e) => [e.key, e.minutes, e.remove])).toEqual([
      [keyA, 31, ['e1', 'e2']],
      [keyGone, 0, ['e3']],
    ]);
    expect(pendingTime([session], { [keyA]: { minutes: 34, entries: ['e1'] }, [keyB]: 31 }, now, SETTINGS)).toEqual([]);
    expect(pendingTime([session], { [keyGone]: { minutes: 20, entries: ['e3'] } }, Date.parse(at('2026-12-11T09:10:00')), SETTINGS)).toEqual([]);
  });

  it('waits while today’s session is still going, and ignores sessions that touched no item', () => {
    expect(pendingTime([session], {}, Date.parse(at('2026-12-11T09:10:00')), SETTINGS)).toEqual([]);
    expect(pendingTime([{ ...session, items: [], itemsByDay: {} }], {}, Date.parse(at('2026-12-12T10:00:00')), SETTINGS)).toEqual([]);
  });

  it('follows the account’s settings: a longer wait, a bigger smallest share', () => {
    expect(pendingTime([session], {}, Date.parse(at('2026-12-11T09:10:00')), { ...SETTINGS, settledAfterMinutes: 5 })).toHaveLength(2);
    expect(pendingTime([session], {}, Date.parse(at('2026-12-11T10:00:00')), { ...SETTINGS, settledAfterMinutes: 120 })).toEqual([]);
    expect(pendingTime([session], {}, Date.parse(at('2026-12-11T10:00:00')), { ...SETTINGS, minLogMinutes: 40 })).toEqual([]);
  });

  it('says when today’s session still going will have been quiet long enough, and nothing once it has', () => {
    const settles = Date.parse(at('2026-12-11T09:21:00'));
    expect(nextSettleAt([session], Date.parse(at('2026-12-11T09:10:00')), SETTINGS)).toBe(settles);
    expect(nextSettleAt([session], Date.parse(at('2026-12-11T09:21:00')), SETTINGS)).toBeNull();
    expect(nextSettleAt([{ ...session, items: [], itemsByDay: {} }], Date.parse(at('2026-12-11T09:10:00')), SETTINGS)).toBeNull();
    expect(nextSettleAt([session], Date.parse(at('2026-12-12T00:05:00')), SETTINGS)).toBeNull();
  });

  it('gives each day of a session that runs past midnight to the items touched that day, or carried on from before', () => {
    const long = parseSession('s9', [
      touch(ITEM_A, '2026-12-11T20:00:00'),
      ...minutes('2026-12-11T20:00:00', 6),
      ...minutes('2026-12-12T08:00:00', 6),
      touch(ITEM_B, '2026-12-12T08:30:00'),
      ...minutes('2026-12-13T08:00:00', 6),
    ]);
    expect(long.items).toEqual([ITEM_A, ITEM_B]);
    const entries = pendingTime([long], {}, Date.parse(at('2026-12-14T10:00:00')), SETTINGS);
    expect(entries.map((e) => [e.workItemId, e.spentOn, e.minutes])).toEqual([
      [ITEM_A, '2026-12-11', 30],
      [ITEM_B, '2026-12-12', 30],
      [ITEM_B, '2026-12-13', 30],
    ]);
    expect(workedToday([long], Date.parse(at('2026-12-12T09:00:00')))).toEqual([ITEM_B]);
  });

  it('names the items of sessions active today as today’s focus', () => {
    expect(workedToday([session], Date.parse(at('2026-12-11T20:00:00')))).toEqual([ITEM_A, ITEM_B]);
    expect(workedToday([session], Date.parse(at('2026-12-12T08:00:00')))).toEqual([]);
  });
});

describe('readSettings', () => {
  it('takes the settings of the tool answer and refuses one that is missing', () => {
    expect(readSettings({ settings: SETTINGS, defaults: SETTINGS })).toEqual(SETTINGS);
    expect(readSettings({ settings: { ...SETTINGS, skipFolders: ['/personal', 3, ''] } }).skipFolders).toEqual(['/personal']);
    expect(readSettings({ settings: { ...SETTINGS, skipFolders: undefined } }).skipFolders).toEqual([]);
    expect(() => readSettings({ settings: { ...SETTINGS, scanDays: 'x' } })).toThrow('scanDays');
    expect(() => readSettings({})).toThrow('idleGapMinutes');
  });
});

describe('isSkipped', () => {
  it('matches skip fragments in Mac and Windows folders alike', () => {
    const skip = ['/hoandat-app', '-next'];
    expect(isSkipped('/Users/me/hoandat-app/chat-next', skip)).toBe(true);
    expect(isSkipped('D:\\CONG VIEC\\hoandat-app', skip)).toBe(true);
    expect(isSkipped('D:\\CONG VIEC\\cloud-panel-application', skip)).toBe(false);
    expect(isSkipped('D:\\CONG VIEC\\cloud-panel-application', ['\\cloud-panel'])).toBe(true);
    expect(isSkipped(null, skip)).toBe(false);
  });
});
