/**
 * The app's own Telegram bot, through the Bot API over fetch (as auth-next/src/telegram/bot-client.ts). The token is
 * part of every request URL, so errors name the method and status only, never the URL. A 403 means the person blocked
 * the bot (or left the chat): `TelegramBlockedError`, so the caller removes the link.
 */

export interface TelegramBotConfig {
  readonly token: string;
  /** Bot username without @, for the t.me deep link. */
  readonly username: string;
  /** The `secret_token` given to setWebhook; Telegram sends it back in a header. */
  readonly webhookSecret: string;
  readonly apiBaseUrl: string;
}

export interface TelegramButton {
  readonly text: string;
  readonly url: string;
}

export interface TelegramBot {
  readonly username: string;
  readonly webhookSecret: string;
  sendMessage(chatId: string, text: string, button?: TelegramButton): Promise<void>;
}

export class TelegramApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'TelegramApiError';
  }
}

export class TelegramBlockedError extends TelegramApiError {
  constructor(method: string) {
    super(`Telegram ${method} answered 403: the chat blocked the bot`, 403);
    this.name = 'TelegramBlockedError';
  }
}

export function createTelegramBot(config: TelegramBotConfig): TelegramBot {
  const call = async (method: string, body: object): Promise<void> => {
    let response: Response;
    try {
      response = await fetch(`${config.apiBaseUrl}/bot${config.token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new TelegramApiError(`Telegram ${method} failed: ${error instanceof Error ? error.name : 'unknown'}`, 0);
    }
    if (response.status === 403) throw new TelegramBlockedError(method);
    const parsed: unknown = await response.json().catch(() => null);
    const ok = typeof parsed === 'object' && parsed !== null && 'ok' in parsed && parsed.ok === true;
    if (!response.ok || !ok) throw new TelegramApiError(`Telegram ${method} answered HTTP ${response.status}`, response.status);
  };
  return {
    username: config.username,
    webhookSecret: config.webhookSecret,
    sendMessage(chatId, text, button) {
      return call('sendMessage', {
        chat_id: chatId,
        text,
        link_preview_options: { is_disabled: true },
        ...(button ? { reply_markup: { inline_keyboard: [[{ text: button.text, url: button.url }]] } } : {}),
      });
    },
  };
}
