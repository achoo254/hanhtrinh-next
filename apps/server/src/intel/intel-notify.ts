/**
 * The Telegram message about hot news: a generic title and a link, never the news itself, a name, a customer or an
 * indicator (a chat can be seen over a shoulder, and Telegram keeps its history). Sent at most once per hot item
 * (intel_items.notified_at); a blocked bot marks the link lost like the reminders do.
 */
import { telegramLinks, type Db } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { markTelegramLost } from '../reminders/reminder-store';
import { TelegramBlockedError, type TelegramBot } from '../reminders/telegram-bot';
import { markNotified } from './intel-repository';

export interface IntelNotifier {
  /** Tells the account's Telegram chat that `hotIds` are waiting; marks them announced when it went out. */
  hot(accountId: string, hotIds: readonly string[], now: Date): Promise<void>;
}

export function intelNotifier(db: Db, bot: TelegramBot | null, appName: string, publicUrl: string): IntelNotifier {
  return {
    async hot(accountId, hotIds, now) {
      if (!bot || hotIds.length === 0) return;
      const [link] = await db.select({ chatId: telegramLinks.chatId }).from(telegramLinks).where(eq(telegramLinks.accountId, accountId));
      if (!link?.chatId) return;
      try {
        await bot.sendMessage(link.chatId, `${appName}: có tin an ninh cần xem.`, { text: 'Mở Tình báo', url: `${publicUrl}/intel` });
        await markNotified(db, accountId, hotIds, now);
      } catch (error) {
        if (error instanceof TelegramBlockedError) await markTelegramLost(db, accountId, now);
        else console.warn('intel notice not sent', accountId, error instanceof Error ? error.message : String(error));
      }
    },
  };
}
