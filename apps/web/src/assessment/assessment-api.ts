/**
 * Skill assessments of the signed-in account (docs/assessments.md): written by the person's own AI over MCP, read
 * here, and their recommendations acted on (made into a roadmap goal, dismissed with a reason, marked done, reopened).
 * Every answer is read defensively: a body without the expected shape is an ApiError `malformed`, not a crash.
 */
import { ApiError, call, jsonInit } from '../api';
import { readGoal, type Goal } from '../roadmap/roadmap-types';

export const EVIDENCE_TYPES = ['position', 'achievement', 'skill', 'certification'] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];
export const POINT_TYPES = ['strength', 'gap'] as const;
export type PointType = (typeof POINT_TYPES)[number];
export const TREND_RELEVANCES = ['high', 'medium', 'low'] as const;
export type TrendRelevance = (typeof TREND_RELEVANCES)[number];
export const RECOMMENDATION_KINDS = ['learn', 'change', 'try'] as const;
export type RecommendationKind = (typeof RECOMMENDATION_KINDS)[number];
export const RECOMMENDATION_STATUSES = ['new', 'accepted', 'dismissed', 'done'] as const;
export type RecommendationStatus = (typeof RECOMMENDATION_STATUSES)[number];

/** The longest dismiss reason the server takes. */
export const DISMISS_REASON_MAX = 500;

export interface Evidence {
  readonly type: EvidenceType;
  readonly id: string;
}

export interface Domain {
  readonly name: string;
  /** 1 beginner … 5 expert. */
  readonly level: number;
  readonly judgement: string;
  readonly evidence: readonly Evidence[];
}

export interface Point {
  readonly type: PointType;
  readonly text: string;
  readonly domain: string | null;
  readonly evidence: readonly Evidence[];
}

export interface Source {
  readonly url: string;
  readonly title: string;
  /** YYYY-MM-DD. */
  readonly publishedOn: string;
}

export interface Trend {
  readonly name: string;
  readonly relevance: TrendRelevance;
  readonly note: string;
  readonly sources: readonly Source[];
}

export interface Resource {
  readonly title: string;
  readonly url: string;
}

export interface Recommendation {
  readonly id: string;
  readonly assessmentId: string;
  readonly kind: RecommendationKind;
  readonly title: string;
  readonly reason: string;
  /** 1 most important … 3. */
  readonly priority: number;
  readonly resources: readonly Resource[];
  readonly status: RecommendationStatus;
  readonly dismissReason: string | null;
  readonly goalId: string | null;
}

/** An assessment as the list sends it: enough for the history and the radar. */
export interface AssessmentHead {
  readonly id: string;
  /** ISO instant. */
  readonly createdAt: string;
  readonly model: string;
  readonly role: string;
  readonly summary: string;
  readonly domains: readonly Domain[];
}

export interface Assessment extends AssessmentHead {
  readonly points: readonly Point[];
  readonly trends: readonly Trend[];
  readonly recommendations: readonly Recommendation[];
}

export interface AcceptedRecommendation {
  readonly recommendation: Recommendation;
  readonly goal: Goal;
}

type Rec = Readonly<Record<string, unknown>>;

function malformed(what: string): never {
  throw new ApiError(0, 'malformed', { what });
}

function record(value: unknown, what: string): Rec {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return malformed(what);
  // Checked just above: a non-null, non-array object, read only through the typed reads below.
  return value as Rec;
}

function str(o: Rec, key: string): string {
  const value = o[key];
  return typeof value === 'string' ? value : malformed(key);
}

function strOrNull(o: Rec, key: string): string | null {
  const value = o[key];
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : malformed(key);
}

function intIn(o: Rec, key: string, min: number, max: number): number {
  const value = o[key];
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : malformed(key);
}

function oneOf<T extends string>(o: Rec, key: string, allowed: readonly T[]): T {
  const value = o[key];
  return allowed.find((option) => option === value) ?? malformed(key);
}

function array(o: Rec, key: string): readonly unknown[] {
  const value = o[key];
  return Array.isArray(value) ? value : malformed(key);
}

/** An optional list: absent counts as empty. */
function optionalArray(o: Rec, key: string): readonly unknown[] {
  return o[key] === undefined || o[key] === null ? [] : array(o, key);
}

function readEvidence(value: unknown): Evidence {
  const o = record(value, 'evidence');
  return { type: oneOf(o, 'type', EVIDENCE_TYPES), id: str(o, 'id') };
}

