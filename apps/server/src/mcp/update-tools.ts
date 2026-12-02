/**
 * The change tools for records the add_* tools write (scope `read_write`): a salary change, a project or achievement,
 * a certification, a journal entry. Each takes the patch schema of the web's PATCH route (career/schemas.ts) and calls
 * the same owner-scoped repository: only the fields given change, `null` clears an optional one.
 */
import { z } from 'zod';
import { salaryChangesRepository } from '../career/income-repository';
import { changeAchievement } from '../career/positions-repository';
import { certificationsRepository, journalRepository } from '../career/records-repository';
import { AchievementPatch, CertificationPatch, JournalPatch, SalaryChangePatch } from '../career/schemas';
import { requireMoney } from './money-access';
import { CV_ITEM_RULES, DATE_RULES, defineTool, MONEY_RULES, SETS, ToolError, translationRules, type McpTool } from './tool-kit';

const recordId = z.uuid();
const notFound = (what: string, idsFrom: string): ToolError => new ToolError('not_found', `No ${what} with this id for this account; ${idsFrom} lists the ids.`);
const ASK_FIRST = 'It overwrites what was recorded: when the person did not ask for this exact change, confirm it with them first.';

const updateSalaryChange = defineTool({
  name: 'update_salary_change',
  title: 'Change a salary change',
  description:
    'Changes a recorded change of monthly salary by its id (from get_profile_summary salarySteps or list_records): effectiveOn, monthlySalary, reason ("joined", "raise", "promotion", "other"), note, positionId (null unlinks the job), estimated. ' +
    `Only the fields given change. ${MONEY_RULES} ${DATE_RULES} ${ASK_FIRST} Example: {"id":"…","monthlySalary":38000000,"estimated":false}.`,
  scope: 'read_write',
  annotations: SETS,
  input: SalaryChangePatch.extend({ id: recordId.describe('The salary change to change.') }),
  async run({ career, money }, { id, ...patch }) {
    requireMoney({ money });
    const salaryChange = await salaryChangesRepository.update(career, id, patch);
    if (!salaryChange) throw notFound('salary change', 'get_profile_summary (salarySteps)');
    return { salaryChange };
  },
});

const updateAchievement = defineTool({
  name: 'update_achievement',
  title: 'Change or move a project or achievement',
  description:
    'Changes a project or achievement by its id (from get_profile_summary, the achievements of each job): kind ("project" or "achievement"), title, description, achievedOn. ' +
    'positionId moves it to another of the person\'s jobs (when it was filed under the wrong one). ' +
    `Only the fields given change; null clears description or achievedOn. ${DATE_RULES} ${translationRules('title and description')} ${CV_ITEM_RULES} ${ASK_FIRST} ` +
    'Example: {"id":"…","positionId":"…","achievedOn":"2021-06-01"}; adding the English description only: {"id":"…","translations":{"en":{"description":"Moved 2 million users with no downtime."}}}.',
  scope: 'read_write',
  annotations: SETS,
  input: AchievementPatch.extend({
    id: recordId.describe('The project or achievement to change.'),
    positionId: recordId.optional().describe('Move it to this job (an id from get_profile_summary).'),
  }),
  async run({ career }, { id, positionId, ...patch }) {
    const achievement = await changeAchievement(career, id, patch, positionId);
    if (!achievement) throw notFound('project or achievement', 'get_profile_summary');
    return { achievement };
  },
});

const updateCertification = defineTool({
  name: 'update_certification',
  title: 'Change a certification',
  description:
    `Changes a certification by its id (from list_records): name, issuer, issuedOn, translations. Only the fields given change; null clears issuer or issuedOn. ${DATE_RULES} ${translationRules('name and issuer')} ${ASK_FIRST} ` +
    'Example: {"id":"…","translations":{"zh-CN":{"name":"AWS 解决方案架构师","issuer":null}}}.',
  scope: 'read_write',
  annotations: SETS,
  input: CertificationPatch.extend({ id: recordId.describe('The certification to change.') }),
  async run({ career }, { id, ...patch }) {
    const certification = await certificationsRepository.update(career, id, patch);
    if (!certification) throw notFound('certification', 'list_records');
    return { certification };
  },
});

const updateJournalEntry = defineTool({
  name: 'update_journal_entry',
  title: 'Change a journal entry',
  description:
    'Changes a journal entry by its id (from list_records or search_history): happenedOn, content, tags (the whole list: it replaces the tags recorded), showOnTimeline (false keeps a reference note in the journal and off the timeline). ' +
    `Only the fields given change. ${DATE_RULES} ${ASK_FIRST}`,
  scope: 'read_write',
  annotations: SETS,
  input: JournalPatch.extend({ id: recordId.describe('The journal entry to change.') }),
  async run({ career }, { id, ...patch }) {
    const journalEntry = await journalRepository.update(career, id, patch);
    if (!journalEntry) throw notFound('journal entry', 'list_records');
    return { journalEntry };
  },
});

export const UPDATE_TOOLS: readonly McpTool[] = [updateSalaryChange, updateAchievement, updateCertification, updateJournalEntry];
