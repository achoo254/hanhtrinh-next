/**
 * /work: the overview of the person's work. Key figures on top, then two columns: what is happening now (today's focus,
 * the projects they carry, the work under way) and what to watch (late or blocked work, where the time went, what
 * needs following up). The same figures export as a self-contained HTML report.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../career/api-error-message';
import { positionsApi } from '../career/career-api';
import type { Position } from '../career/career-types';
import { formatDate, todayIso } from '../career/format-date';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { SelectField } from '../components/form-fields';
import { useI18n } from '../i18n';
import { workItemsApi, type WorkItem } from '../work/work-items-api';
import { STALLED_DAYS, TIME_RANGES, workOverview, type RiskItem, type TimeRange, type TimeShare, type WorkOverview } from '../work/work-overview';
import { downloadHtml, workReportHtml } from '../work/work-report';
import { followUpsApi, workTimeApi, type FollowUp, type WorkTimeEntry } from '../work/work-tracking-api';
import { formatAgo, formatDuration, WorkBadges, WorkTabs } from '../work/work-ui';

/** Rows a list shows before it only counts the rest. */
const SHOWN = 6;
/** How often an open, visible overview fetches again, so work the AI records shows up without a reload. */
const REFRESH_MS = 60_000;

interface WorkData {
  readonly items: WorkItem[];
  readonly time: WorkTimeEntry[];
  readonly followUps: FollowUp[];
  readonly positions: Position[];
}

const loadWorkData = async (): Promise<WorkData> => {
  const [items, time, followUps, positions] = await Promise.all([workItemsApi.list(), workTimeApi.list(), followUpsApi.list(), positionsApi.list()]);
  return { items, time, followUps, positions };
};

function useItemMeta(positions: readonly Position[]): (item: WorkItem) => string {
  const { t, locale } = useI18n();
  return (item) =>
    [
      item.project,
      positions.find((p) => p.id === item.positionId)?.title ?? null,
      item.dueOn ? t('work.dueMeta', { date: formatDate(item.dueOn, locale) }) : null,
    ]
      .filter((part): part is string => part !== null)
      .join(' · ');
}

function Stats({ overview }: { readonly overview: WorkOverview }): ReactNode {
  const { t } = useI18n();
  const { counts } = overview;
  return (
    <ul className="work-stats" data-id="work-stats">
      <li className="shell-card work-stat" data-id="work-stat-doing">
        <span className="work-stat-label">{t('work.stat.doing')}</span>
        <span className="work-stat-value">{counts.doing}</span>
        {counts.paused > 0 ? <span className="work-stat-note">{t('work.card.paused', { count: counts.paused })}</span> : null}
      </li>
      <li className="shell-card work-stat" data-id="work-stat-focus">
        <span className="work-stat-label">{t('work.stat.focus')}</span>
        <span className="work-stat-value">{counts.focus}</span>
      </li>
      <li className="shell-card work-stat" data-id="work-stat-risk" data-tone={counts.atRisk > 0 ? 'risk' : undefined}>
        <span className="work-stat-label">{t('work.stat.atRisk')}</span>
        <span className="work-stat-value">{counts.atRisk}</span>
      </li>
      <li className="shell-card work-stat" data-id="work-stat-follow-ups">
        <span className="work-stat-label">{t('work.stat.followUps')}</span>
        <span className="work-stat-value">{counts.openFollowUps}</span>
        {counts.overdueFollowUps > 0 ? (
          <span className="work-stat-note" data-tone="risk">
            {t('work.stat.overdue', { count: counts.overdueFollowUps })}
          </span>
        ) : null}
      </li>
      <li className="shell-card work-stat" data-id="work-stat-time">
        <span className="work-stat-label">{t('work.stat.time', { days: overview.range })}</span>
        <span className="work-stat-value">{formatDuration(overview.totalMinutes, t)}</span>
      </li>
    </ul>
  );
}

