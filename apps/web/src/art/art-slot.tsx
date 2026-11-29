/**
 * The picture of a timeline card: the AI-painted one once drawn, the default landscape until then (so the timeline is
 * never empty, PC on or off), with the actions under it: draw, redraw, or where the request stands, and upload a
 * picture of one's own. Without a way to draw (not drawn on the PC, no AI key yet) the draw button leads to the key
 * form instead. A year's recap clip plays in place once made.
 */
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { TimelineVisual } from '../dashboard/timeline-visual';
import { ApiError } from '../api';
import { useI18n } from '../i18n';
import { PORTRAIT_MAX_BYTES, PORTRAIT_TYPES, requestArt, subjectKey, uploadPicture, type ArtKind, type ArtRequest, type DrawingEngine, type SubjectArt } from './art-api';
import { artErrorMessage, artFailureMessage } from './art-error-message';

/** What the timeline knows of the pictures: grouped jobs, who draws them, and a reload after a request. */
export interface ArtState {
  readonly bySubject: ReadonlyMap<string, SubjectArt>;
  readonly engine: DrawingEngine;
  readonly reload: () => void;
}

const NONE: SubjectArt = { done: null, open: null };

export function subjectArt(art: ArtState | null, kind: ArtKind, subject: { readonly positionId: string } | { readonly year: number }): SubjectArt {
  return art?.bySubject.get(subjectKey(kind, subject)) ?? NONE;
}

/** The person's own picture for a subject: a file picker, checked for type and size before it is sent. */
function UploadPicture({ art, request, busy, run }: { readonly art: ArtState; readonly request: ArtRequest; readonly busy: boolean; readonly run: (action: () => Promise<unknown>) => void }): ReactNode {
  const { t } = useI18n();
  const inputId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const subject = 'positionId' in request ? { positionId: request.positionId } : { year: request.year };
  const onFile = (file: File | undefined): void => {
    setProblem(null);
    if (!file) return;
    if (!PORTRAIT_TYPES.some((type) => type === file.type)) return setProblem(t('art.portrait.wrongType'));
    if (file.size > PORTRAIT_MAX_BYTES) return setProblem(t('art.portrait.tooLarge'));
    run(async () => {
      await uploadPicture(subject, file);
      art.reload();
    });
  };
  return (
    <>
      <label className="shell-btn btn-secondary btn-small art-upload" htmlFor={inputId} aria-disabled={busy}>
        {busy ? t('art.uploading') : t('art.upload')}
      </label>
      <input
        id={inputId}
        className="art-file-input"
        type="file"
        accept={PORTRAIT_TYPES.join(',')}
        disabled={busy}
        onChange={(event) => {
          onFile(event.target.files?.[0]);
          event.target.value = '';
        }}
        data-id="art-upload-input"
      />
      {problem ? (
        <p className="form-error" role="alert" data-id="art-upload-error">
          {problem}
        </p>
      ) : null}
    </>
  );
}

/**
 * Draw / redraw for one subject, plus the status of a request still open and the reason a request was refused; for a
 * picture, the upload of one's own too. Without a way to draw, the draw button is a link to the key form.
 */
export function ArtAction({
  art,
  request,
  label,
  entry,
  redrawLabel,
}: {
  readonly art: ArtState;
  readonly request: ArtRequest;
  readonly label: string;
  readonly entry: SubjectArt;
  /** Names what is redrawn when one card holds two actions (the year's picture and its clip). */
  readonly redrawLabel?: string;
}): ReactNode {
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [link, setLink] = useState<'portrait' | 'key' | null>(null);
  const open = entry.open?.status === 'pending' || entry.open?.status === 'working' ? entry.open : null;

  const run = (action: () => Promise<unknown>): void => {
    setBusy(true);
    setRefused(null);
    setLink(null);
    action()
      .catch((error: unknown) => {
        setRefused(artErrorMessage(error, t, locale));
        const code = error instanceof ApiError ? error.code : null;
        setLink(code === 'portrait-required' ? 'portrait' : code === 'ai-key-required' ? 'key' : null);
      })
      .finally(() => setBusy(false));
  };

  const draw =
    art.engine === 'none' ? (
      <Link className="shell-btn btn-secondary btn-small" to="/profile#art" data-id="art-add-key">
        {t('art.needKeyLink')}
      </Link>
    ) : (
      <button
        type="button"
        className="shell-btn btn-secondary btn-small"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await requestArt(request);
            art.reload();
          })
        }
        data-id="art-draw"
      >
        {entry.done ? (redrawLabel ?? t('art.redraw')) : label}
      </button>
    );

  return (
    <div className="art-action" data-id="art-action">
      {open ? (
        <p className="art-status muted" role="status" data-id="art-status">
          {t(open.status === 'working' ? 'art.working' : 'art.pending')}
        </p>
      ) : (
        <div className="art-buttons">
          {draw}
          {request.kind === 'image' ? <UploadPicture art={art} request={request} busy={busy} run={run} /> : null}
        </div>
      )}
      {entry.open?.status === 'failed' && !refused ? (
        <p className="art-status muted" data-id="art-failed">
          {artFailureMessage(entry.open.error, t)}
        </p>
      ) : null}
      {refused ? (
        <p className="form-error" role="alert" data-id="art-refused">
          {refused}{' '}
          {link === 'portrait' ? <Link to="/profile#art">{t('art.needPortraitLink')}</Link> : link === 'key' ? <Link to="/profile#art">{t('art.needKeyLink')}</Link> : null}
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
