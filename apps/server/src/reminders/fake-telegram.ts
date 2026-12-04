/** A fake Telegram Bot API for the tests: records sendMessage, and answers 403 for the chats listed in `blocked`. */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

export interface Sent {
  chatId: string;
  text: string;
  button?: { text: string; url: string };
}

export async function startFakeTelegram(): Promise<{ url: string; sent: Sent[]; blocked: Set<string>; close(): Promise<void> }> {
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