/** Picks or drops today's focus in one click. */
function FocusButton({ item, today, reload }: { readonly item: WorkItem; readonly today: string; readonly reload: () => void }): ReactNode {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const focused = item.focusOn === today;
  const name = item.title ?? t('work.unreadable');
  const toggle = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await workItemsApi.update(item.id, { focusOn: focused ? null : today });
      reload();
    } catch (caught) {
      setError(errorMessage(caught, t));
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="shell-btn btn-secondary btn-small"
        data-id={focused ? 'work-unfocus' : 'work-focus'}
        aria-label={focused ? t('work.ov.unfocusNamed', { name }) : t('work.ov.pickFocusNamed', { name })}
        disabled={busy}
        onClick={() => void toggle()}
      >
        {focused ? t('work.ov.unfocus') : t('work.ov.pickFocus')}
      </button>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}

function ItemRows({
  items,
  data,
  overview,
  reload,
  withFocus,
  empty,
  id,
}: {
  readonly items: readonly WorkItem[];
  readonly data: WorkData;
  readonly overview: WorkOverview;
  readonly reload: () => void;
  readonly withFocus: boolean;
  readonly empty: string;
  readonly id: string;
}): ReactNode {
  const { t } = useI18n();
  const metaOf = useItemMeta(data.positions);
  if (items.length === 0) return <p className="records-empty">{empty}</p>;
  return (
    <>
      <ul className="work-list" data-id={id}>
        {items.slice(0, SHOWN).map((item) => (
          <li key={item.id} className="work-row" data-id={`${id}-item`}>
            <div className="work-row-main">
              <p className="work-row-title">
                {item.title ?? t('work.unreadable')}
                <WorkBadges item={item} today={overview.today} />
              </p>
              {metaOf(item) ? <p className="work-row-meta">{metaOf(item)}</p> : null}
            </div>
            {withFocus ? <FocusButton item={item} today={overview.today} reload={reload} /> : null}
          </li>
        ))}
      </ul>
      {items.length > SHOWN ? (
        <p className="record-meta">
          {t('work.ov.more', { count: items.length - SHOWN })} · <Link to="/work/items">{t('work.ov.allItems')}</Link>
        </p>
      ) : null}
    </>
  );
}

function FocusSection({ data, overview, reload }: { readonly data: WorkData; readonly overview: WorkOverview; readonly reload: () => void }): ReactNode {
  const { t } = useI18n();
  const suggesting = overview.focus.length === 0 && overview.suggestedFocus.length > 0;
  return (
    <section className="shell-card work-section work-focus" data-id="work-focus" aria-labelledby="work-focus-title">
      <h2 className="card-title" id="work-focus-title">
        {t('work.ov.focus')}
      </h2>
      {overview.focus.length === 0 ? <p className="records-empty">{t('work.ov.focusEmpty')}</p> : null}
      {suggesting ? <p className="work-subtitle">{t('work.ov.suggested')}</p> : null}
      {overview.focus.length > 0 || suggesting ? (
        <ItemRows
          items={overview.focus.length > 0 ? overview.focus : overview.suggestedFocus}
          data={data}
          overview={overview}
          reload={reload}
          withFocus
          empty=""
          id="work-focus-list"
        />
      ) : null}
    </section>
  );
}

