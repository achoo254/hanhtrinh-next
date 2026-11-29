/**
 * The dashboard's "Đề xuất mới" card: how many recommendations of the skill assessments are still new, linking to
 * /assessment. It loads on its own and shows nothing while loading, when there are none, or when the call fails, so
 * it can never break the dashboard.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useLoader } from '../career/use-loader';
import { useI18n } from '../i18n';
import { listRecommendations } from './assessment-api';

const countNew = async (): Promise<number> => (await listRecommendations('new')).length;

export function NewRecommendationsCard(): ReactNode {
  const { t } = useI18n();
  const { loaded } = useLoader(countNew);
  if (loaded.state !== 'ready' || loaded.data === 0) return null;
  return (
    <section className="shell-card plan-card new-recommendations" data-id="new-recommendations" aria-labelledby="new-recommendations-title">
      <h2 className="card-title" id="new-recommendations-title">
        {t('assessment.card.title')}
      </h2>
      <p className="record-line" data-id="new-recommendations-count">
        {t('assessment.card.count', { count: loaded.data })}
      </p>
      <Link to="/assessment" data-id="new-recommendations-open">
        {t('assessment.card.open')}
      </Link>
    </section>
  );
}
