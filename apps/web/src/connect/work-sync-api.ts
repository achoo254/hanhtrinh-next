/**
 * How time is logged from Claude Code sessions (`/api/work-sync-settings`, docs/mcp.md): what the sync script uses,
 * the defaults and each setting's range. A change sets the values given; null puts one back to its default.
 */
import { ApiError, call, jsonInit } from '../api';

export const WORK_SYNC_KEYS = ['idleGapMinutes', 'settledAfterMinutes', 'scanDays', 'minLogMinutes'] as const;
export type WorkSyncKey = (typeof WORK_SYNC_KEYS)[number];
export type WorkSyncSettings = Readonly<Record<WorkSyncKey, number>>;

export interface WorkSyncView {
  readonly settings: WorkSyncSettings;
  readonly defaults: WorkSyncSettings;
  readonly limits: Readonly<Record<WorkSyncKey, readonly [number, number]>>;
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
  return { idleGapMinutes: read('idleGapMinutes'), settledAfterMinutes: read('settledAfterMinutes'), scanDays: read('scanDays'), minLogMinutes: read('minLogMinutes') };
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
  return { settings: readNumbers(value.settings, 'settings'), defaults: readNumbers(value.defaults, 'defaults'), limits: readLimits(value.limits) };
}

export const getWorkSync = async (): Promise<WorkSyncView> => readWorkSync(await call('/api/work-sync-settings'));

export async function saveWorkSync(patch: Readonly<Partial<Record<WorkSyncKey, number | null>>>): Promise<WorkSyncView> {
  return readWorkSync(await call('/api/work-sync-settings', jsonInit('PUT', patch)));
}
