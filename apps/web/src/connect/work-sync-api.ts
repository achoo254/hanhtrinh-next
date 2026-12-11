/**
 * How time is logged from Claude Code sessions (`/api/work-sync-settings`, docs/mcp.md): what the sync script uses,
 * the defaults and each setting's range. A change sets the values given; null puts one back to its default; the
 * skipped folders are replaced as a whole list.
 */
import { ApiError, call, jsonInit } from '../api';

export const WORK_SYNC_KEYS = ['idleGapMinutes', 'settledAfterMinutes', 'scanDays', 'minLogMinutes'] as const;
export type WorkSyncKey = (typeof WORK_SYNC_KEYS)[number];
export type WorkSyncSettings = Readonly<Record<WorkSyncKey, number>> & { readonly skipFolders: readonly string[] };

export interface WorkSyncView {
  readonly settings: WorkSyncSettings;
  readonly defaults: WorkSyncSettings;
  readonly limits: Readonly<Record<WorkSyncKey, readonly [number, number]>>;
  /** How many skipped folders at most, and how long each may be. */
  readonly skipFolders: { readonly max: number; readonly textMax: number };
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);

function malformed(what: string): never {
  throw new ApiError(0, 'malformed', { what });
}

function readNumbers(value: unknown, what: string): WorkSyncSettings {
  if (!isRecord(value)) return malformed(what);
  const read = (key: WorkSyncKey): number => {
    const n = value[key];
    return typeof n === 'number' ? n : malformed(key);
  };
  const folders = value.skipFolders;
  const skipFolders = Array.isArray(folders) && folders.every((f) => typeof f === 'string') ? folders.filter((f): f is string => typeof f === 'string') : malformed('skipFolders');
  return { idleGapMinutes: read('idleGapMinutes'), settledAfterMinutes: read('settledAfterMinutes'), scanDays: read('scanDays'), minLogMinutes: read('minLogMinutes'), skipFolders };
}

function readFolderLimits(value: unknown): WorkSyncView['skipFolders'] {
  if (!isRecord(value) || typeof value.max !== 'number' || typeof value.textMax !== 'number') return malformed('skipFolders');
  return { max: value.max, textMax: value.textMax };
}

function readLimits(value: unknown): WorkSyncView['limits'] {
  if (!isRecord(value)) return malformed('limits');
  const read = (key: WorkSyncKey): readonly [number, number] => {
    const range = value[key];
    return Array.isArray(range) && typeof range[0] === 'number' && typeof range[1] === 'number' ? [range[0], range[1]] : malformed(key);
  };
  return { idleGapMinutes: read('idleGapMinutes'), settledAfterMinutes: read('settledAfterMinutes'), scanDays: read('scanDays'), minLogMinutes: read('minLogMinutes') };
}

export function readWorkSync(value: unknown): WorkSyncView {
  if (!isRecord(value)) return malformed('work-sync');
  return { settings: readNumbers(value.settings, 'settings'), defaults: readNumbers(value.defaults, 'defaults'), limits: readLimits(value.limits), skipFolders: readFolderLimits(value.skipFolders) };
}

export const getWorkSync = async (): Promise<WorkSyncView> => readWorkSync(await call('/api/work-sync-settings'));

export type WorkSyncPatch = Partial<Record<WorkSyncKey, number | null>> & { skipFolders?: readonly string[] | null };

export async function saveWorkSync(patch: Readonly<WorkSyncPatch>): Promise<WorkSyncView> {
  return readWorkSync(await call('/api/work-sync-settings', jsonInit('PUT', patch)));
}