function ProjectsSection({ overview, now }: { readonly overview: WorkOverview; readonly now: number }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <section className="shell-card work-section" data-id="work-projects" aria-labelledby="work-projects-title">
      <h2 className="card-title" id="work-projects-title">
        {t('work.ov.projects')}
      </h2>
      {overview.projects.length === 0 ? (
        <p className="records-empty">{t('work.ov.projectsEmpty')}</p>
      ) : (
        <ul className="work-projects">
          {overview.projects.map((project) => (
            <li key={project.name ?? ''} className="work-project" data-id="work-project" data-active={project.active ? 'true' : undefined}>
              <p className="work-project-name">
                {project.name ?? t('work.ov.noProject')}
                {project.active ? (
                  <span className="work-badges">
                    <span className="badge badge-live" data-id="work-project-active">
                      {t('work.ov.projectActive')}
                    </span>
                  </span>
                ) : null}
              </p>
              <p className="work-row-meta">{t('work.ov.projectCounts', { doing: project.doing, paused: project.paused })}</p>
              {project.atRisk > 0 ? (
                <p className="work-row-meta">
                  <span className="badge badge-risk">{t('work.ov.projectRisk', { count: project.atRisk })}</span>
                </p>
              ) : null}
              <p className="work-row-meta">
                {[
                  project.minutes > 0 ? t('work.timeSpent', { duration: formatDuration(project.minutes, t), days: overview.range }) : null,
                  project.doneInRange > 0 ? t('work.ov.projectDone', { count: project.doneInRange, days: overview.range }) : null,
                ]
                  .filter((part): part is string => part !== null)
                  .join(' · ')}
              </p>
              {project.minutesToday > 0 || project.lastActiveAt !== null ? (
                <p className="work-row-meta" data-id="work-project-recent">
                  {[
                    project.minutesToday > 0 ? t('work.ov.projectToday', { duration: formatDuration(project.minutesToday, t) }) : null,
                    project.lastActiveAt !== null ? t('work.ov.projectUpdated', { ago: formatAgo(project.lastActiveAt, now, locale, t) }) : null,
                  ]
                    .filter((part): part is string => part !== null)
                    .join(' · ')}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function riskLabel(risk: RiskItem, reason: RiskItem['reasons'][number], t: ReturnType<typeof useI18n>['t']): string {
  if (reason === 'blocked') return t('work.risk.blocked');
  if (reason === 'late') return t('work.risk.late', { days: risk.daysLate ?? 0 });
  return t('work.risk.stalled', { days: STALLED_DAYS });
}

function RiskSection({ data, overview }: { readonly data: WorkData; readonly overview: WorkOverview }): ReactNode {
  const { t } = useI18n();
  const metaOf = useItemMeta(data.positions);
  return (
    <section className="shell-card work-section" data-id="work-risk" aria-labelledby="work-risk-title">
      <h2 className="card-title" id="work-risk-title">
        {t('work.ov.risk')}
      </h2>
      {overview.atRisk.length === 0 ? (
        <p className="records-empty">{t('work.ov.riskEmpty')}</p>
      ) : (
        <ul className="work-list">
          {overview.atRisk.slice(0, SHOWN).map((risk) => (
            <li key={risk.item.id} className="work-row" data-id="work-risk-item">
              <div className="work-row-main">
                <p className="work-row-title">
                  {risk.item.title ?? t('work.unreadable')}
                  <span className="work-badges">
                    {risk.reasons.map((reason) => (
                      <span key={reason} className={reason === 'blocked' ? 'badge badge-risk' : 'badge badge-warn'}>
                        {riskLabel(risk, reason, t)}
                      </span>
                    ))}
                  </span>
                </p>
                {metaOf(risk.item) ? <p className="work-row-meta">{metaOf(risk.item)}</p> : null}
                {risk.item.blocker ? <p className="work-blocker">{risk.item.blocker}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {overview.atRisk.length > SHOWN ? <p className="record-meta">{t('work.ov.more', { count: overview.atRisk.length - SHOWN })}</p> : null}
    </section>
  );
}

function Shares({ title, shares, none }: { readonly title: string; readonly shares: readonly TimeShare[]; readonly none: string }): ReactNode {
  const { t } = useI18n();
  return (
    <div className="work-col">
      <p className="work-subtitle">{title}</p>
      <ul className="work-shares">
        {shares.map((share) => (
          <li key={share.key ?? ''} className="work-share" data-id="work-share">
            <span className="work-share-label">{share.label ?? none}</span>
            <span className="work-share-figure">
              {formatDuration(share.minutes, t)} · {Math.round(share.share * 100)}%
            </span>
            <span className="work-share-bar" aria-hidden="true">
              <span className="work-share-fill" style={{ width: `${Math.max(2, Math.round(share.share * 100))}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TimeSection({ overview, range, setRange }: { readonly overview: WorkOverview; readonly range: TimeRange; readonly setRange: (range: TimeRange) => void }): ReactNode {
  const { t } = useI18n();
  return (
    <section className="shell-card work-section" data-id="work-time" aria-labelledby="work-time-title">
      <div className="work-section-head">
        <h2 className="card-title" id="work-time-title">
          {t('work.ov.time')}
        </h2>
        <div className="work-range">
          <SelectField
            form="work-time"
            name="range"
            label={t('work.ov.timeRange')}
            required
            value={String(range)}
            onChange={(value) => setRange(TIME_RANGES.find((days) => String(days) === value) ?? 30)}
            options={TIME_RANGES.map((days) => ({ value: String(days), label: t('work.ov.range', { days }) }))}
          />
        </div>
      </div>
      {overview.totalMinutes === 0 ? (
        <p className="records-empty">{t('work.ov.timeEmpty', { days: range })}</p>
      ) : (
        <>
          <p className="record-meta">{t('work.ov.total', { duration: formatDuration(overview.totalMinutes, t) })}</p>
          <Shares title={t('work.ov.byPosition')} shares={overview.timeByPosition} none={t('work.ov.noPosition')} />
          <Shares title={t('work.ov.byProject')} shares={overview.timeByProject} none={t('work.ov.noProject')} />
        </>
      )}
    </section>
  );
}

function FollowUpsSection({ overview }: { readonly overview: WorkOverview }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <section className="shell-card work-section" data-id="work-follow-ups" aria-labelledby="work-follow-ups-title">
      <h2 className="card-title" id="work-follow-ups-title">
        {t('work.ov.followUps')}
      </h2>
      {overview.openFollowUps.length === 0 ? (
        <p className="records-empty">{t('work.ov.followUpsEmpty')}</p>
      ) : (
        <ul className="work-list">
          {overview.openFollowUps.slice(0, SHOWN).map(({ followUp, overdue, itemTitle }) => (
            <li key={followUp.id} className="work-row" data-id="work-follow-up">
              <div className="work-row-main">
                <p className="work-row-title">
                  {followUp.title ?? t('work.fu.unreadable')}
                  <span className="work-badges">
                    <span className="badge badge-muted">{t(`work.fu.kind.${followUp.kind}`)}</span>
                    {overdue ? <span className="badge badge-risk">{t('work.ov.overdue')}</span> : null}
                  </span>
                </p>
                <p className="work-row-meta">
                  {[itemTitle, formatDate(followUp.happenedOn, locale), followUp.dueOn ? t('work.dueMeta', { date: formatDate(followUp.dueOn, locale) }) : null]
                    .filter((part): part is string => part !== null)
                    .join(' · ')}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Link to="/work/follow-ups" data-id="work-follow-ups-open">
        {t('work.ov.allFollowUps')}
      </Link>
    </section>
  );
}

export function WorkOverviewPage(): ReactNode {
  const { t, locale } = useI18n();
  const { loaded, reload } = useLoader(loadWorkData);
  const [range, setRange] = useState<TimeRange>(30);
  const [exported, setExported] = useState(false);
  const today = todayIso();
  const [now, setNow] = useState(() => Date.now());
  const overview = loaded.state === 'ready' ? workOverview({ ...loaded.data, today, now, range }) : null;
  // Fetch again every minute while the tab is visible, and as soon as it becomes visible again.
  useEffect(() => {
    const refresh = (): void => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      reload();
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);

  const exportReport = (): void => {
    if (loaded.state !== 'ready' || overview === null) return;
    downloadHtml(workReportHtml({ overview, positions: loaded.data.positions, t, locale }), `bao-cao-cong-viec-${today}.html`);
    setExported(true);
  };

  return (
    <CareerPage
      id="work"
      title={t('work.overview.title')}
      lede={t('work.overview.lede')}
      actions={
        overview ? (
          <button type="button" className="shell-btn shell-btn-primary" data-id="work-export" onClick={exportReport}>
            {t('work.export')}
          </button>
        ) : null
      }
    >
      <WorkTabs />
      {exported ? (
        <p className="notice" role="status" data-id="work-exported">
          {t('work.exported')}
        </p>
      ) : null}
      {loaded.state === 'ready' && overview ? (
        <>
          <Stats overview={overview} />
          <div className="work-grid">
            <div className="work-col">
              <FocusSection data={loaded.data} overview={overview} reload={reload} />
              <ProjectsSection overview={overview} now={now} />
              <section className="shell-card work-section" data-id="work-in-progress" aria-labelledby="work-in-progress-title">
                <h2 className="card-title" id="work-in-progress-title">
                  {t('work.ov.inProgress')}
                </h2>
                <ItemRows
                  items={overview.inProgress}
                  data={loaded.data}
                  overview={overview}
                  reload={reload}
                  withFocus
                  empty={t('work.ov.inProgressEmpty')}
                  id="work-in-progress-list"
                />
              </section>
            </div>
            <div className="work-col">
              <RiskSection data={loaded.data} overview={overview} />
              <TimeSection overview={overview} range={range} setRange={setRange} />
              <FollowUpsSection overview={overview} />
            </div>
          </div>
        </>
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}
