/**
 * The private files of the artwork feature, one folder per account under ART_DIR: the portrait the person uploaded,
 * the character reference (the first picture drawn from it) and each finished job's picture or clip. Nothing here is
 * served by nginx; the routes read the files after checking who asks. Writes go to a temporary name and are renamed
 * into place, so a reader never sees half a file.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Media types accepted for each kind of file, with the extension they are stored under. */
export const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;
export const RESULT_TYPES = { ...IMAGE_TYPES, 'video/mp4': 'mp4' } as const;
export type ImageType = keyof typeof IMAGE_TYPES;
export type ResultType = keyof typeof RESULT_TYPES;

/** The media type the first bytes show, among RESULT_TYPES; null for anything else. */
export function sniffMediaType(bytes: Buffer): ResultType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length >= 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length >= 12 && bytes.toString('latin1', 4, 8) === 'ftyp') return 'video/mp4';
  return null;
}

export function isImageType(type: string | null): type is ImageType {
  return type !== null && type in IMAGE_TYPES;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class ArtFiles {
  constructor(readonly root: string) {}

  private accountDir(accountId: string): string {
    // Ids come from the database, but a path is built from them: refuse anything that is not a uuid.
    if (!UUID.test(accountId)) throw new Error('art files: account id is not a uuid');
    return path.join(this.root, accountId);
  }

  portraitPath(accountId: string): string {
    return path.join(this.accountDir(accountId), 'portrait');
  }

  referencePath(accountId: string): string {
    return path.join(this.accountDir(accountId), 'reference');
  }

  resultPath(accountId: string, jobId: string): string {
    if (!UUID.test(jobId)) throw new Error('art files: job id is not a uuid');
    return path.join(this.accountDir(accountId), 'jobs', jobId);
  }

  /** Writes `bytes` at `target` atomically (temporary name in the same folder, then rename). */
  async write(target: string, bytes: Buffer): Promise<void> {
    await mkdir(path.dirname(target), { recursive: true, mode: 0o750 });
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, bytes, { mode: 0o640 });
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  async remove(target: string): Promise<void> {
    await rm(target, { force: true });
  }

  /** Deletes every file of an account (its account row is gone, or going). */
  async removeAccount(accountId: string): Promise<void> {
    await rm(this.accountDir(accountId), { recursive: true, force: true });
  }

  /** Account folders present on disk. */
  async accountIds(): Promise<string[]> {
    try {
      const entries = await readdir(this.root, { withFileTypes: true });
      return entries.filter((entry) => entry.isDirectory() && UUID.test(entry.name)).map((entry) => entry.name);
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
  }

  /** Result files of an account present on disk, by job id. */
  async resultIds(accountId: string): Promise<string[]> {
    try {
      const names = await readdir(path.join(this.accountDir(accountId), 'jobs'));
      return names.filter((name) => UUID.test(name));
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
  }
}

export function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
