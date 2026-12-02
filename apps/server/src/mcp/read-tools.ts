/**
 * The read tools (scope `read`): an overview of the account's career, a comparison of two income years and a text
 * search over its history. All read through the owner-scoped repositories, after decryption, in memory (one person's
 * data is small).
 */
import { certifications, journalEntries } from '@hanhtrinh/db';
import { count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { careerSummary } from '../career/career-summary';
import { getIncomeYear, INCOME_AMOUNTS, type IncomeYear } from '../career/income-repository';
import { positionsRepository } from '../career/positions-repository';
import { getOrCreateProfile } from '../career/profile-repository';
import { journalRepository, skillsRepository } from '../career/records-repository';
import { careerYear } from '../career/schemas';
import { requireMoney } from './money-access';
import { defineTool, READ_ONLY, type McpTool } from './tool-kit';

const getProfileSummary = defineTool({
  name: 'get_profile_summary',
  title: 'Career overview',
  description:
    'Everything needed to talk about the person\'s career, in one call: profile (with headlineTranslations and bioTranslations, the English and Chinese versions of headline and bio, null when none), jobs (newest first, each with its industry, its projects and achievements and its id; jobs, projects and achievements carry translations, the English and Chinese versions of title and description, null when none), ' +
    'the years with income recorded and the monthly salary steps (ids, dates, reasons), skills (each with translations: the English and Chinese versions of its name, null when none), and how many certifications and journal entries there are. ' +
    'No amounts by default (amountsHidden: true): pass include_income: true only when the person asks about their pay, to get income per year (actual and target, whole VND; estimated marks rough numbers) and the monthly salary of each step. ' +
    'Call it first in a conversation, and to find the ids other tools take. An amount the server could not read is null.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({ include_income: z.boolean().optional().describe('Add the amounts: income per year and monthly salary (whole VND). Only when the person asks about their pay.') }),
  async run(ctx, { include_income: includeIncome = false }) {
    const { career } = ctx;
    if (includeIncome) requireMoney(ctx);
    const [profile, positions, summary, skills, [certificationTotal], [journalTotal]] = await Promise.all([
      getOrCreateProfile(career),
      positionsRepository.list(career),
      careerSummary(career),
      skillsRepository.list(career),
      career.db.select({ n: count() }).from(certifications).where(eq(certifications.accountId, career.accountId)),
      career.db.select({ n: count() }).from(journalEntries).where(eq(journalEntries.accountId, career.accountId)),
    ]);
    return {
      profile,
      positions,
      ...(includeIncome
        ? { incomeSeries: summary.incomeSeries, salarySteps: summary.salarySteps, currency: 'VND' }
        : {
            // Without the person asking about pay, no amount reaches the AI: the steps keep what other tools need.
            incomeSeries: summary.incomeSeries.map(({ year, estimated }) => ({ year, estimated })),
            salarySteps: summary.salarySteps.map(({ id, effectiveOn, reason, positionId, estimated }) => ({ id, effectiveOn, reason, positionId, estimated })),
            amountsHidden: true,
          }),
      skills,
      counts: { positions: positions.length, skills: skills.length, certifications: certificationTotal?.n ?? 0, journalEntries: journalTotal?.n ?? 0 },
    };
  },
});

type AmountKey = keyof typeof INCOME_AMOUNTS;
const AMOUNT_KEYS = Object.keys(INCOME_AMOUNTS) as AmountKey[];

export interface AmountChange {
  readonly from: number;
  readonly to: number;
  readonly difference: number;
  /** Change in percent of `from`, one decimal; null when `from` is 0. */
  readonly percent: number | null;
}

/** For each amount both years have: how it moved from `a` to `b`. */
export function incomeChanges(a: IncomeYear, b: IncomeYear): Partial<Record<AmountKey, AmountChange>> {
  const changes: Partial<Record<AmountKey, AmountChange>> = {};
  for (const key of AMOUNT_KEYS) {
    const from = a[key];
    const to = b[key];
    if (from === null || to === null) continue;
    changes[key] = { from, to, difference: to - from, percent: from === 0 ? null : Math.round(((to - from) / from) * 1000) / 10 };
  }
  return changes;
}

const compareIncomeYears = defineTool({
  name: 'compare_income_years',
  title: 'Compare two income years',
  description:
    'Compares the income of two years: both years as recorded, and for each amount both have (grossActual, netActual, bonusActual, sideActual and the targets) the change from yearA to yearB in VND and percent. ' +
    'A year with nothing recorded is listed in `missingYears`. Example: "so sánh 2024 với 2025" → {"yearA":2024,"yearB":2025}.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({ yearA: careerYear, yearB: careerYear }),
  async run(ctx, { yearA, yearB }) {
    requireMoney(ctx);
    const { career } = ctx;
    const [a, b] = await Promise.all([getIncomeYear(career, yearA), getIncomeYear(career, yearB)]);
    const missingYears = [a ? null : yearA, b ? null : yearB].filter((year): year is number => year !== null);
    return { currency: 'VND', yearA: a, yearB: b, changes: a && b ? incomeChanges(a, b) : {}, missingYears };
  },
});

/** Lowercase without Vietnamese accents, so "luong" finds "lương" and "Đà Nẵng" finds "da nang". */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
}

const SEARCH_LIMIT_MAX = 50;

interface Hit {
  readonly kind: 'position' | 'achievement' | 'journal';
  readonly date: string | null;
  readonly record: Record<string, unknown>;
}

const searchHistory = defineTool({
  name: 'search_history',
  title: 'Search the career history',
  description:
    'Finds jobs (company, title, industry, description, reason for leaving), projects and achievements, and journal entries (content, tags) containing all words of `query`. ' +
    'Case and Vietnamese accents are ignored ("fpt", "luong" finds "lương"). Newest first. Example: {"query":"kubernetes"}.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({
    query: z.string().trim().min(1).max(200),
    limit: z.number().int().min(1).max(SEARCH_LIMIT_MAX).optional().describe('Most results to return (default 20).'),
  }),
  async run({ career }, { query, limit }) {
    const words = foldText(query).split(/\s+/).filter(Boolean);
    const matches = (...texts: readonly (string | null)[]): boolean => {
      const haystack = foldText(texts.filter((text): text is string => text !== null).join('\n'));
      return words.every((word) => haystack.includes(word));
    };
    const [positions, journal] = await Promise.all([positionsRepository.list(career), journalRepository.list(career)]);
    const hits: Hit[] = [];
    for (const { achievements, ...position } of positions) {
      if (matches(position.company, position.title, position.industry, position.description, position.leaveReason)) {
        hits.push({ kind: 'position', date: position.startDate, record: position });
      }
      for (const achievement of achievements) {
        if (matches(achievement.title, achievement.description)) {
          hits.push({ kind: 'achievement', date: achievement.achievedOn, record: { ...achievement, company: position.company } });
        }
      }
    }
    for (const entry of journal) {
      if (matches(entry.content, ...entry.tags)) hits.push({ kind: 'journal', date: entry.happenedOn, record: entry });
    }
    // Newest first; undated last. YYYY-MM-DD strings compare in date order.
    hits.sort((x, y) => (y.date ?? '').localeCompare(x.date ?? ''));
    const max = limit ?? 20;
    return { query, total: hits.length, results: hits.slice(0, max).map(({ kind, record }) => ({ kind, ...record })) };
  },
});

export const READ_TOOLS: readonly McpTool[] = [getProfileSummary, compareIncomeYears, searchHistory];
