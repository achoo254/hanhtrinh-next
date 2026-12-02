/**
 * Amounts over MCP (income, salary, the yearly amount of an income goal) need the money permission on top of `read` or
 * `read_write`: a personal token made with "show amounts" on the web page Connect AI, or an IdP token carrying
 * `ht:money`. A tool that is about amounts refuses without it (`money_scope_required`); a tool that only shows goals
 * among other things leaves the amounts of income goals out instead.
 */
import type { Goal } from '../career/goals-repository';
import type { PlanProgress } from '../career/goals-plan';
import { ToolError, type ToolContext } from './tool-kit';

/** The IdP scope that carries the money permission. */
export const IDP_MONEY_SCOPE = 'ht:money';

const MONEY_SCOPE_MESSAGE =
  'This token may not see or change amounts (income, salary, income goals). Tell the person: on the web page Connect AI (/connect-ai), make a personal token with "show amounts" on; ' +
  'through Tunelo, run `tunelo config hanhtrinh money` in a terminal and then `tunelo login`.';

/** Throws `money_scope_required` unless the caller holds the money permission. */
export function requireMoney(ctx: Pick<ToolContext, 'money'>): void {
  if (!ctx.money) throw new ToolError('money_scope_required', MONEY_SCOPE_MESSAGE);
}

/**
 * A goal as a caller without the money permission sees it: an income goal loses its yearly amount and its progress
 * (progress is income over that amount, so it would tell the income), and says `amountsHidden: true`.
 */
export type GoalForCaller = Goal | (Omit<Goal, 'incomeThreshold' | 'progress'> & { readonly amountsHidden: true });

export function goalForCaller(goal: Goal, money: boolean): GoalForCaller {
  if (money || goal.kind !== 'income') return goal;
  const { incomeThreshold: _incomeThreshold, progress: _progress, ...rest } = goal;
  return { ...rest, amountsHidden: true };
}

/** The plan with every goal as `goalForCaller` shows it. */
export function planForCaller(plan: PlanProgress, money: boolean): Omit<PlanProgress, 'thisYear' | 'nextYears'> & { readonly thisYear: GoalForCaller[]; readonly nextYears: GoalForCaller[] } {
  return { ...plan, thisYear: plan.thisYear.map((g) => goalForCaller(g, money)), nextYears: plan.nextYears.map((g) => goalForCaller(g, money)) };
}
