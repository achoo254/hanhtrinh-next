/**
 * The "Nhắc nhở Telegram" section of /profile (`#reminders`, where the bot and the banners link to): what the bot
 * sends, then the link state. Linking asks the server for a one-time code and shows the t.me link to click; while
 * that code is open the section looks again every 5 seconds, for up to 10 minutes, and stops once the link is made.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { ApiError } from '../api';
import { saigonDate } from '../art/art-error-message';
import { brand } from '../brand';
import { errorMessage } from '../career/api-error-message';
import { formatDate } from '../career/format-date';
import { useLoader } from '../career/use-loader';
import { LoadState } from '../components/career-page';
import { useI18n, type Translate } from '../i18n';
import { createLinkCode, getTelegramStatus, unlinkTelegram, type TelegramLinkCode, type TelegramStatus } from './reminders-api';

/** How often the status is read again while a link code is open. */
export const LINK_POLL_MS = 5_000;
/** How long a link code stays open: the server's lifetime of a code. */
export const LINK_CODE_MS = 10 * 60_000;

const SECTION_ID = 'reminders';

function reminderError(error: unknown, t: Translate): string {
  return error instanceof ApiError && error.code === 'telegram-disabled' ? t('reminders.disabled') : errorMessage(error, t);
}

function TelegramControls({ status, changed }: { readonly status: TelegramStatus; readonly changed: () => void }): ReactNode {
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<TelegramLinkCode | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  // While a code is open, look for the link every few seconds; give up when the code's lifetime is over.
  useEffect(() => {
    if (!code) return undefined;
    let live = true;
    const deadline = Date.now() + LINK_CODE_MS;
    const timer = setInterval(() => {
      if (Date.now() >= deadline) {
        clearInterval(timer);
        setCode(null);
        setNote(t('reminders.expired'));
        return;
      }
      getTelegramStatus().then(
        (next) => {
          if (!live || !next.linked) return;
          clearInterval(timer);
          setCode(null);
          changed();
        },
        // A failed look is retried at the next tick.
        () => undefined,
      );
    }, LINK_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [code, changed, t]);

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setNote(null);
    setFailure(null);
    try {
      await action();
    } catch (error) {
      setFailure(reminderError(error, t));
    } finally {
      setBusy(false);
    }
  };

  const link = (): Promise<void> =>
    run(async () => {
      setCode(null);
      setCode(await createLinkCode());
    });

  const unlink = (): Promise<void> =>
    run(async () => {
      await unlinkTelegram();
      setNote(t('reminders.unlinked'));
      changed();
    });

  const expiry = code ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(code.expiresAt)) : '';

  return (
    <div className="shell-card editor reminders-panel" data-id="reminders-panel">
      {!status.enabled ? (
        <p className="notice" data-id="reminders-disabled">
          {t('reminders.disabled')}
        </p>
      ) : status.linked ? (
        <>
          <p data-id="reminders-linked">
            {status.linkedAt ? t('reminders.linked', { date: formatDate(saigonDate(status.linkedAt), locale) }) : t('reminders.linkedNoDate')}
          </p>
          <button type="button" className="shell-btn btn-secondary" disabled={busy} onClick={() => void unlink()} data-id="reminders-unlink">
            {t('reminders.unlink')}
          </button>
        </>
      ) : (
        <>
          {status.lost ? (
            <p className="notice notice-warning" data-id="reminders-lost">
              {t('reminders.lost')}
            </p>
          ) : (
            <p data-id="reminders-not-linked">{t('reminders.notLinked')}</p>
          )}
          <button type="button" className="shell-btn shell-btn-primary" disabled={busy} onClick={() => void link()} data-id="reminders-link">
            {t('reminders.link')}
          </button>
          {code ? (
            <div className="reminders-code" data-id="reminders-code">
              <a className="shell-btn btn-secondary" href={code.url} target="_blank" rel="noopener" data-id="reminders-open">
                {t('reminders.open')}
              </a>
              <p className="field-hint" data-id="reminders-expiry">
                {t('reminders.openHint', { time: expiry })}
              </p>
            </div>
          ) : null}
        </>
      )}
      {note ? (
        <p className="notice" role="status" data-id="reminders-note">
          {note}
        </p>
      ) : null}
      {failure ? (
        <p className="form-error" role="alert" data-id="reminders-error">
          {failure}
        </p>
      ) : null}
    </div>
  );
}

export function TelegramReminders(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(getTelegramStatus);
  const { hash } = useLocation();
  const section = useRef<HTMLElement>(null);
  const ready = loaded.state === 'ready';
  // The page renders after its data loads, so the browser's own jump to `#reminders` finds nothing: do it here.
  useEffect(() => {
    const element = section.current;
    if (ready && hash === `#${SECTION_ID}` && element && typeof element.scrollIntoView === 'function') element.scrollIntoView();
  }, [ready, hash]);
  return (
    <section className="reminders-section" id={SECTION_ID} ref={section} aria-labelledby="reminders-title" data-id="reminders-section">
      <h2 className="section-title" id="reminders-title">
        {t('reminders.title')}
      </h2>
      <p className="page-lede">{t('reminders.lede', { app: brand.appName })}</p>
      <ul className="reminders-list" data-id="reminders-what">
        <li>{t('reminders.quarter')}</li>
        <li>{t('reminders.newYear')}</li>
        <li>{t('reminders.noMoney')}</li>
      </ul>
      {loaded.state === 'ready' ? <TelegramControls status={loaded.data} changed={reload} /> : <LoadState loaded={loaded} onRetry={reload} />}
    </section>
  );
}
