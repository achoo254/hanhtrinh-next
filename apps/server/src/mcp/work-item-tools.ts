/**
 * Work in progress (what the person is doing now): list, add, change, finish and delete work items, and turn a finished
 * one into a project or achievement of its job; log the time spent on them; and keep the decisions, meetings and tasks
 * that need following up. Same owner-scoped repositories and zod schemas as the web's /api/work-items,
 * /api/work-time and /api/work-follow-ups routes.
 */
import { z } from 'zod';
import { WORK_ITEM_STATUSES, WorkFollowUpCreate, WorkSyncUpdate, WorkFollowUpPatch, WorkItemCreate, WorkItemPatch, WorkItemPromote, WorkTimeCreate } from '../career/schemas';
import { promoteWorkItem, workItemsRepository } from '../career/work-items-repository';
import { getWorkSyncSettings, updateWorkSyncSettings } from '../career/work-sync-settings';
import { workFollowUpsRepository, workTimeRepository } from '../career/work-tracking-repository';
import { DATE_RULES, DELETE_RULES, DELETES, defineTool, READ_ONLY, SETS, ToolError, WRITES, type McpTool } from './tool-kit';

const notFound = (): ToolError => new ToolError('not_found', 'No work item with this id for this account; list_work_items lists the ids.');
const STATUS_TEXT = 'status: "doing" (being done now, the default), "paused" (put aside for now) or "done" (finished; doneOn becomes today unless given, and is cleared when the status leaves "done").';
const POSITION_TEXT = 'positionId (optional): the job it is done in, an id from get_profile_summary; usually the current job (the one without an end date).';
const PLAN_TEXT =
  'project (optional, short: the product or project it belongs to, e.g. "OneDash"; items are grouped by it), dueOn (optional: when it should be finished; past it the item is late), ' +
  'focusOn (optional: set it to today\'s date to make the item one of today\'s focus), blocker (optional: what holds it up; null when nothing does, which unblocks it).';

const listWorkItems = defineTool({
  name: 'list_work_items',
  title: 'List what the person is working on',
  description:
    'The person\'s work items, with the ids the other work item tools take: what they are doing now ("doing"), what is put aside ("paused") and what they finished ("done", newest first). ' +
    'Use it to answer "what am I working on?". status filters to one or more of them; leave it out for doing and paused, the work on their plate. ' +
    'Each item has title, note, project, status, positionId (the job), startedOn, dueOn, focusOn, blocker, doneOn and achievementId (the project or achievement made from it, if any). Example: {"status":["done"]}.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({ status: z.array(z.enum(WORK_ITEM_STATUSES)).min(1).optional() }),
  async run({ career }, { status = ['doing', 'paused'] }) {
    const items = (await workItemsRepository.list(career)).filter((item) => status.includes(item.status));
    return { status, total: items.length, items };
  },
});

const addWorkItem = defineTool({
  name: 'add_work_item',
  title: 'Add a work item',
  description:
    'Records a piece of work the person is doing (a task, a ticket, a deliverable), so it shows in their list of work in progress. ' +
    `title (required, short), note (optional details: private, never on the CV), ${STATUS_TEXT} ${POSITION_TEXT} ${PLAN_TEXT} startedOn and doneOn (optional). ${DATE_RULES} ` +
    'Example: {"title":"Migrate billing to the new queue","project":"Billing","positionId":"…","startedOn":"2026-12-01","dueOn":"2026-12-20"}.',
  scope: 'read_write',
  annotations: WRITES,
  input: WorkItemCreate,
  async run({ career }, input) {
    return { workItem: await workItemsRepository.create(career, input) };
  },
});

const updateWorkItem = defineTool({
  name: 'update_work_item',
  title: 'Change, pause or finish a work item',
  description:
    'Changes a work item by its id (from list_work_items): title, note, project, status, positionId (null unlinks the job), startedOn, dueOn, focusOn, blocker, doneOn. Only the fields given change; null clears an optional one. ' +
    `${STATUS_TEXT} ${PLAN_TEXT} To mark it finished: {"id":"…","status":"done"}. ${DATE_RULES}`,
  scope: 'read_write',
  annotations: SETS,
  input: WorkItemPatch.extend({ id: z.uuid().describe('The work item to change.') }),
  async run({ career }, { id, ...patch }) {
    const workItem = await workItemsRepository.update(career, id, patch);
    if (!workItem) throw notFound();
    return { workItem };
  },
});

