/**
 * The default picture of a timeline card until an AI-painted one arrives: one of twelve watercolour work scenes
 * (painted once with the PC's ComfyUI, no people's faces, no text), picked by `seed` so a card keeps its scene.
 */
import type { ReactNode } from 'react';

/** Vite fingerprints each file under /assets/ (long-lived cache); sorted so a seed always maps to the same scene. */
const SCENES: readonly string[] = Object.entries(
  import.meta.glob<string>('../art/default-scenes/*.webp', { eager: true, import: 'default', query: '?url' }),
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url);

export function TimelineVisual({ seed }: { readonly seed: number }): ReactNode {
  const count = SCENES.length;
  const url = count > 0 ? SCENES[((seed % count) + count) % count] : undefined;
  if (!url) return null;
  return <img className="tl-visual tl-scene" src={url} alt="" aria-hidden="true" loading="lazy" decoding="async" width={1024} height={640} data-id="timeline-visual" />;
}
