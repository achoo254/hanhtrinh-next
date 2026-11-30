/**
 * The timeline's years, oldest first: every year from the first one recorded to the last one a job was held (this year
 * while a job is still going), so a year spent on a job begun earlier is not skipped; then the future years that have an income target, marked `future` (drawn faded at the end).
 */
import type { CareerSummary, JournalEntry, Position, Skill } from '../career/career-types';
import { yearOf } from '../career/format-date';

/** Journal entries shown per year: the latest few kept on the timeline. */
export const JOURNAL_LINES_PER_YEAR = 3;

/** An entry whose text could be read; the others show on /journal only. */
export type JournalMoment = JournalEntry & { readonly content: string };
const isMoment = (entry: JournalEntry): entry is JournalMoment => entry.showOnTimeline && entry.content !== null;

export interface TimelineYear {
  readonly year: number;
  readonly future: boolean;
  /** Jobs begun this year. */
  readonly positions: readonly Position[];
  /** Jobs begun in an earlier year and still held for some of this one. */
  readonly continuing: readonly Position[];
  readonly skills: readonly Skill[];
  readonly journal: readonly JournalMoment[];
  /** Entries of the year kept on the timeline but past JOURNAL_LINES_PER_YEAR. */
  readonly journalMore: number;
  /** Net target of a future year. */
  readonly targetNet: number | null;
  readonly unreadable: boolean;
}

export function buildTimeline(
  data: { readonly positions: readonly Position[]; readonly skills: readonly Skill[]; readonly journal: readonly JournalEntry[]; readonly summary: CareerSummary },
  currentYear: number,
): TimelineYear[] {
  const years = new Map<number, { positions: Position[]; skills: Skill[]; journal: JournalMoment[] }>();
  const at = (year: number): { positions: Position[]; skills: Skill[]; journal: JournalMoment[] } => {
    let entry = years.get(year);
    if (!entry) {
      entry = { positions: [], skills: [], journal: [] };
      years.set(year, entry);
    }
    return entry;
  };
  for (const position of data.positions) at(yearOf(position.startDate)).positions.push(position);
  for (const skill of data.skills) if (skill.startedYear !== null) at(skill.startedYear).skills.push(skill);
  for (const entry of data.journal) if (isMoment(entry)) at(yearOf(entry.happenedOn)).journal.push(entry);

  // Fill the years in between, up to the last year a job was held (never past this year).
  const pastYears = [...years.keys()].filter((y) => y <= currentYear);
  if (pastYears.length > 0) {
    const lastHeld = data.positions.map((p) => (p.endDate === null ? currentYear : Math.min(yearOf(p.endDate), currentYear)));
    const last = Math.max(...pastYears, ...lastHeld);
    for (let year = Math.min(...pastYears); year <= last; year++) at(year);
  }
  const heldFromEarlier = (year: number): Position[] =>
    data.positions
      .filter((p) => yearOf(p.startDate) < year && (p.endDate === null || yearOf(p.endDate) >= year))
      .sort((a, b) => a.startDate.localeCompare(b.startDate));

  const past: TimelineYear[] = [...years.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, entry]) => ({
      year,
      future: year > currentYear,
      positions: [...entry.positions].sort((a, b) => a.startDate.localeCompare(b.startDate)),
      continuing: year > currentYear ? [] : heldFromEarlier(year),
      skills: entry.skills,
      journal: [...entry.journal].sort((a, b) => b.happenedOn.localeCompare(a.happenedOn)).slice(0, JOURNAL_LINES_PER_YEAR),
      journalMore: Math.max(0, entry.journal.length - JOURNAL_LINES_PER_YEAR),
      targetNet: null,
      unreadable: false,
    }));

  const futureTargets = data.summary.incomeSeries.filter((p) => p.year > currentYear && (p.target.net !== null || p.unreadable));
  const merged = new Map(past.map((y) => [y.year, y]));
  for (const p of futureTargets) {
    const existing = merged.get(p.year);
    merged.set(p.year, {
      ...(existing ?? { year: p.year, positions: [], continuing: [], skills: [], journal: [], journalMore: 0 }),
      future: true,
      targetNet: p.target.net,
      unreadable: p.unreadable,
    });
  }
  return [...merged.values()].sort((a, b) => a.year - b.year);
}