const promoteWorkItemTool = defineTool({
  name: 'promote_work_item',
  title: 'Turn a finished work item into a project or achievement',
  description:
    'Makes a project or achievement of a finished work item (status "done", with a job), in that job, dated the day it was finished; only the title goes across, the note stays private. Each item can be promoted once. ' +
    'kind: "project" or "achievement". Do it only when the person asks: it adds to the record of their career. Example: {"id":"…","kind":"project"}.',
  scope: 'read_write',
  annotations: WRITES,
  input: WorkItemPromote.extend({ id: z.uuid().describe('The finished work item.') }),
  async run({ career }, { id, ...input }) {
    const promoted = await promoteWorkItem(career, id, input);
    if (!promoted) throw notFound();
    return promoted;
  },
});

const deleteWorkItem = defineTool({
  name: 'delete_work_item',
  title: 'Delete a work item',
  description: `Deletes one work item by its id (from list_work_items). A project or achievement made from it stays. ${DELETE_RULES}`,
  scope: 'read_write',
  annotations: DELETES,
  input: z.strictObject({ id: z.uuid().describe('The work item to delete.') }),
  async run({ career }, { id }) {
    if (!(await workItemsRepository.remove(career, id))) throw notFound();
    return { deleted: id };
  },
});

const timeNotFound = (): ToolError => new ToolError('not_found', 'No time entry with this id for this account; list_work_time lists the ids.');
const followUpNotFound = (): ToolError => new ToolError('not_found', 'No follow-up with this id for this account; list_follow_ups lists the ids.');

const listWorkTime = defineTool({
  name: 'list_work_time',
  title: 'List the time spent on work items',
  description:
    'Time entries of the last year, newest first: workItemId, spentOn (the day) and minutes. Join them with list_work_items (status ["doing","paused","done"]) to say where the time went by project or job. ' +
    'from (optional, YYYY-MM-DD) keeps only entries on or after that day. Example: {"from":"2026-12-01"}.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({ from: z.iso.date().optional() }),
  async run({ career }, { from }) {
    const entries = (await workTimeRepository.list(career)).filter((entry) => from === undefined || entry.spentOn >= from);
    return { total: entries.length, minutes: entries.reduce((sum, entry) => sum + entry.minutes, 0), entries };
  },
});

const logWorkTime = defineTool({
  name: 'log_work_time',
  title: 'Log time spent on a work item',
  description:
    'Records time spent on a work item (id from list_work_items) on a day. workItemId, spentOn (YYYY-MM-DD, usually today) and minutes (1 to 1440), all required. ' +
    'Log what the person says they spent, or the length of a working session you took part in; never guess hours that were not worked. Example: {"workItemId":"…","spentOn":"2026-12-11","minutes":90}.',
  scope: 'read_write',
  annotations: WRITES,
  input: WorkTimeCreate,
  async run({ career }, input) {
    return { entry: await workTimeRepository.create(career, input) };
  },
});

const deleteWorkTime = defineTool({
  name: 'delete_work_time',
  title: 'Delete a time entry',
  description: `Deletes one time entry by its id (from list_work_time). ${DELETE_RULES}`,
  scope: 'read_write',
  annotations: DELETES,
  input: z.strictObject({ id: z.uuid().describe('The time entry to delete.') }),
  async run({ career }, { id }) {
    if (!(await workTimeRepository.remove(career, id))) throw timeNotFound();
    return { deleted: id };
  },
});

const FOLLOW_UP_TEXT =
  'kind: "decision" (a decision taken), "meeting" (a meeting held) or "task" (something to chase). title (short), note (optional details, private), workItemId (optional: the work item it belongs to), ' +
  'happenedOn (when it was decided, met or noted), dueOn (optional: when it must be followed up), doneOn (set when followed up; null reopens it).';

