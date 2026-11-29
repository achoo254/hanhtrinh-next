/**
 * Reminders end to end on PGlite with a stand-in for the Telegram Bot API: when periods fall (Vietnam time), linking
 * a chat through the webhook with a one-time code, the job sending each period once and never an amount, a blocked
 * bot unlinking the chat and raising a banner, and banners closed for good.
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { telegramLinks } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { apiRequest, startTestApp, type TestApp } from '../test-support';
import { runReminders } from './reminder-job';
import { bannerPeriods, duePeriod, newYearPeriod, periodOfDay, quarterPeriod } from './reminder-periods';
import { createTelegramBot, type TelegramBot } from './telegram-bot';

const SECRET = 'w'.repeat(40);
/** Instants of Vietnamese wall-clock times (UTC+7). */
const saigon = (local: string): Date => new Date(`${local}+07:00`);

interface Sent {
  chatId: string;
  text: string;
  button?: { text: string; url: string };
}

/** A fake Bot API: records sendMessage, and answers 403 for the chats listed in `blocked`. */
async function startFakeTelegram(): Promise<{ url: string; sent: Sent[]; blocked: Set<string>; close(): Promise<void> }> {
  const sent: Sent[] = [];
  const blocked = new Set<string>();
  const app = express();
  app.post('/bot:token/sendMessage', express.json(), (req, res) => {
    const body = req.body as { chat_id: string; text: string; reply_markup?: { inline_keyboard: { text: string; url: string }[][] } };
    if (blocked.has(String(body.chat_id))) {
      res.status(403).json({ ok: false, description: 'Forbidden: bot was blocked by the user' });
      return;
    }
    sent.push({ chatId: String(body.chat_id), text: body.text, ...(body.reply_markup ? { button: body.reply_markup.inline_keyboard[0]?.[0] } : {}) });
    res.json({ ok: true, result: {} });
  });
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, sent, blocked, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

let telegram: Awaited<ReturnType<typeof startFakeTelegram>>;
let bot: TelegramBot;
let app: TestApp;

beforeAll(async () => {
  telegram = await startFakeTelegram();
  const config = { token: `123456:${'a'.repeat(35)}`, username: 'hanhtrinh_test_bot', webhookSecret: SECRET, apiBaseUrl: telegram.url };
  bot = createTelegramBot(config);
  app = await startTestApp({ telegram: config });
});
afterAll(async () => {
  await app.close();
  await telegram.close();
});
beforeEach(() => {
  telegram.sent.length = 0;
  telegram.blocked.clear();
});

const webhook = (text: string, chatId = 777, type = 'private', secret = SECRET) =>
  app.http().post('/api/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', secret).send({ update_id: 1, message: { message_id: 1, text, chat: { id: chatId, type } } });

/** Links a chat to a fresh account through the real flow: link code from the API, then /start <code> to the webhook. */
async function linkedAccount(sub: string, chatId: number): Promise<{ accountId: string; cookie: string }> {
  const who = await app.signIn(sub);
  const made = await apiRequest(app, who.cookie, 'POST', '/api/telegram/link');
  expect(made.status).toBe(201);
  const code = new URL((made.body as { url: string }).url).searchParams.get('start') ?? '';
  expect((await webhook(`/start ${code}`, chatId)).status).toBe(200);
  return who;
}

describe('reminder periods', () => {
  it('fall on the last day of each quarter and on 2 January, from 20:00 Vietnam time', () => {
    expect(periodOfDay('2026-12-31')).toEqual(quarterPeriod(2026, 4));
    expect(periodOfDay('2026-06-30')?.id).toBe('2026-Q2');
    expect(periodOfDay('2027-01-02')).toEqual(newYearPeriod(2027));
    expect(periodOfDay('2026-11-29')).toBeNull();
    expect(duePeriod(saigon('2026-12-31T19:59:00'))).toBeNull();
    expect(duePeriod(saigon('2026-12-31T20:00:00'))?.id).toBe('2026-Q4');
    expect(duePeriod(saigon('2026-12-31T23:59:00'))?.id).toBe('2026-Q4');
    // 20:00 Vietnam on 2 January is 13:00 UTC the same day.
    expect(duePeriod(new Date('2027-01-02T13:00:00Z'))?.id).toBe('2027-new-year');
    expect(duePeriod(saigon('2027-01-01T20:00:00'))).toBeNull();
  });

  it('show their banners for a while after their day', () => {
    expect(bannerPeriods(saigon('2027-01-05T08:00:00')).map((p) => p.id)).toEqual(['2027-new-year', '2026-Q4']);
    expect(bannerPeriods(saigon('2027-01-20T08:00:00')).map((p) => p.id)).toEqual(['2027-new-year']);
    expect(bannerPeriods(saigon('2026-11-29T08:00:00'))).toEqual([]);
  });
});

describe('linking Telegram', () => {
  it('links a private chat with a one-time code, refuses a used or wrong one, and unlinks with /stop', async () => {
    const who = await app.signIn('linker');
    expect((await apiRequest(app, who.cookie, 'GET', '/api/telegram')).body).toMatchObject({ enabled: true, botUsername: 'hanhtrinh_test_bot', linked: false, lost: false });
    const made = await apiRequest(app, who.cookie, 'POST', '/api/telegram/link');
    const url = new URL((made.body as { url: string }).url);
    expect(url.origin + url.pathname).toBe('https://t.me/hanhtrinh_test_bot');
    const code = url.searchParams.get('start') ?? '';

    expect((await webhook(`/start ${code}`, 555, 'group')).status).toBe(200);
    expect(telegram.sent).toEqual([]);
    expect((await webhook(`/start ${code}`, 555, 'private', 'wrong')).status).toBe(401);

    await webhook(`/start ${code}`, 555);
    expect(telegram.sent.at(-1)?.text).toContain('Đã liên kết');
    expect((await apiRequest(app, who.cookie, 'GET', '/api/telegram')).body).toMatchObject({ linked: true });

    await webhook(`/start ${code}`, 556);
    expect(telegram.sent.at(-1)?.text).toContain('không còn dùng được');
    expect(telegram.sent.at(-1)?.button?.url).toContain('/profile#reminders');

    await webhook('/stop', 555);
    expect(telegram.sent.at(-1)?.text).toContain('Đã gỡ liên kết');
    expect((await apiRequest(app, who.cookie, 'GET', '/api/telegram')).body).toMatchObject({ linked: false });
  });

  it('unlinks from the web, and needs a session', async () => {
    const who = await linkedAccount('web-unlink', 600);
    expect((await apiRequest(app, who.cookie, 'DELETE', '/api/telegram/link')).status).toBe(204);
    expect((await apiRequest(app, who.cookie, 'GET', '/api/telegram')).body).toMatchObject({ linked: false });
    expect((await app.http().get('/api/telegram')).status).toBe(401);
  });

  it('answers 503 for a link code without a bot', async () => {
    const off = await startTestApp();
    try {
      const who = await off.signIn('nobot');
      const res = await apiRequest(off, who.cookie, 'POST', '/api/telegram/link');
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: 'telegram-disabled' });
      expect((await apiRequest(off, who.cookie, 'GET', '/api/telegram')).body).toMatchObject({ enabled: false, botUsername: null });
    } finally {
      await off.close();
    }
  });
});

