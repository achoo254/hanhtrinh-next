/**
 * The artwork tools: ask for a high-tech illustration of a job or a year (or a recap clip of a year), read where the
 * queue stands, keep or delete the portrait. Same repository and checks as the web's /api/art routes; the picture is
 * drawn later on the owner's PC, so the tool only queues it.
 *
 * Uploading a portrait stays on the web: a photo (up to 8 MB) is far above the MCP body limit (64 KB), and an AI
 * client rarely holds the person's photo as bytes it could send.
 */
import { z } from 'zod';
import { artOverview, MONTHLY_IMAGE_LIMIT, removePortrait, requestArt, setKeepPortrait, YEARLY_CLIP_LIMIT } from '../art/art-repository';
import { ArtRequestInput, KeepPortraitInput } from '../art/art-schemas';
import { careerYear } from '../career/schemas';
import { HttpError } from '../http-error';
import { DELETE_RULES, DELETES, defineTool, parseArguments, READ_ONLY, SETS, ToolError, WRITES, type McpTool } from './tool-kit';

/** The refusals of requestArt, said so the model can pass them on and suggest the next step. */
function artFailure(error: unknown): never {
  if (!(error instanceof HttpError)) throw error;
  switch (error.code) {
    case 'portrait-required':
      throw new ToolError('portrait_required', 'No portrait yet: ask the person to upload a photo of themselves on the web page Profile (Ảnh AI), then ask again.');
    case 'art-quota':
      throw new ToolError(
        'quota_exceeded',
        `The quota is used up (${MONTHLY_IMAGE_LIMIT} pictures a month, ${YEARLY_CLIP_LIMIT} clip a year); it resets at ${String(error.extra.resetAt)}. Until then the timeline shows the default pictures.`,
      );
    case 'art-job-pending':
      throw new ToolError('already_queued', 'A picture of this subject is already waiting to be drawn; it arrives when the owner\'s PC is on.');
    case 'clip-needs-image':
      throw new ToolError('clip_needs_image', 'A recap clip animates a picture of that year: request a picture of the year (or of a job that started that year) first, and the clip once it is drawn.');
    case 'position-not-found':
      throw new ToolError('not_found', 'No job with this id for this account; get_profile_summary lists the ids.');
    default:
      throw error;
  }
}

/**
 * MCP clients need an object schema at the top, so the tool takes the request flat and checks it with the REST schema
 * (a job or a year, a clip only of a year).
 */
const RequestArtworkInput = z.strictObject({
  kind: z.enum(['image', 'clip']).describe('"image" for a picture, "clip" for a recap clip of a year.'),
  positionId: z.uuid().optional().describe('The job a picture is of (from get_profile_summary).'),
  year: careerYear.optional().describe('The year a picture or clip is of.'),
  scene: z
    .string()
    .optional()
    .describe(
      'Pictures only, recommended: the setting and action in concrete English, 1–3 sentences, e.g. "a large pharmaceutical warehouse with tall shelves of medicine boxes; they stand in the aisle with a tablet, checking stock against the records". ' +
        "Write it from the job's industry and description. No names, companies, numbers or words to show. Without it the scene comes from the industry and description, which draws a vaguer picture.",
    ),
});

const requestArtwork = defineTool({
  name: 'request_artwork',
  title: 'Ask for an AI picture',
  description:
    'Queues a high-tech digital illustration of the person for the timeline: of one job ({"kind":"image","positionId":"…"}) or of a whole year ({"kind":"image","year":2024}), ' +
    'or a short recap clip of a year ({"kind":"clip","year":2024}, which animates a picture of that year already drawn). ' +
    `It is drawn from their portrait on the owner's PC and arrives later (minutes when the PC is on, otherwise when it is turned on). Quota: ${MONTHLY_IMAGE_LIMIT} pictures a month and ${YEARLY_CLIP_LIMIT} clip a year. ` +
    'Asking again for the same subject replaces the old picture once the new one is drawn.',
  scope: 'read_write',
  annotations: WRITES,
  input: RequestArtworkInput,
  async run({ art }, input) {
    const request = parseArguments(ArtRequestInput, Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)));
    try {
      const job = await requestArt(art, request, new Date());
      return { job, note: 'Queued. It is drawn on the owner\'s PC; until it arrives the timeline shows a default picture.' };
    } catch (error) {
      return artFailure(error);
    }
  },
});

const getArtworkStatus = defineTool({
  name: 'get_artwork_status',
  title: 'Where the AI pictures stand',
  description: 'Whether a portrait is uploaded, the quota used this month and year, and the latest picture and clip jobs with their status (pending, working, done, failed).',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({}),
  async run({ art }) {
    const overview = await artOverview(art, new Date());
    return { ...overview, jobs: overview.jobs.slice(0, 20).map(({ fileUrl: _fileUrl, ...job }) => job) };
  },
});

const setPortraitKeep = defineTool({
  name: 'set_portrait_keep',
  title: 'Keep or drop the portrait after drawing',
  description:
    'Whether the uploaded portrait is kept after the pictures waiting are drawn (keep: true), or deleted then, leaving only the drawn character reference (keep: false, the default). ' +
    'Change it only when the person asks to.',
  scope: 'read_write',
  annotations: SETS,
  input: KeepPortraitInput,
  async run({ art }, { keep }) {
    await setKeepPortrait(art, keep, new Date());
    return { keep };
  },
});

const deletePortrait = defineTool({
  name: 'delete_portrait',
  title: 'Delete the portrait',
  description:
    "Deletes the person's uploaded portrait and the character reference drawn from it (both show their face). Pictures already drawn stay. " +
    `New pictures need a new portrait, uploaded on the web page Profile. ${DELETE_RULES}`,
  scope: 'read_write',
  annotations: DELETES,
  input: z.strictObject({}),
  async run({ art }) {
    await removePortrait(art, new Date());
    return { deleted: 'portrait' };
  },
});

export const ART_TOOLS: readonly McpTool[] = [requestArtwork, getArtworkStatus, setPortraitKeep, deletePortrait];
