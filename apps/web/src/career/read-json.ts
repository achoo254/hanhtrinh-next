/**
 * Reading an API answer defensively: a value of the wrong shape is an ApiError `malformed` (naming what was wrong)
 * rather than a crash deep inside a component. Shared by the readers of career-types.ts and public-cv-types.ts.
 */
import { ApiError } from '../api';

export type Rec = Readonly<Record<string, unknown>>;

export function malformed(what: string): never {
  throw new ApiError(0, 'malformed', { what });
}

export function record(value: unknown, what: string): Rec {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return malformed(what);
  // Checked just above: a non-null, non-array object, read only through the typed readers below.
  return value as Rec;
}

export function str(o: Rec, key: string): string {
  const value = o[key];
  return typeof value === 'string' ? value : malformed(key);
}

export function strOrNull(o: Rec, key: string): string | null {
  const value = o[key];
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : malformed(key);
}

export function int(o: Rec, key: string): number {
  const value = o[key];
  return typeof value === 'number' && Number.isInteger(value) ? value : malformed(key);
}

export function intOrNull(o: Rec, key: string): number | null {
  const value = o[key];
  if (value === null || value === undefined) return null;
  return typeof value === 'number' && Number.isInteger(value) ? value : malformed(key);
}

export const bool = (o: Rec, key: string): boolean => o[key] === true;

export function oneOf<T extends string>(o: Rec, key: string, allowed: readonly T[]): T {
  const value = o[key];
  const match = allowed.find((option) => option === value);
  return match ?? malformed(key);
}

/** `key` read by `read` when the body has it; omitted otherwise. */
export function optionalList<T>(o: Rec, key: string, read: (value: unknown) => T): readonly T[] | undefined {
  const value = o[key];
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value.map(read) : malformed(key);
}
