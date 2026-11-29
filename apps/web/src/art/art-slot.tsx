/**
 * The picture of a timeline card: the AI-painted one once drawn, the default landscape until then (so the timeline is
 * never empty, PC on or off), with the action under it: draw, redraw, or where the request stands. A year's recap
 * clip plays in place once made.
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { TimelineVisual } from '../dashboard/timeline-visual';
import { ApiError } from '../api';
import { useI18n } from '../i18n';
import { requestArt, subjectKey, type ArtKind, type ArtRequest, type SubjectArt } from './art-api';
import { artErrorMessage } from './art-error-message';

/** What the timeline knows of the pictures: grouped jobs, and a reload after a request. */
export interface ArtState {
  readonly bySubject: ReadonlyMap<string, SubjectArt>;
  readonly reload: () => void;
}

const NONE: SubjectArt = { done: null, open: null };

export function subjectArt(art: ArtState | null, kind: ArtKind, subject: { readonly positionId: string } | { readonly year: number }): SubjectArt {
  return art?.bySubject.get(subjectKey(kind, subject)) ?? NONE;
}

/** Draw / redraw for one subject, plus the status of a request still open and the reason a request was refused. */
export function ArtAction({ art, request, label, entry }: { readonly art: ArtState; readonly request: ArtRequest; readonly label: string; readonly entry: SubjectArt }): ReactNode {
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [needsPortrait, setNeedsPortrait] = useState(false);
  const open = entry.open?.status === 'pending' || entry.open?.status === 'working' ? entry.open : null;

  const onClick = async (): Promise<void> => {
    setBusy(true);
    setRefused(null);
    setNeedsPortrait(false);
    try {
      await requestArt(request);
      art.reload();
    } catch (error) {
      setRefused(artErrorMessage(error, t, locale));
      setNeedsPortrait(error instanceof ApiError && error.code === 'portrait-required');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="art-action" data-id="art-action">
      {open ? (
        <p className="art-status muted" role="status" data-id="art-status">
          {t(open.status === 'working' ? 'art.working' : 'art.pending')}
        </p>
      ) : (
        <button type="button" className="shell-btn btn-secondary btn-small" disabled={busy} onClick={() => void onClick()} data-id="art-draw">
          {entry.done ? t('art.redraw') : label}
        </button>
      )}
      {entry.open?.status === 'failed' && !refused ? <p className="art-status muted">{t('art.failed')}</p> : null}
      {refused ? (
        <p className="form-error" role="alert" data-id="art-refused">
          {refused} {needsPortrait ? <Link to="/profile#art">{t('art.needPortraitLink')}</Link> : null}
        </p>
      ) : null}
    </div>
  );
}

/** A card's picture: the drawn one, or the default landscape for `seed`. */
export function ArtPicture({ entry, seed, subject }: { readonly entry: SubjectArt; readonly seed: number; readonly subject: string }): ReactNode {
  const { t } = useI18n();
  const url = entry.done?.fileUrl;
  if (!url) return <TimelineVisual seed={seed} />;
  return <img className="tl-visual tl-art" src={url} alt={t('art.pictureAlt', { subject })} loading="lazy" width={1024} height={640} data-id="art-picture" />;
}

/** The recap clip of a year, once made. */
export function ArtClip({ entry, year }: { readonly entry: SubjectArt; readonly year: number }): ReactNode {
  const { t } = useI18n();
  const url = entry.done?.fileUrl;
  if (!url) return null;
  return <video className="tl-clip" src={url} controls muted loop playsInline preload="metadata" aria-label={t('art.clipLabel', { year })} data-id="art-clip" />;
}
