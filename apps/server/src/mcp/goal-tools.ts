/**
 * The roadmap tools: read the plan of this year, add or change a goal (with its milestones), add, change or mark a
 * milestone, and carry an unfinished goal over to the next year. Deleting a goal or a milestone is in delete-tools.ts.
 * Same repositories and zod schemas as the roadmap's REST routes (career/goals-*.ts); progress is worked out there from
 * the account's records, never by the agent.
 */
import { z } from 'zod';
import { changeMilestone, createMilestone, setMilestoneStatus } from '../career/goals-milestones-repository';
import { planProgress } from '../career/goals-plan';
import { carryOverGoal, createGoal, getGoal, updateGoal } from '../career/goals-repository';
import { CarryOverInput, GoalCreate, GoalPatch, MILESTONE_STATUSES, MilestoneCreate, MilestonePatch } from '../career/goals-schemas';
import { HttpError } from '../http-error';
import { goalForCaller, planForCaller, requireMoney } from './money-access';
import { DATE_RULES, defineTool, MONEY_RULES, parseArguments, READ_ONLY, SETS, ToolError, WRITES, type McpTool } from './tool-kit';

const recordId = z.uuid();
/** Milestones one call may add to a goal. */
const MILESTONES_PER_CALL = 20;

const getPlanProgress = defineTool({
  name: 'get_plan_progress',
  title: 'Progress of this year\'s plan',
  description:
    'The roadmap of this year (Vietnam time): each goal whose target year is this year with its progress from 0 to 1 (worked out from the recorded income, jobs, skills or milestones), ' +
    'whether it is achieved, its milestones; nextYears: the goals of the years ahead (3 and 5 year roadmap), nearest year first, with their progress and milestones; ' +
    'upcoming: the milestones (of any goal) still to do in the next 30 days. Also how many goals there are in all and how many are achieved. ' +
    'Use it to review the plan with the person or to suggest the next step.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({}),
  async run({ career, money }) {
    return { ...planForCaller(await planProgress(career), money), ...(money ? { currency: 'VND' } : {}) };
  },
});

const upsertGoal = defineTool({
  name: 'upsert_goal',
  title: 'Add or change a goal',
  description:
    'Adds a goal of the 1, 3 or 5 year roadmap (horizon), or changes one when `id` is given (only the fields given change). ' +
    'To add: horizon, targetYear, title and kind are required, plus the criterion of the kind, which decides how progress is measured: ' +
    'kind "income" → incomeField ("net" or "gross") and incomeThreshold (yearly amount to reach); ' +
    'kind "position" → positionTitle (reached when a job with this title is recorded); ' +
    'kind "skill" → skillName and skillLevel 1–5; kind "other" → measured by its milestones done. ' +
    `${MONEY_RULES} Keep amounts out of title, description and milestones: incomeThreshold holds the amount, and only a token allowed to see amounts reads it. ` +
    `milestones (optional, up to ${MILESTONES_PER_CALL}) adds steps to the goal: title and dueOn each. ${DATE_RULES} ` +
    'Example: {"horizon":3,"targetYear":2028,"title":"Thu nhập mục tiêu 2028","kind":"income","incomeField":"net","incomeThreshold":1000000000,"milestones":[{"title":"Lên Senior","dueOn":"2026-12-31"}]}.',
  scope: 'read_write',
  annotations: WRITES,
  input: GoalPatch.extend({
    id: recordId.optional().describe('The goal to change; omit to add a new one.'),
    milestones: z.array(MilestoneCreate).max(MILESTONES_PER_CALL).optional().describe('Steps to add to the goal.'),
  }),
  async run({ career, money }, { id, milestones = [], ...fields }) {
    // Setting an income goal's amount is a change of amounts, and so is turning an income goal into another kind (its amount goes).
    if (fields.kind === 'income' || fields.incomeThreshold !== undefined || fields.incomeField !== undefined) requireMoney({ money });
    if (id !== undefined && fields.kind !== undefined && (await getGoal(career, id))?.kind === 'income') requireMoney({ money });
    let goalId: string;
    if (id === undefined) {
      goalId = (await createGoal(career, parseArguments(GoalCreate, fields))).id;
    } else {
      const changed = await updateGoal(career, id, fields);
      if (!changed) throw new ToolError('not_found', 'No goal with this id for this account; get_plan_progress lists this year\'s goals.');
      goalId = changed.id;
    }
    for (const milestone of milestones) await createMilestone(career, goalId, milestone);
    const goal = await getGoal(career, goalId);
    return { goal: goal && goalForCaller(goal, money), action: id === undefined ? 'created' : 'updated' };
  },
});