const listFollowUps = defineTool({
  name: 'list_follow_ups',
  title: 'List decisions, meetings and tasks to follow up',
  description:
    'The person\'s follow-ups, open ones first (soonest due first), with the ids the other follow-up tools take. Use it to answer "what do I need to follow up?". ' +
    `open (optional, default true): false lists the closed ones too. ${FOLLOW_UP_TEXT}`,
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({ open: z.boolean().optional() }),
  async run({ career }, { open = true }) {
    const items = (await workFollowUpsRepository.list(career)).filter((item) => !open || item.doneOn === null);
    return { total: items.length, items };
  },
});

const addFollowUp = defineTool({
  name: 'add_follow_up',
  title: 'Add a decision, meeting or task to follow up',
  description: `Records something that needs following up. kind, title and happenedOn are required. ${FOLLOW_UP_TEXT} ${DATE_RULES} Example: {"kind":"meeting","title":"Review MKT process with CMO","happenedOn":"2026-12-09","dueOn":"2026-12-16"}.`,
  scope: 'read_write',
  annotations: WRITES,
  input: WorkFollowUpCreate,
  async run({ career }, input) {
    return { followUp: await workFollowUpsRepository.create(career, input) };
  },
});

const updateFollowUp = defineTool({
  name: 'update_follow_up',
  title: 'Change or close a follow-up',
  description: `Changes a follow-up by its id (from list_follow_ups); only the fields given change. To close it: {"id":"…","doneOn":"<today>"}. ${FOLLOW_UP_TEXT} ${DATE_RULES}`,
  scope: 'read_write',
  annotations: SETS,
  input: WorkFollowUpPatch.extend({ id: z.uuid().describe('The follow-up to change.') }),
  async run({ career }, { id, ...patch }) {
    const followUp = await workFollowUpsRepository.update(career, id, patch);
    if (!followUp) throw followUpNotFound();
    return { followUp };
  },
});

const deleteFollowUp = defineTool({
  name: 'delete_follow_up',
  title: 'Delete a follow-up',
  description: `Deletes one follow-up by its id (from list_follow_ups); to close it instead, set doneOn with update_follow_up. ${DELETE_RULES}`,
  scope: 'read_write',
  annotations: DELETES,
  input: z.strictObject({ id: z.uuid().describe('The follow-up to delete.') }),
  async run({ career }, { id }) {
    if (!(await workFollowUpsRepository.remove(career, id))) throw followUpNotFound();
    return { deleted: id };
  },
});

const SYNC_TEXT =
  'idleGapMinutes: a pause longer than this is not counted as work; settledAfterMinutes: a session is logged once quiet this long (or the day is over); ' +
  'scanDays: transcripts of this many last days are read; minLogMinutes: a share under this waits until it grows; ' +
  'skipFolders: folder fragments (e.g. "/personal-projects") whose sessions are never counted.';

const getWorkSyncSettingsTool = defineTool({
  name: 'get_work_sync_settings',
  title: 'How time is logged from Claude Code',
  description:
    'The settings the Claude Code work sync script uses to log the time of sessions that touched a work item: settings (what is used), defaults, limits (lowest and highest value of each number) and skipFolders (how many fragments, how long each). ' +
    SYNC_TEXT,
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({}),
  async run({ career }) {
    return { ...(await getWorkSyncSettings(career)) };
  },
});

const setWorkSyncSettingsTool = defineTool({
  name: 'set_work_sync_settings',
  title: 'Change how time is logged from Claude Code',
  description:
    `Changes the settings of the Claude Code work sync script, only when the person asks to. ${SYNC_TEXT} ` +
    'Each number is a whole number within the limits get_work_sync_settings gives; skipFolders is the whole new list (null or [] empties it); null puts a setting back to its default; a setting left out stays. Example: {"idleGapMinutes":15,"scanDays":null,"skipFolders":["/personal-projects"]}.',
  scope: 'read_write',
  annotations: SETS,
  input: WorkSyncUpdate,
  async run({ career }, patch) {
    return { ...(await updateWorkSyncSettings(career, patch)) };
  },
});

export const WORK_ITEM_TOOLS: readonly McpTool[] = [
  listWorkItems,
  addWorkItem,
  updateWorkItem,
  promoteWorkItemTool,
  deleteWorkItem,
  listWorkTime,
  logWorkTime,
  deleteWorkTime,
  listFollowUps,
  addFollowUp,
  updateFollowUp,
  deleteFollowUp,
  getWorkSyncSettingsTool,
  setWorkSyncSettingsTool,
];