describe('the reminder job', () => {
  it('sends the period once per linked account, with no amount, only when it is due', async () => {
    const who = await linkedAccount('quarterly', 701);
    await apiRequest(app, who.cookie, 'PUT', '/api/income-years/2026', { netActual: 777666555 });
    const goal = await apiRequest(app, who.cookie, 'POST', '/api/goals', { horizon: 1, targetYear: 2026, title: 'Lên senior', kind: 'other' });
    const goalId = (goal.body as { id: string }).id;
    await apiRequest(app, who.cookie, 'POST', `/api/goals/${goalId}/milestones`, { title: 'Học Go', dueOn: '2026-12-15' });
    telegram.sent.length = 0;

    expect(await runReminders(app.handle.db, bot, saigon('2026-12-31T19:00:00'), 'App', 'https://app.test', { accountId: who.accountId })).toMatchObject({ period: null, sent: 0 });
    const due = saigon('2026-12-31T20:05:00');
    expect(await runReminders(app.handle.db, bot, due, 'App', 'https://app.test', { accountId: who.accountId })).toEqual({ period: '2026-Q4', sent: 1, blocked: 0, failed: 0 });
    const [message] = telegram.sent;
    expect(message?.chatId).toBe('701');
    expect(message?.text).toContain('quý 4 năm 2026');
    expect(message?.text).toContain('Còn 1 mốc chưa xong');
    expect(message?.text).not.toMatch(/777|666|555|đ\b|VND/);
    expect(message?.button).toEqual({ text: 'Xem roadmap', url: 'https://app.test/roadmap' });

    expect(await runReminders(app.handle.db, bot, due, 'App', 'https://app.test', { accountId: who.accountId })).toMatchObject({ sent: 0 });
    expect(telegram.sent).toHaveLength(1);

    const newYear = await runReminders(app.handle.db, bot, new Date(), 'App', 'https://app.test', { accountId: who.accountId, period: newYearPeriod(2027) });
    expect(newYear).toMatchObject({ period: '2027-new-year', sent: 1 });
    expect(telegram.sent.at(-1)?.text).toContain('chốt thu nhập năm 2026');
  });

  it('unlinks a chat that blocked the bot and shows a banner to link again, until closed', async () => {
    const who = await linkedAccount('blocker', 702);
    telegram.blocked.add('702');
    expect(await runReminders(app.handle.db, bot, new Date(), 'App', 'https://app.test', { accountId: who.accountId, period: quarterPeriod(2026, 3) })).toMatchObject({ sent: 0, blocked: 1 });
    const [link] = await app.handle.db.select().from(telegramLinks).where(eq(telegramLinks.accountId, who.accountId));
    expect(link).toMatchObject({ chatId: null });
    expect((await apiRequest(app, who.cookie, 'GET', '/api/telegram')).body).toMatchObject({ linked: false, lost: true });

    const banners = await apiRequest(app, who.cookie, 'GET', '/api/banners');
    expect((banners.body as { items: { id: string }[] }).items.map((b) => b.id)).toContain('telegram-lost');
    expect((await apiRequest(app, who.cookie, 'POST', '/api/banners/telegram-lost/dismiss')).status).toBe(204);
    expect((await apiRequest(app, who.cookie, 'GET', '/api/banners')).body).toEqual({ items: [] });
    expect((await apiRequest(app, who.cookie, 'POST', '/api/banners/whatever/dismiss')).status).toBe(404);
  });
});
