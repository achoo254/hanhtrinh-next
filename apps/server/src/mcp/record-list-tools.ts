/**
 * list_records: the full records of one kind, as the web's list pages show them, for what get_profile_summary only
 * counts or shortens (certifications, journal entries, salary changes with their notes, income years, goals of every
 * year). Read through the same owner-scoped repositories as the web's GET routes; one person's data is small, so a page
 * is cut in memory.
 */
import { z } from 'zod';
import { listGoals } from '../career/goals-repository';
import { listIncomeYears, salaryChangesRepository } from '../career/income-repository';
import { certificationsRepository, journalRepository } from '../career/records-repository';
import type { CareerContext } from '../career/career-context';
import { goalForCaller, requireMoney } from './money-access';
import { defineTool, READ_ONLY, type McpTool } from './tool-kit';

const LIST_LIMIT_MAX = 200;
const LIST_LIMIT_DEFAULT = 50;

/** Each kind and how to read it, in the order the web lists it. */
const READERS = {
  certifications: (ctx: CareerContext) => certificationsRepository.list(ctx),
  journal: (ctx: CareerContext) => journalRepository.list(ctx),
  salary_changes: (ctx: CareerContext) => salaryChangesRepository.list(ctx),
  income_years: (ctx: CareerContext) => listIncomeYears(ctx),
  goals: (ctx: CareerContext) => listGoals(ctx),
} as const satisfies Record<string, (ctx: CareerContext) => Promise<readonly object[]>>;
type RecordKind = keyof typeof READERS;
const RECORD_KINDS = Object.keys(READERS) as [RecordKind, ...RecordKind[]];

const listRecords = defineTool({
  name: 'list_records',
  title: 'List records of one kind',
  description:
    'The full records of one kind, with the ids the change and delete tools take: "certifications" (newest first, each with translations: the English and Chinese versions of name and issuer, null when none), "journal" (newest first), "salary_changes" (oldest first, with notes; whole VND), ' +
    '"income_years" (every amount, actual and target; whole VND), "goals" (every year and horizon, with progress, milestones and carry-overs). ' +
    `limit (1–${LIST_LIMIT_MAX}, default ${LIST_LIMIT_DEFAULT}) and offset page through long lists; total is the count of all. Example: {"kind":"journal","limit":20}.`,
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({
    kind: z.enum(RECORD_KINDS),
    limit: z.number().int().min(1).max(LIST_LIMIT_MAX).optional(),
    offset: z.number().int().min(0).optional(),
  }),
  async run(ctx, { kind, limit = LIST_LIMIT_DEFAULT, offset = 0 }) {
    // Salary changes and income years are amounts; goals show without the amounts of income goals instead.
    if (kind === 'salary_changes' || kind === 'income_years') requireMoney(ctx);
    const items: readonly object[] =
      kind === 'goals' ? (await listGoals(ctx.career)).map((goal) => goalForCaller(goal, ctx.money)) : await READERS[kind](ctx.career);
    const money = kind === 'salary_changes' || kind === 'income_years' || (kind === 'goals' && ctx.money);
    return { kind, total: items.length, offset, items: items.slice(offset, offset + limit), ...(money ? { currency: 'VND' } : {}) };
  },
});

export const RECORD_LIST_TOOLS: readonly McpTool[] = [listRecords];
