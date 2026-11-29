/**
 * What the PC agent is asked to draw. Pictures are redrawn from the person's portrait (or their character reference)
 * with FLUX.2 klein (`klein-edit`): a modern high-tech illustration of them at that point of their career. A recap clip
 * animates the year's picture with Wan 2.2 image-to-video (`wan-i2v`). The text stays generic: the role and the year,
 * never income, company names or anything private, and no letters in the picture (the model misspells them).
 */
import type { ArtKind } from './art-repository';

export const STYLE =
  'Modern digital illustration with a high-tech aesthetic: clean semi-realistic rendering, cool deep blue and violet palette ' +
  'with soft cyan and magenta neon accents, floating holographic interface panels and glowing data lines, cinematic light. ' +
  'The same person as in the reference image: keep their face, hair, skin tone and build. No text, no letters, no logos.';

/** Picture size (16:10, a multiple of 16) and clip size and length (81 frames ≈ 5 s at 16 fps). */
export const IMAGE_SIZE = { width: 1024, height: 640 } as const;
export const CLIP_SIZE = { width: 832, height: 480, frames: 81 } as const;

export interface ArtWorkflow {
  readonly workflow: 'klein-edit' | 'wan-i2v';
  readonly width: number;
  readonly height: number;
  readonly frames: number | null;
}

export function workflowOf(kind: ArtKind): ArtWorkflow {
  return kind === 'image'
    ? { workflow: 'klein-edit', ...IMAGE_SIZE, frames: null }
    : { workflow: 'wan-i2v', width: CLIP_SIZE.width, height: CLIP_SIZE.height, frames: CLIP_SIZE.frames };
}

/** Collapses whitespace and cuts a free-text field the person typed, so a long title cannot flood the prompt. */
function clean(text: string, max = 80): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max);
}

export function positionPrompt(title: string): string {
  return `${STYLE} Scene: the person at work as ${clean(title)}, absorbed in their craft, in a sleek modern tech workspace that fits the role.`;
}

export function yearPrompt(year: number, titles: readonly string[]): string {
  const roles = titles.length > 0 ? ` working as ${titles.slice(0, 3).map((t) => clean(t, 50)).join(', then ')}` : '';
  return `${STYLE} Scene: a moment that sums up the year ${year} of their career${roles}, looking ahead with quiet confidence.`;
}

export function clipPrompt(): string {
  return 'The illustration slowly comes alive: gentle camera push-in, holographic panels drift and glow, data lines flow, the person breathes, smiles softly and looks ahead, calm and confident.';
}
