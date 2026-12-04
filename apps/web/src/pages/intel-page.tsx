/**
 * /intel ("Tình báo"): the security news the person's own machine read in the groups they chose and judged relevant
 * (docs/intel.md). Three parts: hot news, news about the person's own names, trends worth knowing. Every item says how
 * far to trust it and how many groups named it. The text comes from strangers, so it is plain text, never a link or
 * markup, and a reminder says so.
 */
import { useState, type ReactNode } from 'react';
import { errorMessage } from '../career/api-error-message';
import { formatDate } from '../career/format-date';
import { useLoader } from '../career/use-loader';
import { saigonDate } from '../art/art-error-message';
import { CareerPage, LoadState } from '../components/career-page';
import { useI18n } from '../i18n';
import { listIntel, markAllIntelRead, markIntelRead, removeIntel, type IntelItem } from '../intel/intel-api';

function IntelCard({ item, changed }: { readonly item: IntelItem; readonly changed: () => void }): ReactNode {
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setFailure(null);
    try {
      await action();
      changed();
    } catch (error) {
      setFailure(errorMessage(error, t));
      setBusy(false);
    }
  };
  return (
    <li className="shell-card record intel-item" data-id="intel-item" data-band={item.band} data-read={item.read}>
      <div className="record-main">
        <div className="record-body">
          <p className="record-meta">
            <span className="intel-trust" data-trust={item.trust}>
              {t(item.trust === 'sourced' ? 'intel.trust.sourced' : 'intel.trust.unverified')}
            </span>
            <span>{formatDate(saigonDate(item.lastSeenAt), locale)}</span>
            {item.chatCount > 1 ? <span>{t('intel.groups', { count: item.chatCount })}</span> : null}
          </p>
          <p className="intel-text" data-id="intel-text">
            {item.text ?? t('intel.unreadable')}
          </p>
          {item.cves.length > 0 || item.entities.length > 0 ? (
            <ul className="intel-tags" aria-label={t('intel.title')}>
              {[...item.cves, ...item.entities].map((tag) => (
                <li key={tag} className="intel-tag">
                  {tag}
                </li>
              ))}
            </ul>
          ) : null}
          {item.linkHosts.length > 0 ? <p className="record-meta">{t('intel.hosts', { hosts: item.linkHosts.join(', ') })}</p> : null}
          {failure ? (
            <p className="field-error" role="alert">
              {failure}
            </p>
          ) : null}
        </div>
        <div className="record-actions">
          {item.read ? (
            <span className="record-meta">{t('intel.read')}</span>
          ) : (
            <button type="button" className="shell-btn btn-secondary btn-small" disabled={busy} onClick={() => void run(() => markIntelRead(item.id))} data-id="intel-mark-read">
              {t('intel.markRead')}
            </button>
          )}
          <button type="button" className="shell-btn btn-secondary btn-small" aria-label={t('intel.removeLabel')} disabled={busy} onClick={() => void run(() => removeIntel(item.id))} data-id="intel-remove">
            {t('intel.remove')}
          </button>
        </div>
      </div>
    </li>
  );
}

function IntelGroup({ id, title, none, items, changed }: { readonly id: string; readonly title: string; readonly none: string; readonly items: readonly IntelItem[]; readonly changed: () => void }): ReactNode {
  return (
    <section className="records" data-id={id} aria-labelledby={`${id}-title`}>
      <h2 className="section-title" id={`${id}-title`}>
        {title} ({items.length})
      </h2>
      {items.length === 0 ? (
        <p className="muted">{none}</p>
      ) : (
        <ul className="record-list">
          {items.map((item) => (
            <IntelCard key={item.id} item={item} changed={changed} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Intel({ items, reload }: { readonly items: readonly IntelItem[]; readonly reload: () => void }): ReactNode {
  const { t } = useI18n();
  const hot = items.filter((i) => i.band === 'hot');
  const own = items.filter((i) => i.band === 'digest' && i.category === 'own');
  const trends = items.filter((i) => i.band === 'digest' && i.category === 'trend');
  return (
    <>
      <p className="notice" role="note" data-id="intel-untrusted">
        {t('intel.untrusted')}
      </p>
      <IntelGroup id="intel-hot" title={t('intel.hot')} none={t('intel.hotNone')} items={hot} changed={reload} />
      <IntelGroup id="intel-own" title={t('intel.digest')} none={t('intel.digestNone')} items={own} changed={reload} />
      <IntelGroup id="intel-trend" title={t('intel.trend')} none={t('intel.trendNone')} items={trends} changed={reload} />
    </>
  );
}

export function IntelPage(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(listIntel);
  const [busy, setBusy] = useState(false);
  const markAll = async (): Promise<void> => {
    setBusy(true);
    try {
      await markAllIntelRead();
      reload();
    } finally {
      setBusy(false);
    }
  };
  const hasUnread = loaded.state === 'ready' && loaded.data.some((i) => !i.read);
  return (
    <CareerPage
      id="intel"
      title={t('intel.title')}
      lede={t('intel.lede')}
      actions={
        hasUnread ? (
          <button type="button" className="shell-btn btn-secondary" disabled={busy} onClick={() => void markAll()} data-id="intel-mark-all">
            {t('intel.markAllRead')}
          </button>
        ) : undefined
      }
    >
      {loaded.state !== 'ready' ? (
        <LoadState loaded={loaded} onRetry={reload} />
      ) : loaded.data.length === 0 ? (
        <div className="shell-card editor" data-id="intel-empty">
          <h2 className="card-title">{t('intel.empty.title')}</h2>
          <p>{t('intel.empty.body')}</p>
        </div>
      ) : (
        <Intel items={loaded.data} reload={reload} />
      )}
    </CareerPage>
  );
}