function readDomain(value: unknown): Domain {
  const o = record(value, 'domain');
  return { name: str(o, 'name'), level: intIn(o, 'level', 1, 5), judgement: str(o, 'judgement'), evidence: optionalArray(o, 'evidence').map(readEvidence) };
}

function readPoint(value: unknown): Point {
  const o = record(value, 'point');
  return { type: oneOf(o, 'type', POINT_TYPES), text: str(o, 'text'), domain: strOrNull(o, 'domain'), evidence: optionalArray(o, 'evidence').map(readEvidence) };
}

function readSource(value: unknown): Source {
  const o = record(value, 'source');
  return { url: str(o, 'url'), title: str(o, 'title'), publishedOn: str(o, 'publishedOn') };
}

function readTrend(value: unknown): Trend {
  const o = record(value, 'trend');
  return { name: str(o, 'name'), relevance: oneOf(o, 'relevance', TREND_RELEVANCES), note: str(o, 'note'), sources: array(o, 'sources').map(readSource) };
}

function readResource(value: unknown): Resource {
  const o = record(value, 'resource');
  return { title: str(o, 'title'), url: str(o, 'url') };
}

export function readRecommendation(value: unknown): Recommendation {
  const o = record(value, 'recommendation');
  return {
    id: str(o, 'id'),
    assessmentId: str(o, 'assessmentId'),
    kind: oneOf(o, 'kind', RECOMMENDATION_KINDS),
    title: str(o, 'title'),
    reason: str(o, 'reason'),
    priority: intIn(o, 'priority', 1, 3),
    resources: optionalArray(o, 'resources').map(readResource),
    status: oneOf(o, 'status', RECOMMENDATION_STATUSES),
    dismissReason: strOrNull(o, 'dismissReason'),
    goalId: strOrNull(o, 'goalId'),
  };
}

export function readAssessmentHead(value: unknown): AssessmentHead {
  const o = record(value, 'assessment');
  return {
    id: str(o, 'id'),
    createdAt: str(o, 'createdAt'),
    model: str(o, 'model'),
    role: str(o, 'role'),
    summary: str(o, 'summary'),
    domains: array(o, 'domains').map(readDomain),
  };
}

export function readAssessment(value: unknown): Assessment {
  const o = record(value, 'assessment');
  return {
    ...readAssessmentHead(o),
    points: array(o, 'points').map(readPoint),
    trends: array(o, 'trends').map(readTrend),
    recommendations: array(o, 'recommendations').map(readRecommendation),
  };
}

const itemsOf = (body: unknown): readonly unknown[] => array(record(body, 'list'), 'items');
const recommendationPath = (id: string, action: 'accept' | 'dismiss' | 'done' | 'reopen'): string => `/api/recommendations/${encodeURIComponent(id)}/${action}`;

/** Every assessment, newest first. */
export async function listAssessments(): Promise<AssessmentHead[]> {
  return itemsOf(await call('/api/assessments')).map(readAssessmentHead);
}

export async function getAssessment(id: string): Promise<Assessment> {
  return readAssessment(await call(`/api/assessments/${encodeURIComponent(id)}`));
}

/** Recommendations of every assessment, only those of `status` when given. */
export async function listRecommendations(status?: RecommendationStatus): Promise<Recommendation[]> {
  const query = status === undefined ? '' : `?${new URLSearchParams({ status }).toString()}`;
  return itemsOf(await call(`/api/recommendations${query}`)).map(readRecommendation);
}

/** "Turn into a goal": the recommendation, now accepted, and the roadmap goal made of it. 409 `already-accepted` when it has one. */
export async function acceptRecommendation(id: string): Promise<AcceptedRecommendation> {
  const o = record(await call(recommendationPath(id, 'accept'), { method: 'POST' }), 'accepted');
  return { recommendation: readRecommendation(o.recommendation), goal: readGoal(o.goal) };
}

export async function dismissRecommendation(id: string, reason: string): Promise<Recommendation> {
  return readRecommendation(await call(recommendationPath(id, 'dismiss'), jsonInit('POST', { reason })));
}

export async function markRecommendationDone(id: string): Promise<Recommendation> {
  return readRecommendation(await call(recommendationPath(id, 'done'), { method: 'POST' }));
}

export async function reopenRecommendation(id: string): Promise<Recommendation> {
  return readRecommendation(await call(recommendationPath(id, 'reopen'), { method: 'POST' }));
}
