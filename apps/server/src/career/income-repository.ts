/**
 * Income years and salary changes: every amount is encrypted with the account's money subkey before it reaches the
 * database and decrypted after it leaves, bound to its table, column and row (the year, or the salary change's id).
 */
import { randomUUID } from 'node:crypto';
import type { MoneyField } from '@hanhtrinh/crypto';
import { incomeYears, salaryChanges } from '@hanhtrinh/db';
import { and, asc, eq } from 'drizzle-orm';
import { HttpError } from '../http-error';
import { ownedRow, type CareerCollection, type CareerContext } from './career-context';
import { ownsPosition } from './positions-repository';
import type { IncomeYearUpsert, SalaryChangeCreate, SalaryChangePatch } from './schemas';

/** The amounts of an income year, with the column each is stored in (part of the ciphertext's associated data). */
export const INCOME_AMOUNTS = {
  grossActual: 'gross_actual',
  grossTarget: 'gross_target',
  netActual: 'net_actual',
  netTarget: 'net_target',
  bonusActual: 'bonus_actual',
  bonusTarget: 'bonus_target',
  sideActual: 'side_actual',
  sideTarget: 'side_target',
} as const;
type IncomeAmountKey = keyof typeof INCOME_AMOUNTS;
const INCOME_AMOUNT_KEYS = Object.keys(INCOME_AMOUNTS) as IncomeAmountKey[];

export type IncomeYear = { readonly year: number; readonly estimated: boolean; readonly updatedAt: Date } & {
  readonly [K in IncomeAmountKey]: number | null;
};

export interface SalaryChange {
  readonly id: string;
  readonly effectiveOn: string;
  readonly monthlySalary: number;
  readonly reason: string;
  readonly note: string | null;
  readonly positionId: string | null;
  readonly estimated: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const incomeField = (key: IncomeAmountKey, year: number): MoneyField => ({ table: 'income_years', column: INCOME_AMOUNTS[key], row: String(year) });
const salaryField = (id: string): MoneyField => ({ table: 'salary_changes', column: 'monthly_salary', row: id });

type IncomeRow = typeof incomeYears.$inferSelect;
type SalaryRow = typeof salaryChanges.$inferSelect;

function openIncome({ cipher, accountId }: CareerContext, row: IncomeRow): IncomeYear {
  const amounts = Object.fromEntries(
    INCOME_AMOUNT_KEYS.map((key) => {
      const sealed = row[key];
      return [key, sealed === null ? null : cipher.decrypt(accountId, incomeField(key, row.year), sealed)];
    }),
  ) as Record<IncomeAmountKey, number | null>;
  return { year: row.year, ...amounts, estimated: row.estimated, updatedAt: row.updatedAt };
}

function openSalary({ cipher, accountId }: CareerContext, row: SalaryRow): SalaryChange {
  return {
    id: row.id,
    effectiveOn: row.effectiveOn,
    monthlySalary: cipher.decrypt(accountId, salaryField(row.id), row.monthlySalary),
    reason: row.reason,
    note: row.note,
    positionId: row.positionId,
    estimated: row.estimated,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Income years of the account, oldest first. */
export async function listIncomeYears(ctx: CareerContext): Promise<IncomeYear[]> {
  const rows = await ctx.db.select().from(incomeYears).where(eq(incomeYears.accountId, ctx.accountId)).orderBy(asc(incomeYears.year));
  return rows.map((row) => openIncome(ctx, row));
}

function ownedYear(ctx: CareerContext, year: number) {
  return and(eq(incomeYears.accountId, ctx.accountId), eq(incomeYears.year, year));
}

export async function getIncomeYear(ctx: CareerContext, year: number): Promise<IncomeYear | null> {
  const [row] = await ctx.db.select().from(incomeYears).where(ownedYear(ctx, year));
  return row ? openIncome(ctx, row) : null;
}

/** Creates the year or changes it: given amounts are set (null clears one), omitted ones keep their value. */
export async function upsertIncomeYear(ctx: CareerContext, year: number, input: IncomeYearUpsert): Promise<IncomeYear> {
  const sealed: Partial<Record<IncomeAmountKey, string | null>> = {};
  for (const key of INCOME_AMOUNT_KEYS) {
    const amount = input[key];
    if (amount !== undefined) sealed[key] = amount === null ? null : ctx.cipher.encrypt(ctx.accountId, incomeField(key, year), amount);
  }
  const now = new Date();
  const changes = { ...sealed, ...(input.estimated === undefined ? {} : { estimated: input.estimated }), updatedAt: now };
  const [row] = await ctx.db
    .insert(incomeYears)
    .values({ accountId: ctx.accountId, year, ...sealed, estimated: input.estimated ?? false, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: [incomeYears.accountId, incomeYears.year], set: changes })
    .returning();
  if (!row) throw new Error('income upsert returned no row');
  return openIncome(ctx, row);
}

export async function removeIncomeYear(ctx: CareerContext, year: number): Promise<boolean> {
  const gone = await ctx.db.delete(incomeYears).where(ownedYear(ctx, year)).returning({ year: incomeYears.year });
  return gone.length > 0;
}

/** A position named in a body must be the account's own: another account's id answers like a missing one. */
async function checkPosition(ctx: CareerContext, positionId: string | null | undefined): Promise<void> {
  if (positionId && !(await ownsPosition(ctx, positionId))) throw new HttpError(404, 'position-not-found');
}

/** Monthly salary at each change, oldest first. */
export const salaryChangesRepository: CareerCollection<SalaryChangeCreate, SalaryChangePatch, SalaryChange> = {
  async list(ctx) {
    const rows = await ctx.db
      .select()
      .from(salaryChanges)
      .where(eq(salaryChanges.accountId, ctx.accountId))
      .orderBy(asc(salaryChanges.effectiveOn), asc(salaryChanges.createdAt));
    return rows.map((row) => openSalary(ctx, row));
  },

  async get(ctx, id) {
    const [row] = await ctx.db.select().from(salaryChanges).where(ownedRow(salaryChanges, ctx.accountId, id));
    return row ? openSalary(ctx, row) : null;
  },

  async create(ctx, input) {
    await checkPosition(ctx, input.positionId);
    // The id is made here: the ciphertext is bound to it.
    const id = randomUUID();
    const now = new Date();
    const [row] = await ctx.db
      .insert(salaryChanges)
      .values({
        id,
        accountId: ctx.accountId,
        effectiveOn: input.effectiveOn,
        monthlySalary: ctx.cipher.encrypt(ctx.accountId, salaryField(id), input.monthlySalary),
        reason: input.reason,
        note: input.note ?? null,
        positionId: input.positionId ?? null,
        estimated: input.estimated ?? false,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!row) throw new Error('salary change insert returned no row');
    return openSalary(ctx, row);
  },

  async update(ctx, id, patch) {
    if (!(await salaryChangesRepository.get(ctx, id))) return null;
    await checkPosition(ctx, patch.positionId);
    const { monthlySalary, ...rest } = patch;
    const [row] = await ctx.db
      .update(salaryChanges)
      .set({
        ...rest,
        ...(monthlySalary === undefined ? {} : { monthlySalary: ctx.cipher.encrypt(ctx.accountId, salaryField(id), monthlySalary) }),
        updatedAt: new Date(),
      })
      .where(ownedRow(salaryChanges, ctx.accountId, id))
      .returning();
    return row ? openSalary(ctx, row) : null;
  },

  async remove(ctx, id) {
    const gone = await ctx.db.delete(salaryChanges).where(ownedRow(salaryChanges, ctx.accountId, id)).returning({ id: salaryChanges.id });
    return gone.length > 0;
  },
};
