/**
 * The account's settings for logging time from Claude Code sessions (scripts/claude-work-sync.ts reads them through
 * the MCP tool get_work_sync_settings). Only the owner's changes are stored, in `profiles.work_sync`; every read fills
 * the rest from WORK_SYNC_DEFAULTS, so a later change of a default reaches everyone who kept it.
 */
import {
  profiles,
  WORK_SYNC_DEFAULTS,
  WORK_SYNC_LIMITS,
  WORK_SYNC_SKIP_MAX,
  WORK_SYNC_SKIP_TEXT_MAX,
  type WorkSyncNumberKey,
  type WorkSyncSettings,
} from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import type { CareerContext } from './career-context';
import { getOrCreateProfile } from './profile-repository';
import type { WorkSyncUpdate } from './schemas';

export interface WorkSyncView {
  /** What the script uses: the owner's values, the defaults for the rest. */
  readonly settings: WorkSyncSettings;
  readonly defaults: WorkSyncSettings;
  readonly limits: typeof WORK_SYNC_LIMITS;
  /** How many folder fragments skipFolders holds at most, and how long each may be. */
  readonly skipFolders: { readonly max: number; readonly textMax: number };
}

type Overrides = { -readonly [K in keyof WorkSyncSettings]?: WorkSyncSettings[K] };
const NUMBER_KEYS = Object.keys(WORK_SYNC_LIMITS) as WorkSyncNumberKey[];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Trimmed, without blanks or repeats, in the order given. */
const cleanFolders = (folders: readonly string[]): string[] => [...new Set(folders.map((folder) => folder.trim()).filter(Boolean))];

/** The stored changes, read defensively: a value out of its range or of the wrong kind counts as unset. */
function readOverrides(stored: unknown): Overrides {
  if (!isRecord(stored)) return {};
  const overrides: Overrides = {};
  for (const key of NUMBER_KEYS) {
    const value = stored[key];
    const [min, max] = WORK_SYNC_LIMITS[key];
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) overrides[key] = value;
  }
  const folders = stored.skipFolders;
  if (Array.isArray(folders) && folders.length <= WORK_SYNC_SKIP_MAX && folders.every((f) => typeof f === 'string' && f.length <= WORK_SYNC_SKIP_TEXT_MAX)) {
    const cleaned = cleanFolders(folders.filter((f): f is string => typeof f === 'string'));
    if (cleaned.length > 0) overrides.skipFolders = cleaned;
  }
  return overrides;
}

const view = (overrides: Overrides): WorkSyncView => ({
  settings: { ...WORK_SYNC_DEFAULTS, ...overrides },
  defaults: WORK_SYNC_DEFAULTS,
  limits: WORK_SYNC_LIMITS,
  skipFolders: { max: WORK_SYNC_SKIP_MAX, textMax: WORK_SYNC_SKIP_TEXT_MAX },
});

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
  for (const key of NUMBER_KEYS) {
    const value = patch[key];
    if (value === null) delete overrides[key];
    else if (value !== undefined) overrides[key] = value;
  }
  if (patch.skipFolders !== undefined) {
    const folders = cleanFolders(patch.skipFolders ?? []);
    if (folders.length === 0) delete overrides.skipFolders;
    else overrides.skipFolders = folders;
  }
  const stored = Object.keys(overrides).length === 0 ? null : overrides;
  await ctx.db.update(profiles).set({ workSync: stored, updatedAt: new Date() }).where(eq(profiles.accountId, ctx.accountId));
  return view(overrides);
}
