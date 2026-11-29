/**
 * Skill assessments and their recommendations, scoped to one account like the career repositories. Saving checks
 * that every piece of evidence names a record of this account (an AI cannot cite what is not there). Accepting a
 * recommendation makes a roadmap goal through the goals repository, so its progress is worked out as for any goal.
 */
import { assessments, certifications, positionAchievements, positions, recommendations, skills } from '@hanhtrinh/db';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { CareerContext } from '../career/career-context';
import { saigonToday } from '../career/goal-progress';
import { createMilestone } from '../career/goals-milestones-repository';
import { createGoal, getGoal, type Goal } from '../career/goals-repository';
import { GoalCreate } from '../career/goals-schemas';
import { HttpError } from '../http-error';
import {
  AssessmentInput,
  GoalSuggestion,
  type DomainItem,
  type GoalSuggestionItem,
  type PointItem,
  type RecommendationKind,
  type RecommendationStatus,
  type TrendItem,
} from './assessment-schemas';

/** Assessments one account keeps: a few a year for decades. */
export const ASSESSMENT_CAP = 200;

export interface Recommendation {
  readonly id: string;
  readonly assessmentId: string;
  readonly kind: RecommendationKind;
  readonly title: string;
  readonly reason: string;
  readonly priority: number;
  readonly resources: readonly { readonly title: string; readonly url: string }[];
  readonly goalSuggestion: GoalSuggestionItem | null;
  readonly status: RecommendationStatus;
  readonly dismissReason: string | null;
  readonly goalId: string | null;
  readonly updatedAt: Date;
}

export interface AssessmentHead {
  readonly id: string;
  readonly createdAt: Date;
  readonly model: string;
  readonly role: string;
  readonly summary: string;
  /** For the radar: each domain's name and level. */
  readonly domains: readonly DomainItem[];
}

export interface Assessment extends AssessmentHead {
  readonly points: readonly PointItem[];
  readonly trends: readonly TrendItem[];
  readonly recommendations: readonly Recommendation[];
}

type RecommendationRow = typeof recommendations.$inferSelect;
type AssessmentRow = typeof assessments.$inferSelect;

/** JSON written by `saveAssessment` only, after the zod check; read back as written. */
const asArray = <T>(value: unknown): readonly T[] => (Array.isArray(value) ? (value as T[]) : []);

function asRecommendation(row: RecommendationRow): Recommendation {
  const suggestion = GoalSuggestion.safeParse(row.goalSuggestion);
  return {
    id: row.id,
    assessmentId: row.assessmentId,
    kind: row.kind as RecommendationKind,
    title: row.title,
    reason: row.reason,
    priority: row.priority,
    resources: asArray(row.resources),
    goalSuggestion: suggestion.success ? suggestion.data : null,
    status: row.status as RecommendationStatus,
    dismissReason: row.dismissReason,
    goalId: row.goalId,
    updatedAt: row.updatedAt,
  };
}

function asHead(row: AssessmentRow): AssessmentHead {
  return { id: row.id, createdAt: row.createdAt, model: row.model, role: row.role, summary: row.summary, domains: asArray(row.domains) };
}

/** Evidence ids that name no record of this account, as `type:id`. */
async function unknownEvidence(ctx: CareerContext, input: AssessmentInput): Promise<string[]> {
  const cited = [...input.domains.flatMap((d) => d.evidence), ...input.points.flatMap((p) => p.evidence ?? [])];
  if (cited.length === 0) return [];
  const idsOf = (type: string): string[] => [...new Set(cited.filter((e) => e.type === type).map((e) => e.id))];
  const own = async (table: typeof positions | typeof positionAchievements | typeof skills | typeof certifications, ids: string[]): Promise<Set<string>> => {
    if (ids.length === 0) return new Set();
    const rows = await ctx.db.select({ id: table.id }).from(table).where(and(eq(table.accountId, ctx.accountId), inArray(table.id, ids)));
    return new Set(rows.map((r) => r.id));
  };
  const found = {
    position: await own(positions, idsOf('position')),
    achievement: await own(positionAchievements, idsOf('achievement')),
    skill: await own(skills, idsOf('skill')),
    certification: await own(certifications, idsOf('certification')),
  };
  return [...new Set(cited.filter((e) => !found[e.type].has(e.id)).map((e) => `${e.type}:${e.id}`))];
}

/** Saves an assessment and its recommendations; 400 `unknown-evidence` (with `ids`) when it cites records that are not this account's. */
export async function saveAssessment(ctx: CareerContext, input: AssessmentInput, now: Date = new Date()): Promise<Assessment> {
  const unknown = await unknownEvidence(ctx, input);
  if (unknown.length > 0) throw new HttpError(400, 'unknown-evidence', { ids: unknown.slice(0, 20).join(', ') });
  const [row] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(assessments).where(eq(assessments.accountId, ctx.accountId));
  if ((row?.n ?? 0) >= ASSESSMENT_CAP) throw new HttpError(409, 'too-many-records', { limit: ASSESSMENT_CAP });
  const id = await ctx.db.transaction(async (tx) => {
    const [saved] = await tx
      .insert(assessments)
      .values({ accountId: ctx.accountId, model: input.model, role: input.role, summary: input.summary, domains: input.domains, points: input.points, trends: input.trends, createdAt: now })
      .returning({ id: assessments.id });
    if (!saved) throw new Error('assessment insert returned no row');
    await tx.insert(recommendations).values(
      input.recommendations.map((r) => ({
        accountId: ctx.accountId,
        assessmentId: saved.id,
        kind: r.kind,
        title: r.title,
        reason: r.reason,
        priority: r.priority,
        resources: r.resources,
        goalSuggestion: r.goal ?? null,
        status: 'new',
        updatedAt: now,
      })),
    );
    return saved.id;
  });
  const saved = await getAssessment(ctx, id);
  if (!saved) throw new Error('assessment vanished after save');
  return saved;
}

