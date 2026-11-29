/**
 * Reminders (docs/reminders.md): the Telegram link of the signed-in account, the in-app banners, and the bot's
 * webhook.
 *
 *   GET    /api/telegram                 {enabled, botUsername, linked, linkedAt, lost}
 *   POST   /api/telegram/link            {url, expiresAt}: the t.me button (503 `telegram-disabled` without a bot)
 *   DELETE /api/telegram/link            unlink
 *   GET    /api/banners                  {items}: banners to show now
 *   POST   /api/banners/:id/dismiss      close one for good
 *   POST   /api/telegram/webhook         Telegram's updates, with the secret_token header (401 otherwise)
 *
 * The webhook only acts in private chats: `/start <code>` links the chat to the account that made the code,
 * `/stop` unlinks it. It always answers 200 to a genuine update, so Telegram does not retry one it cannot use.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Db } from '@hanhtrinh/db';
import express, { type Request, type RequestHandler, type Router } from 'express';
import { z } from 'zod';
import { accountOf, requireAccount } from '../auth/auth-routes';
import { writeLimit } from '../career/career-routes';
import type { ServerConfig } from '../config';
import { HttpError } from '../http-error';
import { bannersFor, createLinkCode, dismissBanner, isBannerId, telegramStatus, unlinkChat, unlinkTelegram, useLinkCode } from './reminder-store';
import type { TelegramBot } from './telegram-bot';

export const WEBHOOK_PATH = '/api/telegram/webhook';
const SECRET_HEADER = 'x-telegram-bot-api-secret-token';

const update = z.object({
  message: z
    .object({
      text: z.string().max(4096).optional(),
      chat: z.object({ id: z.union([z.number(), z.string()]), type: z.string() }),
    })
    .optional(),
});

function hasValidSecret(req: Request, expected: string): boolean {
  const received = req.get(SECRET_HEADER);
  if (!received) return false;
  const digest = (value: string): Buffer => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(received), digest(expected));
}

const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

/** Mounted ahead of the same-origin check: Telegram calls without an Origin or a session. */
export function telegramWebhookRoute(db: Db, bot: TelegramBot | null, appName: string, publicUrl: string): Router {
  const router = express.Router();
  router.post(WEBHOOK_PATH, express.json({ limit: '64kb' }), async (req, res) => {
    if (!bot || !hasValidSecret(req, bot.webhookSecret)) {
      res.status(401).end();
      return;
    }
    const parsed = update.safeParse(req.body);
    const message = parsed.success ? parsed.data.message : undefined;
    if (!message?.text || message.chat.type !== 'private') {
      res.status(200).end();
      return;
    }
    const chatId = String(message.chat.id);
    const [command, argument] = message.text.trim().split(/\s+/, 2);
    try {
      if (command === '/start') {
        const accountId = argument ? await useLinkCode(db, argument, chatId, new Date()) : null;
        await bot.sendMessage(
          chatId,
          accountId
            ? `Đã liên kết với ${appName}. Cuối mỗi quý và đầu mỗi năm, bạn nhận một lời nhắc ở đây. Gõ /stop để thôi nhận.`
            : `Mã liên kết không còn dùng được. Mở ${appName} → Hồ sơ → Nhắc nhở Telegram rồi bấm "Liên kết Telegram" lần nữa.`,
          accountId ? undefined : { text: `Mở ${appName}`, url: `${publicUrl}/profile#reminders` },
        );
      } else if (command === '/stop') {
        const removed = await unlinkChat(db, chatId);
        await bot.sendMessage(chatId, removed ? `Đã gỡ liên kết. ${appName} không gửi nhắc tới đây nữa.` : 'Chat này chưa liên kết với tài khoản nào.');
      }
    } catch (error) {
      console.warn('telegram webhook: reply failed', error instanceof Error ? error.message : String(error));
    }
    // 200 once handled, failures included: a retried update would not go better.
    res.status(200).end();
  });
  return router;
}

export function reminderRoutes(config: ServerConfig, db: Db, bot: TelegramBot | null): Router {
  const router = express.Router();
  router.use(['/api/telegram', '/api/banners'], noStore, requireAccount(config, db), writeLimit());

  router.get('/api/telegram', async (_req, res) => {
    const status = await telegramStatus(db, accountOf(res.locals));
    res.json({ enabled: bot !== null, botUsername: bot?.username ?? null, ...status });
  });
  router.post('/api/telegram/link', async (_req, res) => {
    if (!bot) throw new HttpError(503, 'telegram-disabled');
    const { code, expiresAt } = await createLinkCode(db, accountOf(res.locals), new Date());
    res.status(201).json({ url: `https://t.me/${bot.username}?start=${code}`, expiresAt: expiresAt.toISOString() });
  });
  router.delete('/api/telegram/link', async (_req, res) => {
    await unlinkTelegram(db, accountOf(res.locals));
    res.status(204).end();
  });

  router.get('/api/banners', async (_req, res) => {
    res.json({ items: await bannersFor(db, accountOf(res.locals), new Date()) });
  });
  router.post('/api/banners/:id/dismiss', async (req, res) => {
    const id = req.params.id;
    if (!isBannerId(id)) throw new HttpError(404, 'not-found');
    await dismissBanner(db, accountOf(res.locals), id, new Date());
    res.status(204).end();
  });
  return router;
}
