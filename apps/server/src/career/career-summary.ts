/**
 * GET /api/summary: what the dashboard draws, computed in memory after decryption (one person's data is small). An
 * amount that could not be decrypted is null and its item carries `unreadable: true` (an income point, a salary step),
 * so the dashboard can say so instead of silently showing less.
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
  readonly incomeSeries: readonly {
    readonly year: number;
    readonly estimated: boolean;
    readonly actual: IncomeAmounts;
    readonly target: IncomeAmounts;
    readonly unreadable?: true;
  }[];
  /** Monthly salary at each change, oldest first; null with `unreadable: true` when it could not be decrypted. */
  readonly salarySteps: readonly Pick<SalaryChange, 'id' | 'effectiveOn' | 'reason' | 'positionId' | 'estimated' | 'monthlySalary' | 'unreadable'>[];
  readonly skillCount: number;
}

function incomePoint(y: IncomeYear): CareerSummary['incomeSeries'][number] {
  return {
    year: y.year,
    estimated: y.estimated,
    actual: { gross: y.grossActual, net: y.netActual, bonus: y.bonusActual, side: y.sideActual },
    target: { gross: y.grossTarget, net: y.netTarget, bonus: y.bonusTarget, side: y.sideTarget },
    ...(y.unreadable ? { unreadable: true } : {}),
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
    salarySteps: steps.map(({ id, effectiveOn, monthlySalary, reason, positionId, estimated, unreadable }) => ({
      id,
      effectiveOn,
      monthlySalary,
      reason,
      positionId,
      estimated,
      ...(unreadable ? { unreadable } : {}),
    })),
    skillCount: skillTotal?.n ?? 0,
  };
}
