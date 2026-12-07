/**
 * The read-only parts of an assessment: the judgement of each domain, the strengths and gaps side by side, and the
 * trends with their dated sources. Evidence shows as chips naming the kind of record ("Công việc", "Kỹ năng"…) and
 * linking to the page that lists it; the records themselves are not fetched.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { saigonDate } from '../art/art-error-message';
import { formatDate } from '../career/format-date';
import { useI18n } from '../i18n';
import type { Domain, Evidence, EvidenceType, Point, PointType, Source, Trend } from './assessment-api';

/** The page that lists each kind of record (achievements sit under their job). */
export const EVIDENCE_PATHS: Readonly<Record<EvidenceType, string>> = {
  position: '/positions',
  achievement: '/positions',
  skill: '/skills',
  certification: '/certifications',
};

/** The id of a domain's judgement card, the target of its row in the chart above. */
export const domainAnchor = (index: number): string => `assessment-domain-${index + 1}`;

export function EvidenceChips({ evidence }: { readonly evidence: readonly Evidence[] }): ReactNode {
  const { t } = useI18n();
  if (evidence.length === 0) return null;
  return (
    <p className="evidence" data-id="evidence">
      <span className="evidence-label">{t('assessment.evidence')}:</span>
      {evidence.map((e, i) => (
        <Link key={`${i}-${e.id}`} to={EVIDENCE_PATHS[e.type]} className="evidence-chip" data-id={`evidence-${e.type}`}>
          {t(`assessment.evidence.${e.type}`)}
        </Link>
      ))}
    </p>
  );
}

export function DomainList({ domains }: { readonly domains: readonly Domain[] }): ReactNode {
  const { t } = useI18n();
  return (
    <section className="records" data-id="assessment-domains" aria-labelledby="assessment-domains-title">
      <h2 className="section-title" id="assessment-domains-title">
        {t('assessment.domains.title')}
      </h2>
      <ul className="record-list">
        {domains.map((d, i) => (
          <li key={`${i}-${d.name}`} id={domainAnchor(i)} className="shell-card record assessment-domain" data-id="assessment-domain">
            <h3 className="record-title">
              {d.name} <span className="badge">{t('assessment.level', { level: d.level })}</span>
            </h3>
            <p className="record-desc">{d.judgement}</p>
            <EvidenceChips evidence={d.evidence} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function PointColumn({ type, points }: { readonly type: PointType; readonly points: readonly Point[] }): ReactNode {
  const { t } = useI18n();
  const titleId = `assessment-${type}-title`;
  const mine = points.filter((p) => p.type === type);
  return (
    <section className="shell-card point-column" data-id={`assessment-${type}s`} aria-labelledby={titleId}>
      <h2 className="card-title" id={titleId}>
        {t(type === 'strength' ? 'assessment.strengths' : 'assessment.gaps')}
      </h2>
      {mine.length === 0 ? (
        <p className="records-empty">{t('assessment.points.empty')}</p>
      ) : (
        <ul className="point-list">
          {mine.map((p, i) => (
            <li key={i} data-id={`assessment-${type}`}>
              <p className="record-line">
                {p.text}
                {p.domain ? <span className="badge badge-muted point-domain">{p.domain}</span> : null}
              </p>
              <EvidenceChips evidence={p.evidence} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PointColumns({ points }: { readonly points: readonly Point[] }): ReactNode {
  return (
    <div className="point-columns" data-id="assessment-points">
      <PointColumn type="strength" points={points} />
      <PointColumn type="gap" points={points} />
    </div>
  );
}

/** An outside link: a new tab, without handing this page to it. */
export function ExternalLink({ href, children, id }: { readonly href: string; readonly children: ReactNode; readonly id: string }): ReactNode {
  const { t } = useI18n();
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" data-id={id}>
      {children}
      <span className="shell-sr-only"> {t('assessment.newTab')}</span>
    </a>
  );
}

function SourceItem({ source }: { readonly source: Source }): ReactNode {
  const { locale } = useI18n();
  return (
    <li data-id="trend-source">
      <ExternalLink href={source.url} id="trend-source-link">
        {source.title}
      </ExternalLink>{' '}
      <span className="record-sub">· {formatDate(source.publishedOn, locale)}</span>
    </li>
  );
}

export function TrendList({ trends, createdAt }: { readonly trends: readonly Trend[]; readonly createdAt: string }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <section className="records" data-id="assessment-trends" aria-labelledby="assessment-trends-title">
      <h2 className="section-title" id="assessment-trends-title">
        {t('assessment.trends.title')}
      </h2>
      <p className="page-lede" data-id="assessment-trends-disclaimer">
        {t('assessment.trends.disclaimer', { date: formatDate(saigonDate(createdAt), locale) })}
      </p>
      <ul className="record-list">
        {trends.map((trend, i) => (
          <li key={`${i}-${trend.name}`} className="shell-card record" data-id="assessment-trend">
            <h3 className="record-title">
              {trend.name}{' '}
              <span className={trend.relevance === 'low' ? 'badge badge-muted' : 'badge'} data-id="trend-relevance">
                {t(`assessment.relevance.${trend.relevance}`)}
              </span>
            </h3>
            <p className="record-desc">{trend.note}</p>
            <div className="trend-sources">
              <h4 className="nested-title">{t('assessment.sources')}</h4>
              <ul className="link-list">
                {trend.sources.map((source, j) => (
                  <SourceItem key={`${j}-${source.url}`} source={source} />
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
