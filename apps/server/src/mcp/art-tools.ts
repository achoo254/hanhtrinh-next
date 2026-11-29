/**
 * The artwork tools: ask for a high-tech illustration of a job or a year (or a recap clip of a year), read where the
 * queue stands, keep or delete the portrait, delete the person's own AI key. Same repository and checks as the web's
 * /api/art routes. The picture is drawn later, on the owner's PC for the accounts it draws for, otherwise by the
 * server with the person's own OpenAI or Gemini key, so the tool only queues it.
 *
 * Uploading a portrait or a picture stays on the web: a photo (up to 8 MB) is far above the MCP body limit (64 KB),
 * and an AI client rarely holds the person's photo as bytes it could send. Adding a key stays on the web too: a key
 * typed into a chat would pass through the AI service and its history.
 */
import { z } from 'zod';
import { deleteAiKey } from '../art/ai-keys';
import { OWN_KEY_IMAGES_PER_HOUR } from '../art/art-quota';
import { artOverview, removePortrait, requestArt, setKeepPortrait } from '../art/art-repository';
import { MONTHLY_IMAGE_LIMIT, YEARLY_CLIP_LIMIT } from '../art/art-store';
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
    case 'ai-key-required':
      throw new ToolError(
        'ai_key_required',
        'No drawing service yet: this account draws with its own OpenAI or Gemini API key, which the person adds on the web page Profile (Ảnh AI); the cost goes to their AI account. ' +
          'Or they upload their own picture for the job or year there. Never ask for the key in this conversation.',
      );
    case 'clip-pc-only':
      throw new ToolError('clip_pc_only', "Recap clips are only made on the owner's PC, which does not draw for this account. Pictures still work.");
    case 'art-rate-limited':
      throw new ToolError('rate_limited', `More than ${OWN_KEY_IMAGES_PER_HOUR} pictures in the last hour; try again later.`);
    case 'art-job-pending':
      throw new ToolError('already_queued', 'A picture of this subject is already waiting to be drawn.');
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
    'It is drawn from their portrait by the engine get_artwork_status names: "pc" the owner\'s PC (minutes when it is on, otherwise when it is turned on; ' +
    `quota ${MONTHLY_IMAGE_LIMIT} pictures a month and ${YEARLY_CLIP_LIMIT} clip a year, every drawing asked counts, redraws too), ` +
    `"openai"/"gemini" the server with the person's own API key (usually within a minute, paid by their AI account, no quota but at most ${OWN_KEY_IMAGES_PER_HOUR} an hour; clips are PC only), ` +
    '"none" no way to draw yet (the person adds a key or uploads their own picture on the web page Profile). ' +
    'Asking again for the same subject replaces the old picture once the new one is drawn.',
  scope: 'read_write',
  annotations: WRITES,
  input: RequestArtworkInput,
  async run({ art }, input) {
    const request = parseArguments(ArtRequestInput, Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)));
    try {
      const job = await requestArt(art, request, new Date());
      const where = job.engine === 'pc' ? "on the owner's PC" : `by the server with the person's own ${job.engine === 'gemini' ? 'Gemini' : 'OpenAI'} key, paid by their AI account`;
      return { job, note: `Queued. It is drawn ${where}; until it arrives the timeline shows a default picture.` };
    } catch (error) {
      return artFailure(error);
    }
  },
});

const getArtworkStatus = defineTool({
  name: 'get_artwork_status',
  title: 'Where the AI pictures stand',
  description:
    'Who draws the pictures (engine: "pc", "openai", "gemini" or "none"), whether the person added their own AI key (hasKey, provider, last4; the key itself is never shown), ' +
    'whether a portrait is uploaded, the PC quota used this month and year, and the latest jobs with their status (pending, working, done, failed) and, for a failed one, why ' +
    '(ai-key-rejected: the key was refused, ai-quota: their AI account is out of credit or rate-limited, ai-refused: the service would not draw it, ' +
    'ai-bad-request: the service would not take the request, ai-timeout or ai-bad-response: no usable picture came back and the service may have charged them, so they should check their AI account before asking again).',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({}),
  async run({ art }) {
    const { aiKey, engine, ...overview } = await artOverview(art, new Date());
    return {
      engine,
      hasKey: aiKey !== null,
      provider: aiKey?.provider ?? null,
      last4: aiKey?.last4 ?? null,
      ...overview,
      jobs: overview.jobs.slice(0, 20).map(({ fileUrl: _fileUrl, ...job }) => job),
    };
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

const deleteAiKeyTool = defineTool({
  name: 'delete_ai_key',
  title: "Delete the person's own AI key",
  description:
    'Deletes the OpenAI or Gemini API key the person added for drawing their pictures. Pictures already drawn stay; pictures still waiting fail. ' +
    `A new key can only be added on the web page Profile, never here. ${DELETE_RULES}`,
  scope: 'read_write',
  annotations: DELETES,
  input: z.strictObject({}),
  async run({ art }) {
    return { deleted: (await deleteAiKey(art)) ? 'ai_key' : 'nothing' };
  },
});

export const ART_TOOLS: readonly McpTool[] = [requestArtwork, getArtworkStatus, setPortraitKeep, deletePortrait, deleteAiKeyTool];
