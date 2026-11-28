/**
 * Input schemas of the roadmap: goals, their milestones and carry-overs. Shared by the REST routes (goals-routes.ts)
 * and the MCP tools. Same conventions as schemas.ts: no defaults, unknown keys refused, `null` clears an optional field.
 *
 * A goal's criterion depends on its kind, so `GoalCreate` is a union on `kind`, each member taking only the fields of
 * its kind:
 *   income   → incomeField (`net` | `gross`) and incomeThreshold (whole VND, at least 1; stored encrypted)
 *   position → positionTitle (matched case-insensitively against the titles of the account's jobs)
 *   skill    → skillName (matched case-insensitively) and skillLevel (1–5)
 *   other    → nothing: measured by the share of its milestones done
 * `GoalPatch` takes any subset of every field; the repository merges it with the stored goal and checks the result
 * against `GoalCreate`, so a patch may change the kind as long as it brings the new kind's criterion.
 */
import { GOAL_HORIZONS, GOAL_INCOME_FIELDS, GOAL_KINDS, MILESTONE_STATUSES, SKILL_LEVEL_MAX, SKILL_LEVEL_MIN } from '@hanhtrinh/db';
import { z } from 'zod';
import { careerYear, isoDate, moneyAmount } from './schemas';

export { GOAL_HORIZONS, GOAL_INCOME_FIELDS, GOAL_KINDS, MILESTONE_STATUSES };
export type GoalHorizon = (typeof GOAL_HORIZONS)[number];
export type GoalKind = (typeof GOAL_KINDS)[number];
export type GoalIncomeField = (typeof GOAL_INCOME_FIELDS)[number];
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

const requiredText = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === '' ? null : value));

export const goalHorizon = z.literal(GOAL_HORIZONS);
const skillLevel = z.number().int().min(SKILL_LEVEL_MIN).max(SKILL_LEVEL_MAX);
/** An income goal's threshold: a goal of 0 would be reached before it is set. */
const incomeThreshold = moneyAmount.min(1);

const goalCommon = {
  horizon: goalHorizon,
  targetYear: careerYear,
  title: requiredText(200),
  description: optionalText(2000).optional(),
};

export const GoalCreate = z.discriminatedUnion('kind', [
  z.strictObject({ ...goalCommon, kind: z.literal('income'), incomeField: z.enum(GOAL_INCOME_FIELDS), incomeThreshold }),
  z.strictObject({ ...goalCommon, kind: z.literal('position'), positionTitle: requiredText(200) }),
  z.strictObject({ ...goalCommon, kind: z.literal('skill'), skillName: requiredText(100), skillLevel }),
  z.strictObject({ ...goalCommon, kind: z.literal('other') }),
]);
export type GoalCreate = z.infer<typeof GoalCreate>;

export const GoalPatch = z
  .strictObject({
    horizon: goalHorizon,
    targetYear: careerYear,
    title: requiredText(200),
    description: optionalText(2000),
    kind: z.enum(GOAL_KINDS),
    incomeField: z.enum(GOAL_INCOME_FIELDS),
    incomeThreshold,
    positionTitle: requiredText(200),
    skillName: requiredText(100),
    skillLevel,
  })
  .partial();
export type GoalPatch = z.infer<typeof GoalPatch>;

/** The fields of a patch that touch the criterion: when any is given, the merged goal is checked whole. */
export const GOAL_CRITERION_FIELDS = ['kind', 'incomeField', 'incomeThreshold', 'positionTitle', 'skillName', 'skillLevel'] as const;

const milestoneFields = z.strictObject({
  title: requiredText(300),
  dueOn: isoDate,
  status: z.enum(MILESTONE_STATUSES),
  note: optionalText(2000),
});
export const MilestoneCreate = milestoneFields.partial().required({ title: true, dueOn: true });
export const MilestonePatch = milestoneFields.partial();
export type MilestoneCreate = z.infer<typeof MilestoneCreate>;
export type MilestonePatch = z.infer<typeof MilestonePatch>;

/** Moving an unfinished goal to the next year needs a reason, kept in its history. */
export const CarryOverInput = z.strictObject({ reason: requiredText(1000) });
export type CarryOverInput = z.infer<typeof CarryOverInput>;
