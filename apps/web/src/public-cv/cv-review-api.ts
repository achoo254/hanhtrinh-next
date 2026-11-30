/** The review of the public CV (apps/server/src/public/cv-review-routes.ts), read defensively. */
import { call, jsonInit } from '../api';
import { readPublicCv, type PublicCv } from '../career/public-cv-types';
import { bool, malformed, oneOf, record, str, strOrNull } from '../career/read-json';

export const CV_RULES = ['size', 'address', 'secret', 'banned', 'technology', 'architecture', 'figure', 'internal'] as const;
export const CV_FIELDS = ['slug', 'displayName', 'headline', 'bio', 'company', 'title', 'description', 'name', 'issuer'] as const;
export const CV_LOCALES = ['vi', 'en', 'zh-CN'] as const;

export interface CvFinding {
  readonly id: string;
  readonly level: 'block' | 'confirm';
  readonly rule: (typeof CV_RULES)[number];
  /** The item the text belongs to; null for the profile itself. */
  readonly item: string | null;
  /** Null when it is about the CV as a whole. */
  readonly field: (typeof CV_FIELDS)[number] | null;
  readonly locale: (typeof CV_LOCALES)[number];
  readonly matches: readonly string[];
}

export interface CvReview {
  readonly cv: PublicCv;
  /** Names the draft shown, so only that one can be approved. */
  readonly version: string;
  readonly findings: readonly CvFinding[];
  readonly bannedTerms: readonly string[];
  readonly approved: boolean;
  readonly upToDate: boolean;
  /** The page's switch; `live` is whether anyone can open it now. */
  readonly cvPublic: boolean;
  readonly live: boolean;
}

const listOf = <T>(value: unknown, what: string, read: (item: unknown) => T): T[] => (Array.isArray(value) ? value.map(read) : malformed(what));
const text = (value: unknown): string => (typeof value === 'string' ? value : malformed('text'));

function readFinding(value: unknown): CvFinding {
  const o = record(value, 'cv finding');
  return {
    id: str(o, 'id'),
    level: oneOf(o, 'level', ['block', 'confirm']),
    rule: oneOf(o, 'rule', CV_RULES),
    item: strOrNull(o, 'item'),
    field: o.field === null ? null : oneOf(o, 'field', CV_FIELDS),
    locale: oneOf(o, 'locale', CV_LOCALES),
    matches: listOf(o.matches, 'matches', text),
  };
}

function readReview(value: unknown): CvReview {
  const o = record(value, 'cv review');
  return {
    cv: readPublicCv(o.cv, '/api/art/files/'),
    version: str(o, 'version'),
    findings: listOf(o.findings, 'findings', readFinding),
    bannedTerms: listOf(o.bannedTerms, 'banned terms', text),
    approved: bool(o, 'approved'),
    upToDate: bool(o, 'upToDate'),
    cvPublic: bool(o, 'cvPublic'),
    live: bool(o, 'live'),
  };
}

export const getCvReview = async (): Promise<CvReview> => readReview(await call('/api/cv-review'));
export const saveBannedTerms = async (bannedTerms: readonly string[]): Promise<CvReview> => readReview(await call('/api/cv-review/banned-terms', jsonInit('PUT', { bannedTerms })));
/** Approves the draft named by `version`, with the ids of the findings the owner confirmed. */
export const approveCv = async (version: string, confirmed: readonly string[]): Promise<CvReview> =>
  readReview(await call('/api/cv-review/approve', jsonInit('POST', { version, confirmed })));
