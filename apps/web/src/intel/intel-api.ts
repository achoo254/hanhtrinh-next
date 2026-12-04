/**
 * Security news of the signed-in account (docs/intel.md): read here, marked read or removed. The news arrives from the
 * person's own machine; nothing on the web adds it. Every answer is read defensively: a malformed one is an ApiError
 * `malformed`. The text is plain text, shown as text and never as markup or a link: it comes from strangers' messages.
 */
import { ApiError, call } from '../api';

export const INTEL_CATEGORIES = ['own', 'trend'] as const;
export const INTEL_BANDS = ['hot', 'digest'] as const;
export const INTEL_TRUSTS = ['unverified', 'sourced'] as const;

export interface IntelItem {
  readonly id: string;
  readonly category: (typeof INTEL_CATEGORIES)[number];
  readonly band: (typeof INTEL_BANDS)[number];
  readonly trust: (typeof INTEL_TRUSTS)[number];
  /** 0 to 1. */
  readonly score: number;
  /** Null when the server could not open it. */
  readonly text: string | null;
  readonly cves: readonly string[];
  readonly entities: readonly string[];
  readonly linkHosts: readonly string[];
  /** How many groups named it. */
  readonly chatCount: number;
  /** ISO instants. */
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly read: boolean;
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

const str = (o: Rec, key: string): string => (typeof o[key] === 'string' ? o[key] : malformed(key));

function strings(o: Rec, key: string): string[] {
  const value = o[key];
  return Array.isArray(value) && value.every((v) => typeof v === 'string') ? value : malformed(key);
}

function oneOf<T extends string>(allowed: readonly T[], o: Rec, key: string): T {
  return allowed.find((a) => a === o[key]) ?? malformed(key);
}

export function readIntelItem(value: unknown): IntelItem {
  const o = record(value, 'intel');
  const { score, chatCount } = o;
  if (typeof score !== 'number' || typeof chatCount !== 'number' || typeof o.read !== 'boolean') return malformed('intel');
  if (o.text !== null && typeof o.text !== 'string') return malformed('text');
  return {
    id: str(o, 'id'),
    category: oneOf(INTEL_CATEGORIES, o, 'category'),
    band: oneOf(INTEL_BANDS, o, 'band'),
    trust: oneOf(INTEL_TRUSTS, o, 'trust'),
    score,
    text: o.text,
    cves: strings(o, 'cves'),
    entities: strings(o, 'entities'),
    linkHosts: strings(o, 'linkHosts'),
    chatCount,
    firstSeenAt: str(o, 'firstSeenAt'),
    lastSeenAt: str(o, 'lastSeenAt'),
    read: o.read,
  };
}

export async function listIntel(): Promise<IntelItem[]> {
  const items = record(await call('/api/intel'), 'intel').items;
  return Array.isArray(items) ? items.map(readIntelItem) : malformed('items');
}

export async function markIntelRead(id: string): Promise<void> {
  await call(`/api/intel/${encodeURIComponent(id)}/read`, { method: 'POST' });
}

export async function markAllIntelRead(): Promise<void> {
  await call('/api/intel/read', { method: 'POST' });
}

export async function removeIntel(id: string): Promise<void> {
  await call(`/api/intel/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
