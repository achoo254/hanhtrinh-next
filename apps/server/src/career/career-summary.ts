/**
 * GET /api/summary: what the dashboard draws, computed in memory after decryption (one person's data is small). An
 * amount that could not be decrypted is left out: null in the income series, and its salary step dropped.
 */
import { skills } from '@hanhtrinh/db';
import { count, eq } from 'drizzle-orm';
import type { CareerContext } from './career-context';
import { listIncomeYears, salaryChangesRepository, type IncomeYear, type SalaryChange } from './income-repository';

export interface IncomeAmounts {
  readonly gross: number | null;
  readonly net: number | null;
  readonly bonus: number | null;
  readonly side: number | null;
}

export interface CareerSummary {
  /** Each recorded year, oldest first: actual against target. */
  readonly incomeSeries: readonly { readonly year: number; readonly estimated: boolean; readonly actual: IncomeAmounts; readonly target: IncomeAmounts }[];
  /** Monthly salary at each change, oldest first. */
  readonly salarySteps: readonly (Pick<SalaryChange, 'id' | 'effectiveOn' | 'reason' | 'positionId' | 'estimated'> & { readonly monthlySalary: number })[];
  readonly skillCount: number;
}

function incomePoint(y: IncomeYear): CareerSummary['incomeSeries'][number] {
  return {
    year: y.year,
    estimated: y.estimated,
    actual: { gross: y.grossActual, net: y.netActual, bonus: y.bonusActual, side: y.sideActual },
    target: { gross: y.grossTarget, net: y.netTarget, bonus: y.bonusTarget, side: y.sideTarget },
  };
}

export async function careerSummary(ctx: CareerContext): Promise<CareerSummary> {
  const [years, steps, [skillTotal]] = await Promise.all([
    listIncomeYears(ctx),
    salaryChangesRepository.list(ctx),
    ctx.db.select({ n: count() }).from(skills).where(eq(skills.accountId, ctx.accountId)),
  ]);
  return {
    incomeSeries: years.map(incomePoint),
    salarySteps: steps.flatMap(({ id, effectiveOn, monthlySalary, reason, positionId, estimated }) =>
      monthlySalary === null ? [] : [{ id, effectiveOn, monthlySalary, reason, positionId, estimated }],
    ),
    skillCount: skillTotal?.n ?? 0,
  };
}
