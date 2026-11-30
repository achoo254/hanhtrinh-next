import { ACHIEVEMENT_TRANSLATED_FIELDS, positionAchievements, POSITION_TRANSLATED_FIELDS, positions } from '@hanhtrinh/db';
import { and, asc, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { HttpError } from '../http-error';
import { changeCv } from '../public/cv-review';
import { ensureRoomFor, ownedRow, RECORD_CAP, type CareerCollection, type CareerContext } from './career-context';
import { datesInOrder, type AchievementCreate, type AchievementPatch, type PositionCreate, type PositionPatch } from './schemas';
import { mergeFieldTranslations, translationsChange } from './translations-merge';

const { accountId: _positionOwner, ...positionColumns } = getTableColumns(positions);
const { accountId: _achievementOwner, ...achievementColumns } = getTableColumns(positionAchievements);

export type Achievement = Omit<typeof positionAchievements.$inferSelect, 'accountId'>;
export type Position = Omit<typeof positions.$inferSelect, 'accountId'> & { readonly achievements: readonly Achievement[] };

/** Undated achievements last, then in the order they were added. */
const achievementOrder = [sql`${positionAchievements.achievedOn} asc nulls last`, asc(positionAchievements.createdAt)];

/** Whether `id` is one of the account's positions (body references are checked with it). */
export async function ownsPosition({ db, accountId }: CareerContext, id: string): Promise<boolean> {
  const [row] = await db.select({ id: positions.id }).from(positions).where(ownedRow(positions, accountId, id));
  return row !== undefined;
}

async function achievementsOf({ db, accountId }: CareerContext, positionId?: string): Promise<Achievement[]> {
  const scope = positionId === undefined ? eq(positionAchievements.accountId, accountId) : and(eq(positionAchievements.accountId, accountId), eq(positionAchievements.positionId, positionId));
  return db.select(achievementColumns).from(positionAchievements).where(scope).orderBy(...achievementOrder);
}

async function withAchievements(ctx: CareerContext, row: Omit<Position, 'achievements'>): Promise<Position> {
  return { ...row, achievements: await achievementsOf(ctx, row.id) };
}

/** Jobs, latest start first, each with its projects and achievements. */
export const positionsRepository: CareerCollection<PositionCreate, PositionPatch, Position> = {
  async list(ctx) {
    const rows = await ctx.db
      .select(positionColumns)
      .from(positions)
      .where(eq(positions.accountId, ctx.accountId))
      .orderBy(desc(positions.startDate), desc(positions.createdAt));
    const achievements = await achievementsOf(ctx);
    return rows.map((row) => ({ ...row, achievements: achievements.filter((a) => a.positionId === row.id) }));
  },

  async get(ctx, id) {
    const [row] = await ctx.db.select(positionColumns).from(positions).where(ownedRow(positions, ctx.accountId, id));
    return row ? withAchievements(ctx, row) : null;
  },

  async create(ctx, input) {
    await ensureRoomFor(ctx, positions, RECORD_CAP);
    const now = new Date();
    const [row] = await ctx.db
      .insert(positions)
      .values({
        accountId: ctx.accountId,
        company: input.company,
        title: input.title,
        startDate: input.startDate,
        endDate: input.endDate ?? null,
        description: input.description ?? null,
        industry: input.industry ?? null,
        leaveReason: input.leaveReason ?? null,
        estimated: input.estimated ?? false,
        translations: mergeFieldTranslations(POSITION_TRANSLATED_FIELDS, null, input.translations ?? null),
        cvShown: input.cvShown ?? false,
        cvText: input.cvText ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning(positionColumns);
    if (!row) throw new Error('position insert returned no row');
    return { ...row, achievements: [] };
  },

  async update(outer, id, patch) {
    return changeCv(outer, async (ctx) => {
      const [current] = await ctx.db
        .select({ startDate: positions.startDate, endDate: positions.endDate, translations: positions.translations })
        .from(positions)
        .where(ownedRow(positions, ctx.accountId, id));
      if (!current) return null;
      const endDate = patch.endDate === undefined ? current.endDate : patch.endDate;
      if (!datesInOrder(patch.startDate ?? current.startDate, endDate)) throw new HttpError(400, 'invalid-input', { field: 'endDate' });
      const { translations: translationsPatch, ...fields } = patch;
      const translations = await translationsChange(POSITION_TRANSLATED_FIELDS, translationsPatch, async () => current.translations);
      const [row] = await ctx.db
        .update(positions)
        .set({ ...fields, ...translations, updatedAt: new Date() })
        .where(ownedRow(positions, ctx.accountId, id))
        .returning(positionColumns);
      if (!row) return null;
      return withAchievements(ctx, row);
    });
  },

  async remove(outer, id) {
    return changeCv(outer, async (ctx) => {
      // Its achievements go by cascade; salary changes that named it keep their amount and lose the link.
      const gone = await ctx.db.delete(positions).where(ownedRow(positions, ctx.accountId, id)).returning({ id: positions.id });
      return gone.length > 0;
    });
  },
};

/** Achievements of one position; null when the position is not the account's. */
export async function listAchievements(ctx: CareerContext, positionId: string): Promise<Achievement[] | null> {
  return (await ownsPosition(ctx, positionId)) ? achievementsOf(ctx, positionId) : null;
}

export async function createAchievement(ctx: CareerContext, positionId: string, input: AchievementCreate): Promise<Achievement | null> {
  if (!(await ownsPosition(ctx, positionId))) return null;
  await ensureRoomFor(ctx, positionAchievements, RECORD_CAP);
  const now = new Date();
  const [row] = await ctx.db
    .insert(positionAchievements)
    .values({
      accountId: ctx.accountId,
      positionId,
      kind: input.kind,
      title: input.title,
      description: input.description ?? null,
      achievedOn: input.achievedOn ?? null,
      translations: mergeFieldTranslations(ACHIEVEMENT_TRANSLATED_FIELDS, null, input.translations ?? null),
      cvShown: input.cvShown ?? false,
      cvText: input.cvText ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning(achievementColumns);
  if (!row) throw new Error('achievement insert returned no row');
  return row;
}

/** `account_id = me AND position_id = $position AND id = $id`. */
function ownedAchievement(ctx: CareerContext, positionId: string, id: string) {
  return and(ownedRow(positionAchievements, ctx.accountId, id), eq(positionAchievements.positionId, positionId));
}

/** The columns an achievement patch sets: its fields, and its translations merged into the stored ones. */
async function achievementChange(ctx: CareerContext, id: string, patch: AchievementPatch): Promise<Omit<AchievementPatch, 'translations'> & { translations?: Achievement['translations'] }> {
  const { translations: translationsPatch, ...fields } = patch;
  const translations = await translationsChange(ACHIEVEMENT_TRANSLATED_FIELDS, translationsPatch, async () => {
    const [row] = await ctx.db
      .select({ translations: positionAchievements.translations })
      .from(positionAchievements)
      .where(ownedRow(positionAchievements, ctx.accountId, id));
    return row?.translations;
  });
  return { ...fields, ...translations };
}

export async function updateAchievement(outer: CareerContext, positionId: string, id: string, patch: AchievementPatch): Promise<Achievement | null> {
  return changeCv(outer, async (ctx) => {
    const [row] = await ctx.db
      .update(positionAchievements)
      .set({ ...(await achievementChange(ctx, id, patch)), updatedAt: new Date() })
      .where(ownedAchievement(ctx, positionId, id))
      .returning(achievementColumns);
    return row ?? null;
  });
}

export async function removeAchievement(outer: CareerContext, positionId: string, id: string): Promise<boolean> {
  return changeCv(outer, async (ctx) => {
    const gone = await ctx.db.delete(positionAchievements).where(ownedAchievement(ctx, positionId, id)).returning({ id: positionAchievements.id });
    return gone.length > 0;
  });
}

/**
 * Changes an achievement found by its own id (the MCP tools address it without its job) and, when `moveTo` is given,
 * moves it to that job. Null when the achievement is not the account's; 404 `position-not-found` when `moveTo` is not
 * one of the account's jobs (the composite foreign key would refuse it too).
 */
export async function changeAchievement(outer: CareerContext, id: string, patch: AchievementPatch, moveTo?: string): Promise<Achievement | null> {
  return changeCv(outer, async (ctx) => {
    if (moveTo !== undefined && !(await ownsPosition(ctx, moveTo))) throw new HttpError(404, 'position-not-found');
    const [row] = await ctx.db
      .update(positionAchievements)
      .set({ ...(await achievementChange(ctx, id, patch)), ...(moveTo === undefined ? {} : { positionId: moveTo }), updatedAt: new Date() })
      .where(ownedRow(positionAchievements, ctx.accountId, id))
      .returning(achievementColumns);
    return row ?? null;
  });
}

/** Deletes an achievement found by its own id; false when it is not the account's. */
export async function removeAchievementById(outer: CareerContext, id: string): Promise<boolean> {
  return changeCv(outer, async (ctx) => {
    const gone = await ctx.db.delete(positionAchievements).where(ownedRow(positionAchievements, ctx.accountId, id)).returning({ id: positionAchievements.id });
    return gone.length > 0;
  });
}
