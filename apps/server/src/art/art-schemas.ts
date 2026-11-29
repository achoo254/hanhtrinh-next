/** What a person (on the web or through their AI) may ask to be drawn: shared by the REST route and the MCP tool. */
import { z } from 'zod';
import { careerYear } from '../career/schemas';

export const SCENE_MAX = 400;

/**
 * The person's own AI may describe the scene of a picture in concrete English (the workplace and what they do there);
 * the image model draws a far more specific scene from that than from a short industry and description in Vietnamese.
 */
const scene = z
  .string()
  .trim()
  .min(10)
  .max(SCENE_MAX)
  .describe('Pictures only: the setting and action in concrete English, 1–3 sentences. No names, companies, numbers or words to show.');

export const ArtRequestInput = z.union([
  z.strictObject({ kind: z.literal('image'), positionId: z.uuid().describe('The job the picture is of.'), scene: scene.optional() }),
  z.strictObject({ kind: z.enum(['image', 'clip']), year: careerYear.describe('The year the picture or the recap clip is of.'), scene: scene.optional() }),
]);
export type ArtRequestInput = z.infer<typeof ArtRequestInput>;

export const KeepPortraitInput = z.strictObject({ keep: z.boolean() });

/** The subject of an uploaded picture, from the upload form's text fields: a job, or a year (sent as text). */
export const PictureSubjectInput = z.union([
  z.strictObject({ positionId: z.uuid() }),
  z.strictObject({ year: z.preprocess((value) => (typeof value === 'string' && /^\d{4}$/.test(value) ? Number(value) : value), careerYear) }),
]);
