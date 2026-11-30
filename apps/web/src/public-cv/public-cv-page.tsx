/**
 * The public CV `/@slug`, for anyone, signed in or not: name, headline and bio, the jobs newest first on a timeline
 * with their pictures and achievements, then skills and certifications. Every text the owner translated shows in the
 * viewer's language, the original where a translation is missing (localize-cv.ts). Only the sections the JSON carries show;
 * there is no money, goal or journal on it because the server never sends any. The owner's theme (paper or ink)
 * sits on the page root. Printing (the "Tải PDF" button, or opening `?print=1`) gives a plain one-column version
 * with a QR code back to the page: see styles/cv.css.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError } from '../api';
import { getPublicCv } from '../career/career-api';
import { formatDate, yearOf } from '../career/format-date';
import type { PublicCv, PublicPosition } from '../career/public-cv-types';
import { LoadState } from '../components/career-page';
import { TimelineVisual } from '../dashboard/timeline-visual';
import { useI18n, type Locale } from '../i18n';
import { isValidSlug } from '../pages/profile-page';
import { PositionPeriod } from '../pages/positions-page';
import { CvHero } from './cv-hero';
import { CvQr } from './cv-qr';
import { CvCertifications, CvSkills } from './cv-skills-and-certifications';
import { localizeCv } from './localize-cv';
import { publicCvUrl } from './public-cv-url';

type CvLoad =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly cv: PublicCv }
  | { readonly state: 'missing' }
  | { readonly state: 'error'; readonly error: unknown };

function usePublicCv(slug: string): { readonly load: CvLoad; readonly retry: () => void } {
  const valid = isValidSlug(slug);
  const [load, setLoad] = useState<CvLoad>({ state: 'loading' });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!valid) return undefined;
    let live = true;
    getPublicCv(slug).then(
      (cv) => {
        if (live) setLoad({ state: 'ready', cv });
      },
      (error: unknown) => {
        if (!live) return;
        // Off, never existed or not a slug at all: the same answer, so the address reveals nothing.
        setLoad(error instanceof ApiError && error.status === 404 ? { state: 'missing' } : { state: 'error', error });
      },
    );
    return () => {
      live = false;
    };
  }, [slug, valid, round]);
  return { load: valid ? load : { state: 'missing' }, retry: () => setRound((n) => n + 1) };
}

/** Jobs grouped by the year they started, newest year and newest job first. */
function byStartYear(positions: readonly PublicPosition[]): { readonly year: number; readonly positions: readonly PublicPosition[] }[] {
  const sorted = [...positions].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const years: { year: number; positions: PublicPosition[] }[] = [];
  for (const position of sorted) {
    const year = yearOf(position.startDate);
    const last = years.at(-1);
    if (last?.year === year) last.positions.push(position);
    else years.push({ year, positions: [position] });
  }
  return years;
}

/** A stable number from a job, so its default picture keeps the same arrangement between visits. */
const seedOf = (position: PublicPosition): number => [...`${position.startDate}${position.title}`].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);

