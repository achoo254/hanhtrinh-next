/** Skills, certifications and journal entries of one account. What an entry says is private text (private-text.ts). */
import { randomUUID } from 'node:crypto';
import { CERTIFICATION_TRANSLATED_FIELDS, certifications, journalEntries, SKILL_TRANSLATED_FIELDS, skills } from '@hanhtrinh/db';
import { asc, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { changeCv } from '../public/cv-review';
import { ensureRoomFor, JOURNAL_RECORD_CAP, ownedRow, RECORD_CAP, type CareerCollection, type CareerContext } from './career-context';
import { journalContentField, openText, sealText } from './private-text';
import type { CertificationCreate, CertificationPatch, JournalCreate, JournalPatch, SkillCreate, SkillPatch } from './schemas';
import { mergeFieldTranslations, translationsChange } from './translations-merge';

const { accountId: _skillOwner, ...skillColumns } = getTableColumns(skills);
const { accountId: _certificationOwner, ...certificationColumns } = getTableColumns(certifications);
const { accountId: _journalOwner, ...journalColumns } = getTableColumns(journalEntries);

export type Skill = Omit<typeof skills.$inferSelect, 'accountId'>;
export type Certification = Omit<typeof certifications.$inferSelect, 'accountId'>;
type JournalRow = Omit<typeof journalEntries.$inferSelect, 'accountId'>;
export type JournalEntry = Omit<JournalRow, 'content'> & {
  /** Null only when unreadable. */
  readonly content: string | null;
  /** Present, and true, only when the content could not be decrypted. */
  readonly unreadable?: true;
};

/** Skills by name. */
export const skillsRepository: CareerCollection<SkillCreate, SkillPatch, Skill> = {
  async list(ctx) {
    return ctx.db.select(skillColumns).from(skills).where(eq(skills.accountId, ctx.accountId)).orderBy(asc(skills.name), asc(skills.createdAt));
  },
  async get(ctx, id) {
    const [row] = await ctx.db.select(skillColumns).from(skills).where(ownedRow(skills, ctx.accountId, id));
    return row ?? null;
  },
  async create(ctx, input) {
    await ensureRoomFor(ctx, skills, RECORD_CAP);
    const now = new Date();
    const [row] = await ctx.db
      .insert(skills)
      .values({
        accountId: ctx.accountId,
        name: input.name,
        startedYear: input.startedYear ?? null,
        level: input.level,
        translations: mergeFieldTranslations(SKILL_TRANSLATED_FIELDS, null, input.translations ?? null),
        createdAt: now,
        updatedAt: now,
      })
      .returning(skillColumns);
    if (!row) throw new Error('skill insert returned no row');
    return row;
  },
  async update(outer, id, patch) {
    return changeCv(outer, async (ctx) => {
      const { translations: translationsPatch, ...fields } = patch;
      const translations = await translationsChange(SKILL_TRANSLATED_FIELDS, translationsPatch, async () => {
        const [row] = await ctx.db.select({ translations: skills.translations }).from(skills).where(ownedRow(skills, ctx.accountId, id));
        return row?.translations;
      });
      const [row] = await ctx.db
        .update(skills)
        .set({ ...fields, ...translations, updatedAt: new Date() })
        .where(ownedRow(skills, ctx.accountId, id))
        .returning(skillColumns);
      return row ?? null;
    });
  },
  async remove(outer, id) {
    return changeCv(outer, async (ctx) => {
      const gone = await ctx.db.delete(skills).where(ownedRow(skills, ctx.accountId, id)).returning({ id: skills.id });
      return gone.length > 0;
    });
  },
};

/** Certifications, latest first, undated last. */
export const certificationsRepository: CareerCollection<CertificationCreate, CertificationPatch, Certification> = {
  async list(ctx) {
    return ctx.db
      .select(certificationColumns)
      .from(certifications)
      .where(eq(certifications.accountId, ctx.accountId))
      .orderBy(sql`${certifications.issuedOn} desc nulls last`, desc(certifications.createdAt));
  },
  async get(ctx, id) {
    const [row] = await ctx.db.select(certificationColumns).from(certifications).where(ownedRow(certifications, ctx.accountId, id));
    return row ?? null;
  },
  async create(ctx, input) {
    await ensureRoomFor(ctx, certifications, RECORD_CAP);
    const now = new Date();
    const [row] = await ctx.db
      .insert(certifications)
      .values({
        accountId: ctx.accountId,
        name: input.name,
        issuer: input.issuer ?? null,
        issuedOn: input.issuedOn ?? null,
        translations: mergeFieldTranslations(CERTIFICATION_TRANSLATED_FIELDS, null, input.translations ?? null),
        createdAt: now,
        updatedAt: now,
      })
      .returning(certificationColumns);
    if (!row) throw new Error('certification insert returned no row');
    return row;
  },
  async update(outer, id, patch) {
    return changeCv(outer, async (ctx) => {
      const { translations: translationsPatch, ...fields } = patch;
      const translations = await translationsChange(CERTIFICATION_TRANSLATED_FIELDS, translationsPatch, async () => {
        const [row] = await ctx.db.select({ translations: certifications.translations }).from(certifications).where(ownedRow(certifications, ctx.accountId, id));
        return row?.translations;
      });
      const [row] = await ctx.db
        .update(certifications)
        .set({ ...fields, ...translations, updatedAt: new Date() })
        .where(ownedRow(certifications, ctx.accountId, id))
        .returning(certificationColumns);
      return row ?? null;
    });
  },
  async remove(outer, id) {
    return changeCv(outer, async (ctx) => {
      const gone = await ctx.db.delete(certifications).where(ownedRow(certifications, ctx.accountId, id)).returning({ id: certifications.id });
      return gone.length > 0;
    });
  },
};

function openJournal(ctx: CareerContext, row: JournalRow): JournalEntry {
  const opened = openText(ctx, journalContentField(row.id), row.content);
  return opened === 'unreadable' ? { ...row, content: null, unreadable: true } : { ...row, content: opened.text };
}

/** Journal entries, latest first. */
export const journalRepository: CareerCollection<JournalCreate, JournalPatch, JournalEntry> = {
  async list(ctx) {
    const rows = await ctx.db
      .select(journalColumns)
      .from(journalEntries)
      .where(eq(journalEntries.accountId, ctx.accountId))
      .orderBy(desc(journalEntries.happenedOn), desc(journalEntries.createdAt));
    return rows.map((row) => openJournal(ctx, row));
  },
  async get(ctx, id) {
    const [row] = await ctx.db.select(journalColumns).from(journalEntries).where(ownedRow(journalEntries, ctx.accountId, id));
    return row ? openJournal(ctx, row) : null;
  },
  async create(ctx, input) {
    await ensureRoomFor(ctx, journalEntries, JOURNAL_RECORD_CAP);
    // The id is made here: the ciphertext is bound to it.
    const id = randomUUID();
    const now = new Date();
    const [row] = await ctx.db
      .insert(journalEntries)
      .values({
        id,
        accountId: ctx.accountId,
        happenedOn: input.happenedOn,
        content: sealText(ctx, journalContentField(id), input.content),
        tags: input.tags ?? [],
        showOnTimeline: input.showOnTimeline ?? true,
        createdAt: now,
        updatedAt: now,
      })
      .returning(journalColumns);
    if (!row) throw new Error('journal insert returned no row');
    return openJournal(ctx, row);
  },
  async update(ctx, id, patch) {
    const { content, ...rest } = patch;
    const [row] = await ctx.db
      .update(journalEntries)
      .set({ ...rest, ...(content === undefined ? {} : { content: sealText(ctx, journalContentField(id), content) }), updatedAt: new Date() })
      .where(ownedRow(journalEntries, ctx.accountId, id))
      .returning(journalColumns);
    return row ? openJournal(ctx, row) : null;
  },
  async remove(ctx, id) {
    const gone = await ctx.db.delete(journalEntries).where(ownedRow(journalEntries, ctx.accountId, id)).returning({ id: journalEntries.id });
    return gone.length > 0;
  },
};
