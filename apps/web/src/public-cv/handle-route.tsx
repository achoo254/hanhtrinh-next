/**
 * `/:handle`, the last route before the catch-all: React Router cannot match part of a segment, so `/@slug` arrives
 * here and becomes the public CV; any other single segment is the 404 page. Static routes rank above it.
 */
import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { NotFound } from '../pages/not-found';
import { PublicCvPage } from './public-cv-page';

export function HandleRoute(): ReactNode {
  const handle = useParams().handle ?? '';
  if (!handle.startsWith('@')) return <NotFound />;
  const slug = handle.slice(1);
  // A new slug starts from "loading", never from the CV of the previous address.
  return <PublicCvPage key={slug} slug={slug} />;
}
