/** What a person (on the web or through their AI) may ask to be drawn: shared by the REST route and the MCP tool. */
import { z } from 'zod';
import { careerYear } from '../career/schemas';

export const ArtRequestInput = z.union([
  z.strictObject({ kind: z.literal('image'), positionId: z.uuid().describe('The job the picture is of.') }),
  z.strictObject({ kind: z.enum(['image', 'clip']), year: careerYear.describe('The year the picture or the recap clip is of.') }),
]);
export type ArtRequestInput = z.infer<typeof ArtRequestInput>;

export const KeepPortraitInput = z.strictObject({ keep: z.boolean() });
