/**
 * Sends the reminder of the period that is due (reminder-periods.ts) to every account with a linked Telegram chat,
 * once: a row of reminder_sends is claimed before sending, and given back when the send fails for another reason
 * than a blocked bot, so the next run retries. Messages never carry an amount of money, only the number of open
 * milestones and links into the app.
 */
import { milestones, reminderSends, telegramLinks, type Db } from '@hanhtrinh/db';
import { and, eq, isNotNull, lte, sql } from 'drizzle-orm';
import { duePeriod, type ReminderPeriod } from './reminder-periods';
import { markTelegramLost } from './reminder-store';
import { TelegramBlockedError, type TelegramBot } from './telegram-bot';

export interface ReminderRun {
  readonly period: string | null;
  readonly sent: number;
  readonly blocked: number;
  readonly failed: number;
}

/** Milestones still to do that fall due by the end of the quarter reviewed (overdue ones included). */
async function openMilestones(db: Db, accountId: string, quarterEnd: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(milestones)
    .where(and(eq(milestones.accountId, accountId), eq(milestones.status, 'todo'), lte(milestones.dueOn, quarterEnd)));
  return row?.n ?? 0;
}

/** The message of a period for one account, and the page its button opens. */
export async function reminderMessage(db: Db, accountId: string, period: ReminderPeriod, appName: string, publicUrl: string): Promise<{ text: string; button: { text: string; url: string } }> {
  if (period.kind === 'new-year') {
    return {
      text:
        `${appName}: chúc mừng năm ${period.year}!\n\n` +
        `Đây là lúc chốt thu nhập năm ${period.year - 1} (gross, net, thưởng) và đặt mục tiêu cho năm ${period.year}. ` +
        'Ghi lại bây giờ, cuối năm nhìn lại sẽ thấy mình đã đi bao xa.',
      button: { text: `Chốt năm ${period.year - 1}`, url: `${publicUrl}/income` },
    };
  }
  const open = period.quarterEnd ? await openMilestones(db, accountId, period.quarterEnd) : 0;
  const status = open > 0 ? `Còn ${open} mốc chưa xong tới hết quý này.` : 'Không còn mốc nào chưa xong tới hết quý này.';
  return {
    text:
      `${appName}: hết quý ${period.quarter ?? ''} năm ${period.year} rồi.\n\nXem lại roadmap quý này: mốc nào xong, mốc nào dời, mục tiêu nào cần sửa. ${status}\n\n` +
      'Chạy lại đánh giá năng lực: trong Claude Code gõ prompt danh-gia-nang-luc.',
    button: { text: 'Xem roadmap', url: `${publicUrl}/roadmap` },
  };
}

export interface RunOptions {
  /** Only this account (the dev command); every linked account otherwise. */
  readonly accountId?: string;
  /** Send this period instead of the one due now (the dev command). */
  readonly period?: ReminderPeriod;
}

export async function runReminders(db: Db, bot: TelegramBot, now: Date, appName: string, publicUrl: string, options: RunOptions = {}): Promise<ReminderRun> {
  const period = options.period ?? duePeriod(now);
  if (!period) return { period: null, sent: 0, blocked: 0, failed: 0 };
  const links = await db
    .select({ accountId: telegramLinks.accountId, chatId: telegramLinks.chatId })
    .from(telegramLinks)
    .where(and(isNotNull(telegramLinks.chatId), options.accountId ? eq(telegramLinks.accountId, options.accountId) : undefined));
  let sent = 0;
  let blocked = 0;
  let failed = 0;
  for (const link of links) {
    if (!link.chatId) continue;
    const claimed = await db.insert(reminderSends).values({ accountId: link.accountId, period: period.id, sentAt: now }).onConflictDoNothing().returning({ accountId: reminderSends.accountId });
    if (claimed.length === 0) continue;
    const message = await reminderMessage(db, link.accountId, period, appName, publicUrl);
    try {
      await bot.sendMessage(link.chatId, message.text, message.button);
      sent += 1;
    } catch (error) {
      if (error instanceof TelegramBlockedError) {
        await markTelegramLost(db, link.accountId, now);
        blocked += 1;
        continue;
      }
      // Give the period back: the next run tries again.
      await db.delete(reminderSends).where(and(eq(reminderSends.accountId, link.accountId), eq(reminderSends.period, period.id)));
      failed += 1;
      console.warn('reminder not sent', link.accountId, period.id, error instanceof Error ? error.message : String(error));
    }
  }
  return { period: period.id, sent, blocked, failed };
}