const setMilestoneStatusTool = defineTool({
  name: 'set_milestone_status',
  title: 'Mark a milestone',
  description:
    'Marks a milestone of a goal "done", "dropped" (given up) or back to "todo". The milestone id comes from get_plan_progress or upsert_goal. ' +
    'Example: {"milestoneId":"…","status":"done"}.',
  scope: 'read_write',
  annotations: SETS,
  input: z.strictObject({ milestoneId: recordId, status: z.enum(MILESTONE_STATUSES) }),
  async run({ career }, { milestoneId, status }) {
    const milestone = await setMilestoneStatus(career, milestoneId, status);
    if (!milestone) throw new ToolError('not_found', 'No milestone with this id for this account; get_plan_progress lists them.');
    return { milestone };
  },
});

const goalNotFound = (): ToolError => new ToolError('not_found', 'No goal with this id for this account; get_plan_progress or list_records (kind "goals") lists them.');

const upsertMilestone = defineTool({
  name: 'upsert_milestone',
  title: 'Add or change a milestone',
  description:
    'Adds a milestone (a step) to a goal: goalId, title and dueOn required, status ("todo", "done", "dropped"; default todo) and note optional. ' +
    'Or changes one when `id` is given (without goalId): only the fields given change, null clears the note. ' +
    `Ids come from get_plan_progress or list_records (kind "goals"). ${DATE_RULES} ` +
    'Examples: {"goalId":"…","title":"Thi chứng chỉ CKA","dueOn":"2026-09-30"}; {"id":"…","dueOn":"2026-12-31"}.',
  scope: 'read_write',
  annotations: WRITES,
  input: MilestonePatch.extend({
    id: recordId.optional().describe('The milestone to change; omit to add one.'),
    goalId: recordId.optional().describe('The goal to add the milestone to (only when adding).'),
  }),
  async run({ career }, { id, goalId, ...fields }) {
    if (id !== undefined) {
      if (goalId !== undefined) throw new ToolError('invalid_arguments', 'goalId: give it only when adding a milestone; a milestone stays with its goal.');
      const milestone = await changeMilestone(career, id, fields);
      if (!milestone) throw new ToolError('not_found', 'No milestone with this id for this account; get_plan_progress lists them.');
      return { milestone, action: 'updated' };
    }
    if (goalId === undefined) throw new ToolError('invalid_arguments', 'goalId: required to add a milestone (or give id to change one).');
    const milestone = await createMilestone(career, goalId, parseArguments(MilestoneCreate, fields));
    if (!milestone) throw goalNotFound();
    return { milestone, action: 'created' };
  },
});

const carryOverGoalTool = defineTool({
  name: 'carry_over_goal',
  title: 'Carry a goal over to next year',
  description:
    "Moves an unfinished goal whose target year is this year or already past to the year after, keeping the move and its reason in the goal's history. " +
    "reason is required: why it was not reached, in the person's words. Refused when the goal is already achieved or its target year is still ahead. " +
    'Example: {"id":"…","reason":"Đổi việc giữa năm nên chưa kịp thi"}.',
  scope: 'read_write',
  annotations: WRITES,
  input: CarryOverInput.extend({ id: recordId.describe('The goal to carry over.') }),
  async run({ career, money }, { id, ...input }) {
    try {
      const goal = await carryOverGoal(career, id, input);
      if (!goal) throw goalNotFound();
      return { goal: goalForCaller(goal, money) };
    } catch (error) {
      if (error instanceof HttpError && error.code === 'goal-achieved') throw new ToolError('goal_achieved', 'This goal is already achieved: nothing to carry over.');
      if (error instanceof HttpError && error.code === 'goal-not-due') throw new ToolError('goal_not_due', "This goal's target year is still ahead: it can be carried over only in its target year or later.");
      throw error;
    }
  },
});

export const GOAL_TOOLS: readonly McpTool[] = [getPlanProgress, upsertGoal, upsertMilestone, setMilestoneStatusTool, carryOverGoalTool];
