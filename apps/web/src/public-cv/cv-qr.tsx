/**
 * The QR code of the printed CV: an SVG drawn in the browser by qrcode-generator (no network call), pointing back to
 * the page so a reader of the paper copy can open the latest version.
 */
import qrcode from 'qrcode-generator';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';

/** The QR modules of `text` (true = dark), row by row; medium error correction, the smallest version that fits. */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const size = qr.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => qr.isDark(row, col)));
}

/** One SVG path of the dark modules, one unit per module (viewBox 0 0 size size). */
export function qrPath(matrix: readonly (readonly boolean[])[]): string {
  const parts: string[] = [];
  matrix.forEach((cells, row) =>
    cells.forEach((dark, col) => {
      if (dark) parts.push(`M${col} ${row}h1v1h-1z`);
    }),
  );
  return parts.join('');
}

/** The quiet zone around the code, in modules (the QR standard asks for four). */
const QUIET = 4;

export function CvQr({ url }: { readonly url: string }): ReactNode {
  const { t } = useI18n();
  const matrix = qrMatrix(url);
  const size = matrix.length + QUIET * 2;
  return (
    <figure className="cv-qr" data-id="public-cv-qr">
      <svg viewBox={`${-QUIET} ${-QUIET} ${size} ${size}`} role="img" aria-label={t('publicCv.qrLabel', { url })} shapeRendering="crispEdges">
        <path className="cv-qr-modules" d={qrPath(matrix)} />
      </svg>
      <figcaption className="cv-qr-caption">{t('publicCv.qrCaption', { url })}</figcaption>
    </figure>
  );
}
