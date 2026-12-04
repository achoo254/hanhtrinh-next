/**
 * The reminders due now, as banners at the top of the dashboard (docs/reminders.md): review the roadmap at the end
 * of a quarter, close last year's income in January, link Telegram again after the bot was blocked. Closing one
 * dismisses it for good on the server. Banners that cannot be read show nothing: the dashboard never depends on them.
 */
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../career/api-error-message';
import { useLoader } from '../career/use-loader';
import { useI18n } from '../i18n';
import { dismissBanner, getBanners, type Banner } from './reminders-api';

function BannerBody({ banner }: { readonly banner: Banner }): ReactNode {
  const { t } = useI18n();
  switch (banner.kind) {
    case 'quarter-review':
      return (
        <>
          <span>{t('banners.quarterReview', { quarter: banner.quarter, year: banner.year })}</span>
          <Link to="/roadmap" data-id="banner-roadmap">
            {t('banners.openRoadmap')}
          </Link>
        </>
      );
    case 'new-year':
      return (
        <>
          <span>{t('banners.newYear', { year: banner.year, prev: banner.year - 1 })}</span>
          <Link to="/income" data-id="banner-income">
            {t('banners.openIncome', { prev: banner.year - 1 })}
          </Link>
          <Link to="/roadmap" data-id="banner-roadmap">
            {t('banners.setGoals')}
          </Link>
        </>
      );
    case 'intel-hot':
      return (
        <>
          <span>{t('banners.intelHot')}</span>
          <Link to="/intel" data-id="banner-intel">
            {t('banners.openIntel')}
          </Link>
        </>
      );
    case 'telegram-lost':
      return (
        <>
          <span>{t('banners.telegramLost')}</span>
          <Link to="/profile#reminders" data-id="banner-relink">
            {t('banners.relink')}
          </Link>
        </>
      );
  }
}

function ReminderBanner({ banner, dismissed }: { readonly banner: Banner; readonly dismissed: () => void }): ReactNode {
  const { t } = useI18n();
  const textId = useId();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const close = async (): Promise<void> => {
    setBusy(true);
    setFailure(null);
    try {
      await dismissBanner(banner.id);
      dismissed();
    } catch (error) {
      setFailure(errorMessage(error, t));
      setBusy(false);
    }
  };

  return (
    <li className="notice reminder-banner" data-id="reminder-banner" data-kind={banner.kind}>
      <p className="reminder-banner-text" id={textId}>
        <BannerBody banner={banner} />
      </p>
      <button
        type="button"
        className="shell-btn btn-secondary reminder-banner-close"
        aria-label={t('banners.close')}
        aria-describedby={textId}
        disabled={busy}
        onClick={() => void close()}
        data-id="reminder-banner-close"
      >
        ×
      </button>
      {failure ? (
        <p className="form-error reminder-banner-error" role="alert" data-id="reminder-banner-error">
          {failure}
        </p>
      ) : null}
    </li>
  );
}

export function ReminderBanners(): ReactNode {
  const { t } = useI18n();
  const { loaded } = useLoader(getBanners);
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  if (loaded.state !== 'ready') return null;
  const open = loaded.data.filter((banner) => !closed.has(banner.id));
  if (open.length === 0) return null;
  return (
    <section className="reminder-banners" aria-label={t('banners.label')} data-id="reminder-banners">
      <ul>
        {open.map((banner) => (
          <ReminderBanner key={banner.id} banner={banner} dismissed={() => setClosed((prev) => new Set(prev).add(banner.id))} />
        ))}
      </ul>
    </section>
  );
}
