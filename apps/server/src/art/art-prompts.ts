/**
 * What the PC agent is asked to draw. Pictures are redrawn from the person's portrait (or their character reference)
 * with FLUX.2 klein (`klein-edit`): a modern high-tech illustration of them at that point of their career. A recap clip
 * animates the year's picture with Wan 2.2 image-to-video (`wan-i2v`). The text stays generic: the role, the industry,
 * a short cleaned description of the work and the year, never income, company names or anything private, and no
 * letters in the picture (the model misspells them).
 *
 * The scene of a job comes from its industry and description: the typical workplace of that field doing that work (a
 * pharmaceutical warehouse, a vaccination centre, a food distribution hub, a cybersecurity operations centre, a
 * compliance review meeting room), redrawn in the same high-tech look as STYLE. Without either, a generic tech workspace.
 */
import type { ArtKind } from './art-store';

export const STYLE =
  'Modern digital illustration with a high-tech aesthetic: clean semi-realistic rendering, cool deep blue and violet palette ' +
  'with soft cyan and magenta neon accents, cinematic light. Holographic overlays and screens show only abstract icons, ' +
  'simple charts and glowing lines, never any words, letters or numbers. The person from the reference image is the only ' +
  'face in the picture: keep their face, hair, skin tone, gender and build exactly; anyone else is small, seen only from ' +
  'behind and out of focus. No text anywhere, no logos.';

/**
 * Picture size (16:10, a multiple of 16) and clip size (720p, 16:10). `frames` is one segment of the clip: the PC
 * workflow draws two 81-frame segments, the second from the last frame of the first, and interpolates them to 32 fps,
 * so a clip runs about 10 s.
 */
export const IMAGE_SIZE = { width: 1024, height: 640 } as const;
export const CLIP_SIZE = { width: 1152, height: 720, frames: 81 } as const;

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

export const INDUSTRY_MAX = 60;
export const DESCRIPTION_MAX = 200;

const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+/giu;
const EMAIL_PATTERN = /\S+@\S+/gu;
/** Any run of digits with its separators and a leading +: amounts, phone numbers, dates, ids. */
const NUMBER_PATTERN = /\+?\d+(?:[.,:/-]\d+)*/gu;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Cleans the industry or description the person typed before it reaches the prompt: no URLs, emails or numbers (an
 * amount or a phone number has no place in a picture prompt), and never the company's name, then `clean` cuts it.
 */
function scrub(text: string | null | undefined, max: number, company: string | null | undefined): string {
  if (text == null) return '';
  let out = text.replace(URL_PATTERN, ' ').replace(EMAIL_PATTERN, ' ').replace(NUMBER_PATTERN, ' ');
  const name = company?.trim();
  // Whole words only (letters of any script), so a short name like "An" does not cut "Anh"; any case, so "fpt" goes as well as "FPT".
  if (name) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, 'giu'), ' ');
  // Drop punctuation left dangling by the removals, then the sentence end, so the prompt reads as one phrase.
  return clean(out.replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1'), max)
    .replace(/^[\s,.;:!?()-]+|[\s,.;:!?(-]+$/g, '')
    .trim();
}

const HIGH_TECH_SETTING = 'reimagined with the same high-tech look: holographic overlays, glowing data lines';

export interface PositionArtInput {
  readonly title: string;
  readonly industry?: string | null;
  readonly description?: string | null;
  /** Only to remove it from the industry and description: the company name itself never reaches the prompt. */
  readonly company?: string | null;
}

/**
 * With an industry or a description, the workplace leads the prompt and fills the frame, and the person is shown doing
 * the work inside it (standing, walking, presenting) rather than at a desk, so each stage of a career gets its own scene;
 * the model otherwise falls back to the same desk-and-screens picture for every job.
 */
export function positionPrompt({ title, industry, description, company }: PositionArtInput): string {
  const field = scrub(industry, INDUSTRY_MAX, company);
  const work = scrub(description, DESCRIPTION_MAX, company);
  const role = clean(title);
  if (field === '' && work === '') {
    return `${STYLE} Scene: the person at work as ${role}, absorbed in their craft, in a sleek modern tech workspace that fits the role.`;
  }
  const place = field === '' ? 'the typical place of this work' : `a typical workplace of the ${field} field`;
  const doing = work === '' ? '' : ` where this work happens: ${work}`;
  return (
    `${STYLE} The workplace is the main subject and fills the frame: ${place}${doing}, ${HIGH_TECH_SETTING}. ` +
    `The person, working as ${role}, is inside that workplace doing the work: standing, walking, inspecting or presenting as ` +
    'the work needs, sitting at a desk only when the work is desk work. Wide shot.'
  );
}

export const SCENE_PROMPT_MAX = 400;

export interface SceneArtInput {
  /** The setting and action written by the person's own AI, in concrete English. */
  readonly scene: string;
  /** A job's picture: its title, and its company only to remove it from the scene. */
  readonly title?: string;
  readonly company?: string | null;
  /** A year's picture: the year, and the companies of that year only to remove them from the scene. */
  readonly year?: number;
  readonly companies?: readonly (string | null)[];
}

/**
 * A picture whose scene the person's AI described: the same cleaning as a description (no numbers, URLs, emails or
 * company names), the workplace leading the frame, the same STYLE.
 */
export function scenePrompt({ scene, title, company, year, companies = [] }: SceneArtInput): string {
  const cleaned = [company, ...companies].reduce<string>((text, name) => scrub(text, SCENE_PROMPT_MAX, name), scene);
  const who = title === undefined ? '' : ` The person, working as ${clean(title)}, is the one from the reference image.`;
  const when = year === undefined ? '' : ` A moment of the year ${year} of their career.`;
  return `${STYLE} The workplace is the main subject and fills the frame. Scene: ${cleaned}.${who}${when} Wide shot.`;
}

export interface YearRole {
  readonly title: string;
  readonly industry?: string | null;
  readonly company?: string | null;
}

export function yearPrompt(year: number, jobs: readonly YearRole[]): string {
  const shown = jobs.slice(0, 3);
  const described = shown.map((job) => {
    const field = scrub(job.industry, INDUSTRY_MAX, job.company);
    return `${clean(job.title, 50)}${field === '' ? '' : ` in ${field}`}`;
  });
  const roles = described.length > 0 ? ` working as ${described.join(', then ')}` : '';
  const hasField = shown.some((job) => scrub(job.industry, INDUSTRY_MAX, job.company) !== '');
  const setting = hasField ? ` Setting: drawn from the workplaces of those industries, ${HIGH_TECH_SETTING}.` : '';
  return `${STYLE} Scene: a moment that sums up the year ${year} of their career${roles}, looking ahead with quiet confidence.${setting}`;
}

export function clipPrompt(): string {
  return 'The illustration slowly comes alive: gentle camera push-in, holographic panels drift and glow, data lines flow, the person breathes, smiles softly and looks ahead, calm and confident.';
}
