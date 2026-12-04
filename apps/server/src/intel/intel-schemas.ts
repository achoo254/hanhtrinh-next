/**
 * What the owner's machine sends and the server keeps (docs/intel.md). The machine already weighed each piece of news
 * with an AI; the server checks the shape and the thresholds again and decides the band itself, so a machine cannot
 * make an unverified or merely interesting item "hot".
 */
import { INTEL_CATEGORIES, INTEL_TRUSTS } from '@hanhtrinh/db';
import { z } from 'zod';

/** At or above this score a piece of news is worth the daily digest; below it, nothing is kept. */
export const INTEL_DIGEST_MIN = 0.6;
/** At or above this score, from an owner-related and sourced item, a piece of news is hot. */
export const INTEL_HOT_MIN = 0.9;
/** Most items one call may carry. */
export const INTEL_BATCH_MAX = 20;

export const IntelItemInput = z.strictObject({
  key: z.string().min(8).max(64),
  category: z.enum(INTEL_CATEGORIES),
  trust: z.enum(INTEL_TRUSTS),
  score: z.number().min(0).max(1),
  text: z.string().min(1).max(1500),
  cves: z.array(z.string().max(32)).max(10).default([]),
  entities: z.array(z.string().max(60)).max(20).default([]),
  linkHosts: z.array(z.string().max(100)).max(10).default([]),
  chatCount: z.number().int().min(1).max(100).default(1),
  firstSeenAt: z.number().int().positive(),
  lastSeenAt: z.number().int().positive(),
});
export type IntelItemInput = z.infer<typeof IntelItemInput>;

export const IntelBatch = z.strictObject({ items: z.array(IntelItemInput).min(1).max(INTEL_BATCH_MAX) });

/** The band an item earns, or null when it is below the digest threshold and must not be kept. */
export function bandOf(category: 'own' | 'trend', trust: 'unverified' | 'sourced', score: number): 'hot' | 'digest' | null {
  if (score < INTEL_DIGEST_MIN) return null;
  return category === 'own' && trust === 'sourced' && score >= INTEL_HOT_MIN ? 'hot' : 'digest';
}
