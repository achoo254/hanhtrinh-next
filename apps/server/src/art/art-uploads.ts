/**
 * The person's own picture for a job or a year, instead of a drawn one: stored as a job that is `done` from the start
 * (engine `upload`), so the timeline, the public CV and a later clip read it like any picture, and it replaces the
 * older picture of that subject the way a redraw does. It counts against no quota and never becomes the character
 * reference (it need not show the person's face).
 */
import { randomUUID } from 'node:crypto';
import { artJobs, positions } from '@hanhtrinh/db';
import { and, eq } from 'drizzle-orm';
import { HttpError } from '../http-error';
import type { ImageType } from './art-files';
import { jobInfo, type ArtJobInfo } from './art-repository';
import { lockSubject, sameSubject, type ArtContext } from './art-store';

export type PictureSubject = { readonly positionId: string; readonly year?: undefined } | { readonly year: number; readonly positionId?: undefined };

export async function saveUploadedPicture(ctx: ArtContext, subject: PictureSubject, bytes: Buffer, type: ImageType, now: Date): Promise<ArtJobInfo> {
  const { db, files, accountId } = ctx;
  if (subject.positionId !== undefined) {
    const [position] = await db.select({ id: positions.id }).from(positions).where(and(eq(positions.accountId, accountId), eq(positions.id, subject.positionId)));
    if (!position) throw new HttpError(404, 'position-not-found');
  }
  const id = randomUUID();
  await files.write(files.resultPath(accountId, id), bytes);
  const outcome = await db.transaction(async (tx) => {
    await lockSubject(tx, { accountId, kind: 'image', positionId: subject.positionId ?? null, year: subject.year ?? null });
    const [row] = await tx
      .insert(artJobs)
      .values({
        id,
        accountId,
        kind: 'image',
        engine: 'upload',
        positionId: subject.positionId ?? null,
        year: subject.year ?? null,
        status: 'done',
        prompt: '',
        seed: 0,
        resultMime: type,
        createdAt: now,
        finishedAt: now,
      })
      .returning();
    if (!row) throw new Error('art upload insert returned no row');
    const replaced = await tx.update(artJobs).set({ status: 'replaced' }).where(sameSubject(row)).returning({ id: artJobs.id });
    return { row, replaced: replaced.map((r) => r.id) };
  });
  for (const old of outcome.replaced) await files.remove(files.resultPath(accountId, old));
  return jobInfo(outcome.row);
}
