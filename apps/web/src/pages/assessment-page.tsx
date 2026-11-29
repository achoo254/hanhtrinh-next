/**
 * /assessment ("Năng lực"): the skill assessments the person's own AI wrote over MCP (docs/assessments.md). None yet:
 * how to run one. Otherwise the latest by default, any older one from the history: its header (role, date, the model
 * the AI named, summary), the domains chart overlaid with the assessment before it, the judgement per domain, strengths
 * and gaps, the recommendations by priority with their actions, and the trends with their sources.
 */
import { useCallback, useState, type ReactNode } from 'react';
import { saigonDate } from '../art/art-error-message';
import { AssessmentEmpty } from '../assessment/assessment-empty';
import { getAssessment, listAssessments, type Assessment, type AssessmentHead, type Recommendation } from '../assessment/assessment-api';
import { DomainList, PointColumns, TrendList } from '../assessment/assessment-sections';
import { DomainsChart } from '../assessment/domains-chart';
import { RecommendationCard } from '../assessment/recommendation-card';
import { formatDate } from '../career/format-date';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { useI18n } from '../i18n';

/** Most important first; the server's order otherwise. */
const byPriority = (items: readonly Recommendation[]): Recommendation[] => [...items].sort((a, b) => a.priority - b.priority);

function History({ heads, selected, onSelect }: { readonly heads: readonly AssessmentHead[]; readonly selected: string; readonly onSelect: (id: string) => void }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <nav className="assessment-history" aria-labelledby="assessment-history-title" data-id="assessment-history">
      <h2 className="nested-title" id="assessment-history-title">
        {t('assessment.history.title')}
      </h2>
      <ul className="history-list">
        {heads.map((head, i) => (
          <li key={head.id}>
            <button
              type="button"
              className={head.id === selected ? 'shell-btn btn-small history-item history-item-current' : 'shell-btn btn-secondary btn-small history-item'}
              aria-current={head.id === selected ? 'true' : undefined}
              onClick={() => onSelect(head.id)}
              data-id="assessment-history-item"
            >
              {formatDate(saigonDate(head.createdAt), locale)} · {head.role}
              {i === 0 ? ` · ${t('assessment.history.latest')}` : ''}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Recommendations({ assessment }: { readonly assessment: Assessment }): ReactNode {
  const { t } = useI18n();
  const [items, setItems] = useState<Recommendation[]>(() => byPriority(assessment.recommendations));
  const replace = (updated: Recommendation): void => setItems((current) => current.map((r) => (r.id === updated.id ? updated : r)));
  return (
    <section className="records" data-id="assessment-recommendations" aria-labelledby="assessment-recs-title">
      <h2 className="section-title" id="assessment-recs-title">
        {t('assessment.recs.title')}
      </h2>
      <p className="page-lede">{t('assessment.recs.lede')}</p>
      <ul className="record-list">
        {items.map((r) => (
          <RecommendationCard key={r.id} recommendation={r} onChange={replace} />
        ))}
      </ul>
    </section>
  );
}

function AssessmentReport({ assessment, previous }: { readonly assessment: Assessment; readonly previous: AssessmentHead | null }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <article className="assessment-report" data-id="assessment-report" aria-labelledby="assessment-role">
      <header className="shell-card editor assessment-head" data-id="assessment-head">
        <h2 className="card-title" id="assessment-role" data-id="assessment-role">
          {assessment.role}
        </h2>
        <p className="record-meta">
          <span data-id="assessment-date">{t('assessment.date', { date: formatDate(saigonDate(assessment.createdAt), locale) })}</span>
          <span data-id="assessment-model">{t('assessment.model', { model: assessment.model })}</span>
        </p>
        <p className="record-desc" data-id="assessment-summary">
          {assessment.summary}
        </p>
      </header>
      <DomainsChart assessment={assessment} previous={previous} />
      <DomainList domains={assessment.domains} />
      <PointColumns points={assessment.points} />
      <Recommendations assessment={assessment} />
      <TrendList trends={assessment.trends} createdAt={assessment.createdAt} />
    </article>
  );
}

/** One assessment, loaded by id; remounted (key) for another id, so it never shows the old one while loading. */
function AssessmentView({ id, previous }: { readonly id: string; readonly previous: AssessmentHead | null }): ReactNode {
  const load = useCallback(() => getAssessment(id), [id]);
  const { loaded, reload } = useLoader(load);
  return loaded.state === 'ready' ? <AssessmentReport assessment={loaded.data} previous={previous} /> : <LoadState loaded={loaded} onRetry={reload} />;
}

function Assessments({ heads }: { readonly heads: readonly AssessmentHead[] }): ReactNode {
  const [selected, setSelected] = useState<string | null>(null);
  const index = Math.max(0, heads.findIndex((h) => h.id === selected));
  const current = heads[index];
  if (!current) return null;
  return (
    <div className="assessment-layout">
      {heads.length > 1 ? <History heads={heads} selected={current.id} onSelect={setSelected} /> : null}
      <AssessmentView key={current.id} id={current.id} previous={heads[index + 1] ?? null} />
    </div>
  );
}

export function AssessmentPage(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(listAssessments);
  return (
    <CareerPage id="assessment" title={t('assessment.title')} lede={t('assessment.lede')}>
      {loaded.state !== 'ready' ? (
        <LoadState loaded={loaded} onRetry={reload} />
      ) : loaded.data.length === 0 ? (
        <AssessmentEmpty />
      ) : (
        <Assessments heads={loaded.data} />
      )}
    </CareerPage>
  );
}
