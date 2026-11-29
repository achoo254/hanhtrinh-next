/**
 * The shape of a skill assessment the person's own AI saves (MCP `save_assessment`), and of what the web may do with
 * a recommendation. Checked here at the boundary; the JSON columns of `assessments` only ever hold what passed.
 * Every trend needs at least one source with its date, so a recommendation can always be traced to something real.
 */
import { RECOMMENDATION_KINDS, RECOMMENDATION_STATUSES, SKILL_LEVEL_MAX, SKILL_LEVEL_MIN } from '@hanhtrinh/db';
import { z } from 'zod';
import { careerYear, isoDate } from '../career/schemas';

export { RECOMMENDATION_KINDS, RECOMMENDATION_STATUSES };
export type RecommendationKind = (typeof RECOMMENDATION_KINDS)[number];
export type RecommendationStatus = (typeof RECOMMENDATION_STATUSES)[number];

const text = (max: number) => z.string().trim().min(1).max(max);
const level = z.number().int().min(SKILL_LEVEL_MIN).max(SKILL_LEVEL_MAX);
const httpUrl = z.url({ protocol: /^https?$/ }).max(2000);

export const EVIDENCE_TYPES = ['position', 'achievement', 'skill', 'certification'] as const;
export const Evidence = z.strictObject({ type: z.enum(EVIDENCE_TYPES), id: z.uuid() });

export const Domain = z.strictObject({
  name: text(80).describe('An area of expertise, e.g. "Backend", "Hạ tầng", "Lãnh đạo nhóm".'),
  level: level.describe('1 beginner … 5 expert, judged from the evidence.'),
  judgement: text(1000),
  evidence: z.array(Evidence).max(12).describe('Records of this account that support the level (ids from get_assessment_context).'),
});

export const Point = z.strictObject({
  type: z.enum(['strength', 'gap']),
  text: text(500),
  domain: text(80).optional().describe('The domain it belongs to, by name.'),
  evidence: z.array(Evidence).max(6).optional(),
});

export const Source = z.strictObject({
  url: httpUrl,
  title: text(300),
  publishedOn: isoDate.describe('Publication or last update date of the source (YYYY-MM-DD).'),
});

export const Trend = z.strictObject({
  name: text(200),
  relevance: z.enum(['high', 'medium', 'low']).describe('How much it matters for this person.'),
  note: text(1000),
  sources: z.array(Source).min(1).max(5).describe('Required: where the trend comes from, with dates. A trend without a source is refused.'),
});

export const GoalSuggestion = z.strictObject({
  targetYear: careerYear,
  skillName: text(100).optional().describe('With skillLevel: the goal is reaching that level of that skill (progress measured from the skills recorded).'),
  skillLevel: level.optional(),
  milestones: z.array(z.strictObject({ title: text(200), dueOn: isoDate })).max(6).default([]),
});

export const RecommendationInput = z.strictObject({
  kind: z.enum(RECOMMENDATION_KINDS).describe('"learn" a skill, "change" something in how they work or where, "try" something new.'),
  title: text(200),
  reason: text(1000).describe('Why, naming the trend or gap it answers.'),
  priority: z.number().int().min(1).max(3).describe('1 most important.'),
  resources: z.array(z.strictObject({ title: text(200), url: httpUrl })).max(5).default([]),
  goal: GoalSuggestion.optional().describe('The goal the person may make of it with one click.'),
});

export const AssessmentInput = z.strictObject({
  model: text(100).describe('Your model name, e.g. "Claude Opus".'),
  role: text(120).describe('The field or role assessed, e.g. "Backend engineer".'),
  summary: text(3000).describe('Overall judgement, frank and backed by the data; compare with the previous assessment when there is one.'),
  domains: z.array(Domain).min(1).max(12),
  points: z.array(Point).min(1).max(20),
  trends: z.array(Trend).min(1).max(10),
  recommendations: z.array(RecommendationInput).min(1).max(7),
});
export type AssessmentInput = z.infer<typeof AssessmentInput>;
export type DomainItem = z.infer<typeof Domain>;
export type PointItem = z.infer<typeof Point>;
export type TrendItem = z.infer<typeof Trend>;
export type GoalSuggestionItem = z.infer<typeof GoalSuggestion>;

export const DismissInput = z.strictObject({ reason: text(500) });
