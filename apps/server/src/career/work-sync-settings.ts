/**
 * The account's settings for logging time from Claude Code sessions (scripts/claude-work-sync.ts reads them through
 * the MCP tool get_work_sync_settings). Only the owner's changes are stored, in `profiles.work_sync`; every read fills
 * the rest from WORK_SYNC_DEFAULTS, so a later change of a default reaches everyone who kept it.
 */
import { profiles, WORK_SYNC_DEFAULTS, WORK_SYNC_LIMITS, type WorkSyncSettings } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import type { CareerContext } from './career-context';
import { getOrCreateProfile } from './profile-repository';
import type { WorkSyncUpdate } from './schemas';

export interface WorkSyncView {
  /** What the script uses: the owner's values, the defaults for the rest. */
  readonly settings: WorkSyncSettings;
  readonly defaults: WorkSyncSettings;
  readonly limits: typeof WORK_SYNC_LIMITS;
}

type Overrides = Partial<Record<keyof WorkSyncSettings, number>>;
const KEYS = Object.keys(WORK_SYNC_DEFAULTS) as (keyof WorkSyncSettings)[];

/** The stored changes, read defensively: a value that is not a whole number in its range counts as unset. */
function readOverrides(stored: unknown): Overrides {
  if (typeof stored !== 'object' || stored === null) return {};
  const overrides: Overrides = {};
  for (const key of KEYS) {
    const value: unknown = (stored as Record<string, unknown>)[key];
    const [min, max] = WORK_SYNC_LIMITS[key];
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) overrides[key] = value;
  }
  return overrides;
}

const view = (overrides: Overrides): WorkSyncView => ({ settings: { ...WORK_SYNC_DEFAULTS, ...overrides }, defaults: WORK_SYNC_DEFAULTS, limits: WORK_SYNC_LIMITS });

async function storedOverrides(ctx: CareerContext): Promise<Overrides> {
  await getOrCreateProfile(ctx);
  const [row] = await ctx.db.select({ workSync: profiles.workSync }).from(profiles).where(eq(profiles.accountId, ctx.accountId));
  return readOverrides(row?.workSync);
}

export async function getWorkSyncSettings(ctx: CareerContext): Promise<WorkSyncView> {
  return view(await storedOverrides(ctx));
}

/** Sets the values given, puts the ones given as null back to their default, and keeps the rest. */
export async function updateWorkSyncSettings(ctx: CareerContext, patch: WorkSyncUpdate): Promise<WorkSyncView> {
  const overrides: Overrides = { ...(await storedOverrides(ctx)) };
  for (const key of KEYS) {
    const value = patch[key];
    if (value === null) delete overrides[key];
    else if (value !== undefined) overrides[key] = value;
  }
  const stored = Object.keys(overrides).length === 0 ? null : overrides;
  await ctx.db.update(profiles).set({ workSync: stored, updatedAt: new Date() }).where(eq(profiles.accountId, ctx.accountId));
  return view(overrides);
}
