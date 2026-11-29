/**
 * Past skill assessments and what the person does with their recommendations, as on the web page "Năng lực": read the
 * assessments and the recommendations, turn a recommendation into a roadmap goal, dismiss it with a reason, mark it
 * done, or reopen it. Same owner-scoped repository and schemas as /api/assessments and /api/recommendations.
 */
import { z } from 'zod';
import {
  acceptRecommendation,
  dismissRecommendation,
  getAssessment,
  listAssessments,
  listRecommendations,
  markRecommendationDone,
  reopenRecommendation,
} from '../assessments/assessment-repository';
import { DismissInput, RECOMMENDATION_STATUSES } from '../assessments/assessment-schemas';
import { HttpError } from '../http-error';
import { defineTool, READ_ONLY, SETS, ToolError, WRITES, type McpTool } from './tool-kit';

const recordId = z.uuid();
const noRecommendation = (): ToolError => new ToolError('not_found', 'No recommendation with this id for this account; list_recommendations lists them.');

const listAssessmentsTool = defineTool({
  name: 'list_assessments',
  title: 'List the skill assessments',
  description: 'Every skill assessment saved for the person, newest first: id, date, model, role, summary and the domains with their levels. get_assessment reads one in full.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({}),
  async run({ career }) {
    return { items: await listAssessments(career) };
  },
});

const getAssessmentTool = defineTool({
  name: 'get_assessment',
  title: 'Read a skill assessment',
  description: 'One skill assessment in full by its id (from list_assessments): domains, strengths and gaps, trends with their sources, and its recommendations with their status.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({ id: recordId }),
  async run({ career }, { id }) {
    const assessment = await getAssessment(career, id);
    if (!assessment) throw new ToolError('not_found', 'No assessment with this id for this account; list_assessments lists them.');
    return { assessment };
  },
});

const listRecommendationsTool = defineTool({
  name: 'list_recommendations',
  title: 'List the growth recommendations',
  description:
    'The recommendations of every assessment, newest assessment first, with their ids and status: "new", "accepted" (made into a goal, goalId), "dismissed" (with the person\'s reason), "done". ' +
    'status filters to one of them.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({ status: z.enum(RECOMMENDATION_STATUSES).optional() }),
  async run({ career }, { status }) {
    return { items: await listRecommendations(career, status) };
  },
});

const acceptRecommendationTool = defineTool({
  name: 'accept_recommendation',
  title: 'Turn a recommendation into a goal',
  description:
    'Makes a roadmap goal of a recommendation, as the web button "make it a goal" does: a skill goal when it suggested a skill and level, otherwise a goal measured by its milestones (the suggested ones still ahead are added). ' +
    'The recommendation becomes "accepted". Refused with already_accepted while the goal made from it still exists.',
  scope: 'read_write',
  annotations: WRITES,
  input: z.strictObject({ id: recordId.describe('The recommendation (from list_recommendations).') }),
  async run({ career }, { id }) {
    try {
      const accepted = await acceptRecommendation(career, id);
      if (!accepted) throw noRecommendation();
      return accepted;
    } catch (error) {
      if (error instanceof HttpError && error.code === 'already-accepted') {
        throw new ToolError('already_accepted', 'This recommendation is already a goal; get_plan_progress or list_records (kind "goals") shows it.');
      }
      throw error;
    }
  },
});

const dismissRecommendationTool = defineTool({
  name: 'dismiss_recommendation',
  title: 'Dismiss a recommendation',
  description:
    'Sets a recommendation aside with the person\'s reason (required, in their words): later assessments read it and do not suggest the same again. ' +
    'Example: {"id":"…","reason":"Mình không định làm quản lý"}.',
  scope: 'read_write',
  annotations: SETS,
  input: DismissInput.extend({ id: recordId.describe('The recommendation (from list_recommendations).') }),
  async run({ career }, { id, reason }) {
    const recommendation = await dismissRecommendation(career, id, reason);
    if (!recommendation) throw noRecommendation();
    return { recommendation };
  },
});

const setRecommendationStatus = defineTool({
  name: 'set_recommendation_status',
  title: 'Mark a recommendation done or reopen it',
  description: 'Marks a recommendation "done" (the person did it), or back to "new" (undoes a dismiss or a done; the dismiss reason is cleared).',
  scope: 'read_write',
  annotations: SETS,
  input: z.strictObject({ id: recordId.describe('The recommendation (from list_recommendations).'), status: z.enum(['done', 'new']) }),
  async run({ career }, { id, status }) {
    const recommendation = status === 'done' ? await markRecommendationDone(career, id) : await reopenRecommendation(career, id);
    if (!recommendation) throw noRecommendation();
    return { recommendation };
  },
});

export const RECOMMENDATION_TOOLS: readonly McpTool[] = [
  listAssessmentsTool,
  getAssessmentTool,
  listRecommendationsTool,
  acceptRecommendationTool,
  dismissRecommendationTool,
  setRecommendationStatus,
];