/** Every assessment, newest first, with its domains (for the radar and the history). */
export async function listAssessments(ctx: CareerContext): Promise<AssessmentHead[]> {
  const rows = await ctx.db.select().from(assessments).where(eq(assessments.accountId, ctx.accountId)).orderBy(desc(assessments.createdAt));
  return rows.map(asHead);
}

export async function getAssessment(ctx: CareerContext, id: string): Promise<Assessment | null> {
  const [row] = await ctx.db.select().from(assessments).where(and(eq(assessments.accountId, ctx.accountId), eq(assessments.id, id)));
  if (!row) return null;
  const recs = await ctx.db
    .select()
    .from(recommendations)
    .where(and(eq(recommendations.accountId, ctx.accountId), eq(recommendations.assessmentId, id)))
    .orderBy(recommendations.priority, recommendations.title);
  return { ...asHead(row), points: asArray(row.points), trends: asArray(row.trends), recommendations: recs.map(asRecommendation) };
}

/** Recommendations of every assessment, optionally of one status, newest assessment first. */
export async function listRecommendations(ctx: CareerContext, status?: RecommendationStatus): Promise<Recommendation[]> {
  const rows = await ctx.db
    .select({ rec: recommendations })
    .from(recommendations)
    .innerJoin(assessments, and(eq(assessments.accountId, recommendations.accountId), eq(assessments.id, recommendations.assessmentId)))
    .where(and(eq(recommendations.accountId, ctx.accountId), status ? eq(recommendations.status, status) : undefined))
    .orderBy(desc(assessments.createdAt), recommendations.priority);
  return rows.map((r) => asRecommendation(r.rec));
}

async function ownRecommendation(ctx: CareerContext, id: string): Promise<Recommendation | null> {
  const [row] = await ctx.db.select().from(recommendations).where(and(eq(recommendations.accountId, ctx.accountId), eq(recommendations.id, id)));
  return row ? asRecommendation(row) : null;
}

async function setStatus(ctx: CareerContext, id: string, set: Partial<Pick<RecommendationRow, 'status' | 'dismissReason' | 'goalId'>>, now: Date): Promise<Recommendation | null> {
  const [row] = await ctx.db
    .update(recommendations)
    .set({ ...set, updatedAt: now })
    .where(and(eq(recommendations.accountId, ctx.accountId), eq(recommendations.id, id)))
    .returning();
  return row ? asRecommendation(row) : null;
}

/** The goal a recommendation becomes: a skill goal when the AI named a skill and level, otherwise one measured by its milestones. */
export function goalFromRecommendation(rec: Recommendation, today: string): GoalCreate {
  const suggestion = rec.goalSuggestion;
  const thisYear = Number(today.slice(0, 4));
  const targetYear = Math.max(suggestion?.targetYear ?? thisYear, thisYear);
  const common = { horizon: 1 as const, targetYear, title: rec.title, description: rec.reason };
  if (suggestion?.skillName && suggestion.skillLevel !== undefined) {
    return GoalCreate.parse({ ...common, kind: 'skill', skillName: suggestion.skillName, skillLevel: suggestion.skillLevel });
  }
  return GoalCreate.parse({ ...common, kind: 'other' });
}

/**
 * "Turn into a goal": makes the goal (with the suggested milestones still ahead) and marks the recommendation
 * accepted. Null when it is not this account's; 409 `already-accepted` when it already has a live goal.
 */
export async function acceptRecommendation(ctx: CareerContext, id: string, now: Date = new Date()): Promise<{ recommendation: Recommendation; goal: Goal } | null> {
  const rec = await ownRecommendation(ctx, id);
  if (!rec) return null;
  if (rec.goalId && (await getGoal(ctx, rec.goalId, now))) throw new HttpError(409, 'already-accepted');
  const today = saigonToday(now);
  const goal = await createGoal(ctx, goalFromRecommendation(rec, today), now);
  for (const milestone of rec.goalSuggestion?.milestones ?? []) {
    if (milestone.dueOn >= today) await createMilestone(ctx, goal.id, milestone);
  }
  const recommendation = await setStatus(ctx, id, { status: 'accepted', goalId: goal.id, dismissReason: null }, now);
  const withMilestones = await getGoal(ctx, goal.id, now);
  if (!recommendation || !withMilestones) throw new Error('recommendation or goal vanished');
  return { recommendation, goal: withMilestones };
}

export async function dismissRecommendation(ctx: CareerContext, id: string, reason: string, now: Date = new Date()): Promise<Recommendation | null> {
  return setStatus(ctx, id, { status: 'dismissed', dismissReason: reason }, now);
}

export async function markRecommendationDone(ctx: CareerContext, id: string, now: Date = new Date()): Promise<Recommendation | null> {
  return setStatus(ctx, id, { status: 'done' }, now);
}

/** Back to `new` (undo a dismiss or a done). */
export async function reopenRecommendation(ctx: CareerContext, id: string, now: Date = new Date()): Promise<Recommendation | null> {
  return setStatus(ctx, id, { status: 'new', dismissReason: null }, now);
}
