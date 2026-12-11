/**
 * Income years and salary changes: every amount is encrypted with the account's money subkey before it reaches the
 * database and decrypted after it leaves, bound to its table, column and row (the year, or the salary change's id).
 * The note of a salary change is private text (private-text.ts).
 *
 * An amount that cannot be decrypted (a corrupt value, a key dropped from MONEY_KEYS) does not fail the request: the
 * field comes back null and its item carries `unreadable: true`, so the rest of a list still shows. The failure is
 * logged with table, column, row and key id, never the value.
 */
import { randomUUID } from 'node:crypto';
import { ciphertextKeyId, MoneyCipherError, type MoneyField } from '@hanhtrinh/crypto';
import { incomeYears, salaryChanges } from '@hanhtrinh/db';
import { and, asc, eq } from 'drizzle-orm';
import { HttpError } from '../http-error';
import { ensureRoomFor, ownedRow, RECORD_CAP, sealedRowId, type CareerCollection, type CareerContext } from './career-context';
import { ownsPosition } from './positions-repository';
import { openText, salaryNoteField, sealText } from './private-text';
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

/** Present, and true, only on an item with an amount that could not be decrypted (that amount is null). */
interface MaybeUnreadable {
  readonly unreadable?: true;
}

export type IncomeYear = { readonly year: number; readonly estimated: boolean; readonly updatedAt: Date } & {
  readonly [K in IncomeAmountKey]: number | null;
} & MaybeUnreadable;

export interface SalaryChange extends MaybeUnreadable {
  readonly id: string;
  readonly effectiveOn: string;
  /** Null only when unreadable. */
  readonly monthlySalary: number | null;
  readonly reason: string;
  /** Null when there is none, or when unreadable (`noteUnreadable`). */
  readonly note: string | null;
  /** Present, and true, only when the note could not be decrypted; apart from `unreadable`, which is the amount's. */
  readonly noteUnreadable?: true;
  readonly positionId: string | null;
  readonly estimated: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const incomeField = (key: IncomeAmountKey, year: number): MoneyField => ({ table: 'income_years', column: INCOME_AMOUNTS[key], row: String(year) });
const salaryField = (id: string): MoneyField => ({ table: 'salary_changes', column: 'monthly_salary', row: sealedRowId(id) });

type IncomeRow = typeof incomeYears.$inferSelect;
type SalaryRow = typeof salaryChanges.$inferSelect;

/** A decrypted amount, or `unreadable` when the stored value does not open (logged without the value). */
export type Opened = { readonly amount: number } | 'unreadable';

export function openAmount({ cipher, accountId }: CareerContext, field: MoneyField, sealed: string): Opened {
  try {
    return { amount: cipher.decrypt(accountId, field, sealed) };
  } catch (error) {
    if (!(error instanceof MoneyCipherError)) throw error;
    console.warn('money amount unreadable', { table: field.table, column: field.column, row: field.row, kid: ciphertextKeyId(sealed), reason: error.message });
    return 'unreadable';
  }
}

function openIncome(ctx: CareerContext, row: IncomeRow): IncomeYear {
  let unreadable = false;
  const amounts = Object.fromEntries(
    INCOME_AMOUNT_KEYS.map((key) => {
      const sealed = row[key];
      if (sealed === null) return [key, null];
      const opened = openAmount(ctx, incomeField(key, row.year), sealed);
      if (opened === 'unreadable') unreadable = true;
      return [key, opened === 'unreadable' ? null : opened.amount];
    }),
  ) as Record<IncomeAmountKey, number | null>;
  return { year: row.year, ...amounts, estimated: row.estimated, updatedAt: row.updatedAt, ...(unreadable ? { unreadable: true } : {}) };
}

/** A note as stored: sealed, null for none. */
function sealNote(ctx: CareerContext, id: string, note: string | null): string | null {
  return note === null ? null : sealText(ctx, salaryNoteField(id), note);
}

function openSalary(ctx: CareerContext, row: SalaryRow): SalaryChange {
  const opened = openAmount(ctx, salaryField(row.id), row.monthlySalary);
  const note = row.note === null ? null : openText(ctx, salaryNoteField(row.id), row.note);
  return {
    id: row.id,
    effectiveOn: row.effectiveOn,
    monthlySalary: opened === 'unreadable' ? null : opened.amount,
    reason: row.reason,
    note: note === null || note === 'unreadable' ? null : note.text,
    ...(note === 'unreadable' ? { noteUnreadable: true } : {}),
    positionId: row.positionId,
    estimated: row.estimated,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(opened === 'unreadable' ? { unreadable: true } : {}),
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

/** The given amounts of a year, encrypted (null clears one); omitted ones are left out. */
function sealIncome(ctx: CareerContext, year: number, input: IncomeYearUpsert): Partial<Record<IncomeAmountKey, string | null>> {
  const sealed: Partial<Record<IncomeAmountKey, string | null>> = {};
  for (const key of INCOME_AMOUNT_KEYS) {
    const amount = input[key];
    if (amount !== undefined) sealed[key] = amount === null ? null : ctx.cipher.encrypt(ctx.accountId, incomeField(key, year), amount);
  }
  return sealed;
}

/** Creates the year or changes it: given amounts are set (null clears one), omitted ones keep their value. */
export async function upsertIncomeYear(ctx: CareerContext, year: number, input: IncomeYearUpsert): Promise<IncomeYear> {
  const sealed = sealIncome(ctx, year, input);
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

/**
 * Creates the year only: 409 `year-exists` when this account already has it, so adding a year never merges into one
 * already recorded. Another account's row of the same year does not count (the key is account and year).
 */
export async function createIncomeYear(ctx: CareerContext, year: number, input: IncomeYearUpsert): Promise<IncomeYear> {
  const now = new Date();
  const [row] = await ctx.db
    .insert(incomeYears)
    .values({ accountId: ctx.accountId, year, ...sealIncome(ctx, year, input), estimated: input.estimated ?? false, createdAt: now, updatedAt: now })
    .onConflictDoNothing({ target: [incomeYears.accountId, incomeYears.year] })
    .returning();
  if (!row) throw new HttpError(409, 'year-exists');
  return openIncome(ctx, row);
}

export async function removeIncomeYear(ctx: CareerContext, year: number): Promise<boolean> {
  const gone = await ctx.db.delete(incomeYears).where(ownedYear(ctx, year)).returning({ year: incomeYears.year });
  return gone.length > 0;
}

/** A position named in a body must be the account's own: another account's id answers like a missing one. */
export async function checkPosition(ctx: CareerContext, positionId: string | null | undefined): Promise<void> {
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
    await ensureRoomFor(ctx, salaryChanges, RECORD_CAP);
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
        note: sealNote(ctx, id, input.note ?? null),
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
    const { monthlySalary, note, ...rest } = patch;
    const [row] = await ctx.db
      .update(salaryChanges)
      .set({
        ...rest,
        ...(monthlySalary === undefined ? {} : { monthlySalary: ctx.cipher.encrypt(ctx.accountId, salaryField(id), monthlySalary) }),
        ...(note === undefined ? {} : { note: sealNote(ctx, id, note) }),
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
