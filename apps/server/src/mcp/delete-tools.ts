/**
 * The delete tools (scope `read_write`, annotation `destructiveHint`): one per kind of record the web can delete, each
 * through the same owner-scoped repository function as the web's DELETE route. Another account's id answers
 * `not_found` exactly like a missing one. A deletion has no undo: every description tells the model to ask first.
 */
import { z } from 'zod';
import type { CareerContext } from '../career/career-context';
import { removeMilestoneById } from '../career/goals-milestones-repository';
import { getGoal, removeGoal } from '../career/goals-repository';
import { removeIncomeYear, salaryChangesRepository } from '../career/income-repository';
import { positionsRepository, removeAchievementById } from '../career/positions-repository';
import { certificationsRepository, journalRepository, skillsRepository } from '../career/records-repository';
import { careerYear } from '../career/schemas';
import { requireMoney } from './money-access';
import { DELETE_RULES, DELETES, defineTool, ToolError, type McpTool } from './tool-kit';

/** A tool that deletes one record of a kind by its id, and answers `{deleted: id}`. */
function deleteById(def: {
  readonly name: string;
  readonly what: string;
  /** Where the model finds the ids. */
  readonly idsFrom: string;
  /** What else goes with the record, said in the description. */
  readonly effects: string;
  /** Whether deleting this record deletes an amount, which needs the money permission (money-access.ts). */
  holdsMoney?(ctx: CareerContext, id: string): Promise<boolean>;
  remove(ctx: CareerContext, id: string): Promise<boolean>;
}): McpTool {
  return defineTool({
    name: def.name,
    title: `Delete a ${def.what}`,
    description: `Deletes one ${def.what} by its id (from ${def.idsFrom}). ${def.effects} ${DELETE_RULES}`.replace(/ {2,}/g, ' '),
    scope: 'read_write',
    annotations: DELETES,
    input: z.strictObject({ id: z.uuid().describe(`The ${def.what} to delete.`) }),
    async run({ career, money }, { id }) {
      if (def.holdsMoney && (await def.holdsMoney(career, id))) requireMoney({ money });
      if (!(await def.remove(career, id))) throw new ToolError('not_found', `No ${def.what} with this id for this account; ${def.idsFrom} lists the ids.`);
      return { deleted: id };
    },
  });
}

const deletePosition = deleteById({
  name: 'delete_position',
  what: 'job',
  idsFrom: 'get_profile_summary',
  effects: 'Its projects and achievements are deleted with it; salary changes that named it stay, without the link.',
  remove: (ctx, id) => positionsRepository.remove(ctx, id),
});

const deleteAchievement = deleteById({
  name: 'delete_achievement',
  what: 'project or achievement',
  idsFrom: 'get_profile_summary (the achievements of each job)',
  effects: '',
  remove: removeAchievementById,
});

const deleteSalaryChange = deleteById({
  name: 'delete_salary_change',
  what: 'salary change',
  idsFrom: 'get_profile_summary (salarySteps) or list_records',
  effects: '',
  holdsMoney: () => Promise.resolve(true),
  remove: (ctx, id) => salaryChangesRepository.remove(ctx, id),
});

const deleteSkill = deleteById({
  name: 'delete_skill',
  what: 'skill',
  idsFrom: 'get_profile_summary',
  effects: '',
  remove: (ctx, id) => skillsRepository.remove(ctx, id),
});

const deleteCertification = deleteById({
  name: 'delete_certification',
  what: 'certification',
  idsFrom: 'list_records',
  effects: '',
  remove: (ctx, id) => certificationsRepository.remove(ctx, id),
});

const deleteJournalEntry = deleteById({
  name: 'delete_journal_entry',
  what: 'journal entry',
  idsFrom: 'list_records or search_history',
  effects: '',
  remove: (ctx, id) => journalRepository.remove(ctx, id),
});

const deleteGoal = deleteById({
  name: 'delete_goal',
  what: 'goal',
  idsFrom: 'get_plan_progress or list_records',
  effects: 'Its milestones and carry-over history are deleted with it.',
  // An income goal holds its yearly amount.
  holdsMoney: async (ctx, id) => (await getGoal(ctx, id))?.kind === 'income',
  remove: removeGoal,
});

const deleteMilestone = deleteById({
  name: 'delete_milestone',
  what: 'milestone',
  idsFrom: 'get_plan_progress or list_records (the milestones of each goal)',
  effects: 'To give a step up but keep it on record, mark it "dropped" with set_milestone_status instead.',
  remove: removeMilestoneById,
});

const deleteIncomeYear = defineTool({
  name: 'delete_income_year',
  title: 'Delete the income of a year',
  description: `Deletes everything recorded for one calendar year's income: every actual and target amount. To clear one amount only, use set_income_year with that amount null. ${DELETE_RULES}`,
  scope: 'read_write',
  annotations: DELETES,
  input: z.strictObject({ year: careerYear }),
  async run({ career, money }, { year }) {
    requireMoney({ money });
    if (!(await removeIncomeYear(career, year))) throw new ToolError('not_found', `No income recorded for ${year}; get_profile_summary lists the years.`);
    return { deleted: year };
  },
});

export const DELETE_TOOLS: readonly McpTool[] = [
  deletePosition,
  deleteAchievement,
  deleteIncomeYear,
  deleteSalaryChange,
  deleteSkill,
  deleteCertification,
  deleteJournalEntry,
  deleteGoal,
  deleteMilestone,
];
