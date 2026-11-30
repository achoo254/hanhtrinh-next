/**
 * The top of the public CV: an eyebrow, the name, the headline, a strip of figures counted from what the page shows
 * (years since the first job, roles, projects and achievements, skills) and the newest AI picture in a glowing frame.
 * Every figure comes from the CV's own data; a section the owner hides simply drops its figure.
 */
import type { ReactNode } from 'react';
import type { PublicCv } from '../career/public-cv-types';
import { yearOf } from '../career/format-date';
import { useI18n, type Translate } from '../i18n';

interface Stat {
  readonly key: string;
  readonly value: string;
  readonly label: string;
}

function statsOf(cv: PublicCv, t: Translate, now: Date): Stat[] {
  const stats: Stat[] = [];
  const positions = cv.positions ?? [];
  if (positions.length > 0) {
    const first = Math.min(...positions.map((p) => yearOf(p.startDate)));
    const years = now.getFullYear() - first;
    if (years > 0) stats.push({ key: 'years', value: `${years}+`, label: t('publicCv.stat.years') });
    stats.push({ key: 'roles', value: String(positions.length), label: t('publicCv.stat.roles') });
    const projects = positions.reduce((sum, p) => sum + (p.achievements?.length ?? 0), 0);
    if (projects > 0) stats.push({ key: 'projects', value: String(projects), label: t('publicCv.stat.projects') });
  }
  if (cv.skills && cv.skills.length > 0) stats.push({ key: 'skills', value: String(cv.skills.length), label: t('publicCv.stat.skills') });
  return stats;
}

export function CvHero({ cv, name, printable }: { readonly cv: PublicCv; readonly name: string; readonly printable: boolean }): ReactNode {
  const { t } = useI18n();
  const picture = cv.heroUrl ?? cv.positions?.find((p) => p.pictureUrl)?.pictureUrl;
  const stats = statsOf(cv, t, new Date());
  return (
    <header className={picture ? 'cv-hero cv-hero-with-art' : 'cv-hero'} data-id="public-cv-hero">
      <div className="cv-hero-text">
        <p className="cv-eyebrow cv-screen-only">{t('publicCv.eyebrow')}</p>
        <h1 className="cv-name" id="cv-name">
          {name}
        </h1>
        {cv.headline ? (
          <p className="cv-headline" data-id="public-cv-headline">
            {cv.headline}
          </p>
        ) : null}
        {stats.length > 0 ? (
          <dl className="cv-stats cv-screen-only" data-id="public-cv-stats">
            {stats.map((stat) => (
              <div key={stat.key} className="cv-stat">
                <dt className="cv-stat-label">{stat.label}</dt>
                <dd className="cv-stat-value">{stat.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {printable ? (
          <div className="cv-hero-actions cv-screen-only">
            <button type="button" className="shell-btn btn-primary" onClick={() => window.print()} data-id="public-cv-print">
              {t('publicCv.download')}
            </button>
          </div>
        ) : null}
      </div>
      {picture ? (
        <figure className="cv-hero-art cv-screen-only">
          <img src={picture} alt={t('publicCv.heroAlt', { name })} width={1024} height={640} data-id="public-cv-hero-art" />
        </figure>
      ) : null}
    </header>
  );
}