function CvPosition({ position }: { readonly position: PublicPosition }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <article className="shell-card tl-card cv-job" data-id="public-cv-position">
      <div className="tl-media cv-screen-only">
        {position.pictureUrl ? (
          <img
            className="tl-visual tl-art"
            src={position.pictureUrl}
            alt={t('publicCv.pictureAlt', { subject: position.title })}
            loading="lazy"
            width={1024}
            height={640}
            data-id="public-cv-picture"
          />
        ) : (
          <TimelineVisual seed={seedOf(position)} />
        )}
      </div>
      <div className="tl-card-body">
        <h3 className="record-title">
          {position.title} <span className="record-sub">· {position.company}</span>
        </h3>
        <p className="record-meta cv-mono">
          <PositionPeriod position={position} />
          {position.endDate === null ? <span className="badge">{t('timeline.current')}</span> : null}
        </p>
        {position.description ? <p className="record-desc">{position.description}</p> : null}
        {position.achievements && position.achievements.length > 0 ? (
          <ul className="tl-achievements" aria-label={t('timeline.achievements')} data-id="public-cv-achievements">
            {position.achievements.map((a, index) => (
              <li key={`${a.title}-${index}`}>
                <b className="cv-achievement-title">{a.title}</b>
                {a.achievedOn ? <span className="cv-mono cv-achievement-date">{formatDate(a.achievedOn, locale)}</span> : null}
                {a.description ? <span className="cv-achievement-desc">{a.description}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </article>
  );
}

function CvSection({ id, index, title, children }: { readonly id: string; readonly index: number; readonly title: string; readonly children: ReactNode }): ReactNode {
  return (
    <section className="cv-section" aria-labelledby={`cv-${id}-title`} data-id={`public-cv-${id}`}>
      <h2 className="section-title cv-section-title" id={`cv-${id}-title`}>
        <span className="cv-section-index cv-mono cv-screen-only" aria-hidden="true">
          {String(index).padStart(2, '0')}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The CV itself; `preview` is the language its owner checks it in before approving, without the PDF button. */
export function CvBody({ cv: sent, preview }: { readonly cv: PublicCv; readonly preview?: Locale }): ReactNode {
  const { t, locale } = useI18n();
  // Every translated text in the viewer's language when the owner translated it, else the original.
  const cv = localizeCv(sent, preview ?? locale);
  const name = cv.displayName ?? cv.slug;
  const url = publicCvUrl(cv.slug);
  const { positions, skills, certifications } = cv;
  const empty = !cv.headline && !cv.bio && !positions?.length && !skills?.length && !certifications?.length;
  const sections: { id: string; title: string; content: ReactNode }[] = [];
  if (cv.bio) sections.push({ id: 'bio', title: t('publicCv.bio'), content: <p className="record-desc cv-bio">{cv.bio}</p> });
  if (positions && positions.length > 0) {
    sections.push({
      id: 'positions',
      title: t('publicCv.positions'),
      content: (
        <ol className="tl-years cv-years">
          {byStartYear(positions).map((entry) => (
            <li key={entry.year} className="tl-year" data-id={`public-cv-year-${entry.year}`}>
              <h3 className="tl-year-label cv-year-label cv-mono cv-screen-only">{entry.year}</h3>
              <div className="tl-year-body">
                {entry.positions.map((position, index) => (
                  <CvPosition key={`${position.startDate}-${index}`} position={position} />
                ))}
              </div>
            </li>
          ))}
        </ol>
      ),
    });
  }
  if (skills && skills.length > 0) sections.push({ id: 'skills', title: t('publicCv.skills'), content: <CvSkills skills={skills} /> });
  if (certifications && certifications.length > 0) {
    sections.push({ id: 'certifications', title: t('publicCv.certifications'), content: <CvCertifications certifications={certifications} /> });
  }
  return (
    <article className="cv" data-cv-theme={cv.theme} data-id="public-cv" aria-labelledby="cv-name">
      <CvHero cv={cv} name={name} printable={preview === undefined} />
      {sections.map((section, index) => (
        <CvSection key={section.id} id={section.id} index={index + 1} title={section.title}>
          {section.content}
        </CvSection>
      ))}
      {empty ? (
        <p className="records-empty" data-id="public-cv-empty">
          {t('publicCv.empty')}
        </p>
      ) : null}
      <div className="cv-print-only">
        <CvQr url={url} />
      </div>
    </article>
  );
}

/** `?print=1`: the print dialog opens once, as soon as the CV is on the page. */
function usePrintWhenAsked(ready: boolean): void {
  const [params] = useSearchParams();
  const asked = params.get('print') === '1';
  const printed = useRef(false);
  useEffect(() => {
    if (!asked || !ready || printed.current) return;
    printed.current = true;
    window.print();
  }, [asked, ready]);
}

export function PublicCvPage({ slug }: { readonly slug: string }): ReactNode {
  const { t } = useI18n();
  const { load, retry } = usePublicCv(slug);
  usePrintWhenAsked(load.state === 'ready');
  if (load.state === 'ready') return <CvBody cv={load.cv} />;
  if (load.state === 'missing') {
    return (
      <section className="shell-card not-found" data-id="public-cv-missing">
        <h1 className="shell-card-title">{t('publicCv.notFound.title')}</h1>
        <p className="muted">{t('publicCv.notFound.text')}</p>
      </section>
    );
  }
  return <LoadState loaded={load.state === 'error' ? { state: 'error', error: load.error } : { state: 'loading' }} onRetry={retry} />;
}
