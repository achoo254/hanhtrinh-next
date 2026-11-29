/**
 * `/:handle`, the last route before the catch-all: React Router cannot match part of a segment, so `/@slug` arrives
 * here and becomes the public CV; any other single segment is the 404 page. Static routes rank above it.
 */
import { lazy, Suspense, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { NotFound } from '../pages/not-found';

/** The public CV (with its QR code library) loads only when a CV address is opened. */
const PublicCvPage = lazy(async () => ({ default: (await import('./public-cv-page')).PublicCvPage }));

export function HandleRoute(): ReactNode {
  const handle = useParams().handle ?? '';
  if (!handle.startsWith('@')) return <NotFound />;
  const slug = handle.slice(1);
  // A new slug starts from "loading", never from the CV of the previous address.
  return (
    <Suspense fallback={null}>
      <PublicCvPage key={slug} slug={slug} />
    </Suspense>
  );
}
