/**
 * What the MCP tools and prompts share: who calls (one account, through a personal token or an IdP access token), how a tool is
 * declared (its scope, a zod input checked at the boundary, the JSON Schema clients read) and how it fails
 * (`ToolError`, a code the model can act on). Tools only call the owner-scoped career repositories with the zod schemas
 * of career/schemas.ts: the same rules as the web, nothing of their own.
 */
import { z } from 'zod';
import brandConfig from '../../../../brand.config.json';
import type { ArtContext } from '../art/art-store';
import type { CareerContext } from '../career/career-context';
import type { TokenScope } from './personal-tokens';

/** The product's name (brand.config.json), in tool texts and the server's info. */
export const APP_NAME = brandConfig.appName;
/** The MCP server's short name: the first label of the web host (`hanhtrinh` of `hanhtrinh.{domain}`). */
export const SERVER_NAME = brandConfig.hostTemplates.web.split('.')[0] ?? 'career';

/** One call: the account's career context and what its token may do. */
export interface ToolContext {
  readonly career: CareerContext;
  /** The same account's artwork queue and files. */
  readonly art: ArtContext;
  /** Where people open the app (no trailing slash), for links a tool hands out. */
  readonly publicUrl: string;
  readonly scope: TokenScope;
  /** May see and change amounts (money-access.ts). */
  readonly money: boolean;
  /** May hand over security news (the IdP scope `ht:intel`, intel-tools.ts). */
  readonly intel: boolean;
  /** Tells the owner's Telegram that hot news is waiting; absent in tests without a bot. */
  readonly notifyIntel?: (accountId: string, hotIds: readonly string[]) => Promise<void>;
}

/** A failure the model can read and act on: `{error: {code, message}}` in a tool result marked `isError`. */
export class ToolError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ToolError';
  }
}

export interface ToolAnnotations {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
}

export const READ_ONLY: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
/** Adds or changes a record; never deletes one. */
export const WRITES: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
/** Sets a record to the given values: calling it twice with the same arguments changes nothing more. */
export const SETS: ToolAnnotations = { ...WRITES, idempotentHint: true };
/** Deletes a record for good (no undo, no trash): clients should confirm with the person first. */
export const DELETES: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };

/** Text shared by the descriptions of tools that delete. */
export const DELETE_RULES = 'This deletes for good: there is no undo and no trash. Ask the person to confirm first, naming what will be deleted.';

export interface McpTool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  /** `read_write` tools are refused to a `read` token. */
  readonly scope: TokenScope;
  readonly annotations: ToolAnnotations;
  readonly inputSchema: Record<string, unknown>;
  /** Checks `args` against the tool's input, then runs it; throws ToolError or a repository's HttpError. */
  call(ctx: ToolContext, args: unknown): Promise<Record<string, unknown>>;
}

/** "field: problem; …" for the model, from a zod failure. */
export function issuesText(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || 'arguments'}: ${issue.message}`).join('; ');
}

/** `schema.parse(value)`, failing as `invalid_arguments` the model can correct. */
export function parseArguments<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ToolError('invalid_arguments', issuesText(parsed.error));
  return parsed.data;
}

export function defineTool<S extends z.ZodType>(def: {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly scope: TokenScope;
  readonly annotations: ToolAnnotations;
  readonly input: S;
  run(ctx: ToolContext, input: z.infer<S>): Promise<Record<string, unknown>>;
}): McpTool {
  const { input, run, ...meta } = def;
  return {
    ...meta,
    inputSchema: { ...z.toJSONSchema(input, { io: 'input' }) },
    async call(ctx, args) {
      const parsed = input.safeParse(args ?? {});
      if (!parsed.success) throw new ToolError('invalid_arguments', issuesText(parsed.error));
      return run(ctx, parsed.data);
    },
  };
}

/** A prompt clients list with prompts/list and fetch with prompts/get. */
export interface McpPrompt {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly arguments: readonly { readonly name: string; readonly description: string; readonly required: boolean }[];
  /** The prompt's messages for the caller; throws ToolError on bad arguments. */
  get(ctx: ToolContext, args: Readonly<Record<string, string>>): Promise<{ readonly description?: string; readonly messages: readonly unknown[] }>;
}

/** Text shared by the descriptions of tools that take money. */
export const MONEY_RULES =
  'Amounts are whole Vietnamese dong (VND) as integers, never strings or millions: "600 triệu" = 600000000, "35tr" = 35000000, "1,2 tỷ" = 1200000000. ' +
  'Set estimated: true when the person only remembers roughly ("khoảng", "tầm", "about").';
/** Text shared by the descriptions of tools that take a record's translations; `fields` names the texts translated. */
export const translationRules = (fields: string): string =>
  `translations (optional): the English and Simplified Chinese versions of ${fields} for the public CV, which shows the language of whoever views it and falls back to the original (Vietnamese) for any text missing. ` +
  `An object with only the keys "en" and "zh-CN", each holding only ${fields}: a text given is set, null or "" removes that field, a field or language left out stays; null for a language removes it, null for the whole object removes every translation. ` +
  'Translate faithfully, only when the person asks.';
/** Text shared by the descriptions of tools that write a job, project or achievement the public CV can show. */
export const CV_ITEM_RULES =
  'cvShown (default false) picks it for the public CV. cvText ({title, description?, translations?}) is what the CV shows INSTEAD of title, description and translations, so the detailed record stays private; ' +
  'it is replaced as a whole each time (send every language again), null removes it and the CV would show the detailed texts. Set them only when the person asks. ' +
  'For work at an employer, describe the role in general words: no technology tied to a product, no architecture, internal tools or figures. ' +
  'This only drafts the CV: a change shows after the person approves it on the web (Profile → Public CV → Review), never through a tool; hiding or clearing something takes effect at once.';
/** Text shared by the descriptions of tools that take dates. */
export const DATE_RULES = 'Dates are YYYY-MM-DD; when only the month or year is known, use the first day (2021-03 → 2021-03-01) and set estimated: true where the tool has it.';
