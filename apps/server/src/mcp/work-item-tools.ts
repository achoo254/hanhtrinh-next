/**
 * Work in progress (what the person is doing now): list, add, change, finish and delete work items, and turn a finished
 * one into a project or achievement of its job. Same owner-scoped repository and zod schemas as the web's
 * /api/work-items routes.
 */
import { z } from 'zod';
import { WORK_ITEM_STATUSES, WorkItemCreate, WorkItemPatch, WorkItemPromote } from '../career/schemas';
import { promoteWorkItem, workItemsRepository } from '../career/work-items-repository';
import { DATE_RULES, DELETE_RULES, DELETES, defineTool, READ_ONLY, SETS, ToolError, WRITES, type McpTool } from './tool-kit';

const notFound = (): ToolError => new ToolError('not_found', 'No work item with this id for this account; list_work_items lists the ids.');
const STATUS_TEXT = 'status: "doing" (being done now, the default), "paused" (put aside for now) or "done" (finished; doneOn becomes today unless given, and is cleared when the status leaves "done").';
const POSITION_TEXT = 'positionId (optional): the job it is done in, an id from get_profile_summary; usually the current job (the one without an end date).';

const listWorkItems = defineTool({
  name: 'list_work_items',
  title: 'List what the person is working on',
  description:
    'The person\'s work items, with the ids the other work item tools take: what they are doing now ("doing"), what is put aside ("paused") and what they finished ("done", newest first). ' +
    'Use it to answer "what am I working on?". status filters to one or more of them; leave it out for doing and paused, the work on their plate. ' +
    'Each item has title, note, status, positionId (the job), startedOn, doneOn and achievementId (the project or achievement made from it, if any). Example: {"status":["done"]}.',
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
    `title (required, short), note (optional details: private, never on the CV), ${STATUS_TEXT} ${POSITION_TEXT} startedOn and doneOn (optional). ${DATE_RULES} ` +
    'Example: {"title":"Migrate billing to the new queue","positionId":"…","startedOn":"2026-12-01"}.',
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
    'Changes a work item by its id (from list_work_items): title, note, status, positionId (null unlinks the job), startedOn, doneOn. Only the fields given change; null clears note, startedOn or doneOn. ' +
    `${STATUS_TEXT} To mark it finished: {"id":"…","status":"done"}. ${DATE_RULES}`,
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

export const WORK_ITEM_TOOLS: readonly McpTool[] = [listWorkItems, addWorkItem, updateWorkItem, promoteWorkItemTool, deleteWorkItem];
