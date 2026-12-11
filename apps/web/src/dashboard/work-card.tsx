/**
 * The dashboard's "Work in progress" card: what the person is doing now (at most five, the rest counted), how many are
 * paused, and a link to /work. It loads on its own, so a failure here leaves the rest of the dashboard standing.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useLoader } from '../career/use-loader';
import { LoadState } from '../components/career-page';
import { useI18n } from '../i18n';
import { workItemsApi, type WorkItem } from '../work/work-items-api';

const SHOWN = 5;
const loadWork = (): Promise<WorkItem[]> => workItemsApi.list();

export function WorkCard(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(loadWork);
  const doing = loaded.state === 'ready' ? loaded.data.filter((item) => item.status === 'doing') : [];
  const paused = loaded.state === 'ready' ? loaded.data.filter((item) => item.status === 'paused').length : 0;
  return (
    <section className="shell-card plan-card" data-id="work-card" aria-labelledby="work-card-title">
      <h2 className="card-title" id="work-card-title">
        {t('work.card.title')}
      </h2>
      {loaded.state !== 'ready' ? (
        <LoadState loaded={loaded} onRetry={reload} />
      ) : doing.length === 0 && paused === 0 ? (
        <p className="records-empty">
          {t('work.card.empty')}{' '}
          <Link to="/work/items" data-id="work-card-add">
            {t('work.card.add')}
          </Link>
        </p>
      ) : (
        <>
          <ul className="plan-list">
            {doing.slice(0, SHOWN).map((item) => (
              <li key={item.id} data-id="work-card-item">
                <p className="plan-item-title">{item.title ?? t('work.unreadable')}</p>
              </li>
            ))}
          </ul>
          <p className="record-meta">
            {[doing.length > SHOWN ? t('work.card.more', { count: doing.length - SHOWN }) : null, paused > 0 ? t('work.card.paused', { count: paused }) : null]
              .filter((part): part is string => part !== null)
              .join(' · ')}
          </p>
          <Link to="/work" data-id="work-card-open">
            {t('work.card.open')}
          </Link>
        </>
      )}
    </section>
  );
}
