/**
 * The MCP methods this server answers, one JSON-RPC message at a time (Streamable HTTP, stateless: no session, no
 * server stream, one JSON answer per POST): `initialize`, `ping`, `tools/list`, `tools/call`, `prompts/list`,
 * `prompts/get`; notifications are taken and not answered. A tool that fails answers a tool result marked `isError`
 * with `{error: {code, message}}`; a tool the token's scope does not allow is a JSON-RPC error (INSUFFICIENT_SCOPE).
 * An IdP token whose account never signed in here has no tool context: its tool calls answer `{SERVER_NAME}_account_required`.
 */
import { databaseErrorAsHttp } from '../database-errors';
import { HttpError } from '../http-error';
import { ART_TOOLS } from './art-tools';
import { ASSESSMENT_PROMPTS, ASSESSMENT_TOOLS } from './assessment-tools';
import { DELETE_TOOLS } from './delete-tools';
import { GOAL_TOOLS } from './goal-tools';
import { INTEL_TOOL_NAME, INTEL_TOOLS } from './intel-tools';
import { INTEL_TRIAGE_PROMPTS, INTEL_TRIAGE_TOOLS } from './intel-triage';
import { PUBLIC_TOOLS } from './public-tools';
import { READ_TOOLS } from './read-tools';
import { RECOMMENDATION_TOOLS } from './recommendation-tools';
import { RECORD_LIST_TOOLS } from './record-list-tools';
import { REMINDER_TOOLS } from './reminder-tools';
import type { TokenScope } from './personal-tokens';
import { APP_NAME, SERVER_NAME, ToolError, type McpPrompt, type McpTool, type ToolContext } from './tool-kit';
import { UPDATE_TOOLS } from './update-tools';
import { WRITE_TOOLS } from './write-tools';

/**
 * Every tool. Over MCP a person can do everything the web does with their career data, except on purpose: making or
 * revoking personal tokens (a token must not mint or revoke tokens), deleting the account (decided at the IdP), and
 * uploading a portrait (see art-tools.ts).
 */
export const TOOLS: readonly McpTool[] = [
  ...READ_TOOLS,
  ...RECORD_LIST_TOOLS,
  ...WRITE_TOOLS,
  ...UPDATE_TOOLS,
  ...GOAL_TOOLS,
  ...ART_TOOLS,
  ...PUBLIC_TOOLS,
  ...ASSESSMENT_TOOLS,
  ...RECOMMENDATION_TOOLS,
  ...REMINDER_TOOLS,
  ...INTEL_TOOLS,
  ...INTEL_TRIAGE_TOOLS,
  ...DELETE_TOOLS,
];
const TOOL_BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

/** Prompts clients offer as commands: the skill assessment, in Vietnamese and English. */
export const PROMPTS: readonly McpPrompt[] = [...ASSESSMENT_PROMPTS, ...INTEL_TRIAGE_PROMPTS];
const PROMPT_BY_NAME = new Map(PROMPTS.map((prompt) => [prompt.name, prompt]));

/** JSON-RPC error codes. INSUFFICIENT_SCOPE is this server's own (the implementation-defined range). */
export const RPC = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INSUFFICIENT_SCOPE: -32001,
  ACCOUNT_REQUIRED: -32002,
} as const;

/** What the model reads when the IdP account behind a token has no account here yet; never created over MCP. */
export const ACCOUNT_REQUIRED = {
  code: `${SERVER_NAME}_account_required`,
  message: `Sign in to ${APP_NAME} once on the web to create your account, then retry.`,
} as const;

/** Protocol revisions this server speaks; a client asking for another gets the latest. */
const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: SERVER_NAME, title: APP_NAME, version: '1.0.0' };

const INSTRUCTIONS = `Tools act on one person's ${APP_NAME} account: their career memory (jobs, projects, income per year, salary, skills, certifications, journal). Nobody else's data is reachable.
Start with get_profile_summary: it shows what is recorded and the ids other tools take; list_records gives the full records of one kind (certifications, journal, salary changes, income years, goals of every year); get_plan_progress shows this year's roadmap and the goals of the years ahead. request_artwork queues a high-tech illustration of a job or a year for the timeline. For a skill assessment, follow the prompt danh-gia-nang-luc (or skill-review): get_assessment_context, web search for sourced trends, then save_assessment.
When the person tells their story (an old CV, a LinkedIn profile, a long message), split it into records and write each with the matching tool; say briefly what you recorded.
Everything the web does can be done here: add, change and delete every kind of record, goals and milestones, act on assessment recommendations, reminders, the portrait. Ask before overwriting a value they recorded earlier. The delete_* tools (and delete_portrait) delete for good, with no undo: always name what will be deleted and get the person's yes first.
Money is whole VND as integers ("600 triệu" = 600000000). Mark rough numbers or dates with estimated: true.
Income and salary are private: read them (get_profile_summary with include_income, compare_income_years, list_records of income or salary) only when the person asks about their pay, and show them only to the person in this conversation. Amounts also need the token's money permission: without it those tools answer money_scope_required, whose message says how to turn it on.
Not available here, on purpose: making or revoking personal tokens, deleting the account, uploading a portrait (all on the web).`;

export type JsonRpcId = string | number;

export interface JsonRpcRequest {
  readonly id: JsonRpcId | undefined;
  readonly method: string;
  readonly params: Readonly<Record<string, unknown>>;
}

export type JsonRpcAnswer =
  | { readonly jsonrpc: '2.0'; readonly id: JsonRpcId | null; readonly result: unknown }
  | { readonly jsonrpc: '2.0'; readonly id: JsonRpcId | null; readonly error: { readonly code: number; readonly message: string } };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The request in `body`, or null when it is not one JSON-RPC 2.0 request or notification. */
export function jsonRpcRequestOf(body: unknown): JsonRpcRequest | null {
  if (!isRecord(body) || body.jsonrpc !== '2.0' || typeof body.method !== 'string') return null;
  const { id, params } = body;
  if (id !== undefined && typeof id !== 'string' && typeof id !== 'number') return null;
  if (params !== undefined && !isRecord(params)) return null;
  return { id, method: body.method, params: params ?? {} };
}

export const rpcError = (id: JsonRpcId | null, code: number, message: string): JsonRpcAnswer => ({ jsonrpc: '2.0', id, error: { code, message } });
const rpcResult = (id: JsonRpcId, result: unknown): JsonRpcAnswer => ({ jsonrpc: '2.0', id, result });

/** What the model reads for a repository's refusal (`too-many-records` → `too_many_records`). */
const HTTP_MESSAGES: Readonly<Record<string, string>> = {
  not_found: 'No such record for this account; get_profile_summary lists the ids.',
  position_not_found: 'positionId is not one of this account\'s jobs; get_profile_summary lists them.',
  too_many_records: 'This account already holds the most records of this kind allowed.',
  invalid_input: 'A field is not valid.',
  slug_taken: 'Another person already uses this slug; pick another.',
  slug_reserved: 'This slug is reserved; pick another.',
};

function failure(tool: string, error: unknown): { code: string; message: string } {
  if (error instanceof ToolError) return { code: error.code, message: error.message };
  const known = error instanceof HttpError ? error : databaseErrorAsHttp(error);
  if (known) {
    const code = known.code.replace(/-/g, '_');
    const details = Object.entries(known.extra).map(([key, value]) => `${key}: ${value}`);
    return { code, message: [HTTP_MESSAGES[code] ?? code, ...details].join(' ') };
  }
  // Never the arguments or the error's text: either may carry personal data.
  console.error('mcp: tool failed', tool, error instanceof Error ? error.name : typeof error);
  return { code: 'internal', message: 'internal error' };
}

const textContent = (value: unknown) => [{ type: 'text', text: JSON.stringify(value) }];

async function callTool(tool: McpTool, ctx: ToolContext | null, args: unknown) {
  if (!ctx) return { content: textContent({ error: ACCOUNT_REQUIRED }), isError: true };
  try {
    const value = await tool.call(ctx, args);
    // Through JSON once, so dates are strings in both forms.
    const structured = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
    return { content: textContent(structured), structuredContent: structured, isError: false };
  } catch (error) {
    return { content: textContent({ error: failure(tool.name, error) }), isError: true };
  }
}

const stringArguments = (value: unknown): Record<string, string> | null => {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  return entries.every((entry): entry is [string, string] => typeof entry[1] === 'string') ? Object.fromEntries(entries) : null;
};

/**
 * The answer to `request` for a caller with `scope`. `context` builds the caller's tool context, only for the methods
 * that need it (`tools/call`, `prompts/get`); null when the IdP account has no account here.
 */
export async function answer(
  request: JsonRpcRequest & { readonly id: JsonRpcId },
  scope: TokenScope,
  context: () => Promise<ToolContext | null>,
  /** A token with only `ht:intel`: it sees and calls the intelligence tool and nothing else. */
  intelOnly = false,
): Promise<JsonRpcAnswer> {
  const { id, method, params } = request;
  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      const protocolVersion = typeof asked === 'string' && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0];
      return rpcResult(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, {
        tools: TOOLS.filter((tool) => !intelOnly || tool.name === INTEL_TOOL_NAME).map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
      });
    case 'tools/call': {
      const tool = typeof params.name === 'string' ? TOOL_BY_NAME.get(params.name) : undefined;
      if (!tool) return rpcError(id, RPC.INVALID_PARAMS, `Unknown tool: ${String(params.name)}`);
      if (intelOnly && tool.name !== INTEL_TOOL_NAME) {
        return rpcError(id, RPC.INSUFFICIENT_SCOPE, `insufficient_scope: this token carries only ht:intel and may call only ${INTEL_TOOL_NAME}.`);
      }
      if (tool.scope === 'read_write' && scope !== 'read_write') {
        return rpcError(
          id,
          RPC.INSUFFICIENT_SCOPE,
          `insufficient_scope: ${tool.name} writes data and this token is read-only. Ask the person for a token that may write: a read and write personal token on the web page Connect AI (/connect-ai), or sign in again through Tunelo granting ht:write.`,
        );
      }
      return rpcResult(id, await callTool(tool, await context(), params.arguments));
    }
    case 'prompts/list':
      return rpcResult(id, { prompts: (intelOnly ? [] : PROMPTS).map(({ name, title, description, arguments: args }) => ({ name, title, description, arguments: args })) });
    case 'prompts/get': {
      if (intelOnly) return rpcError(id, RPC.INSUFFICIENT_SCOPE, 'insufficient_scope: this token carries only ht:intel.');
      const prompt = typeof params.name === 'string' ? PROMPT_BY_NAME.get(params.name) : undefined;
      if (!prompt) return rpcError(id, RPC.INVALID_PARAMS, `Unknown prompt: ${String(params.name)}`);
      const args = stringArguments(params.arguments);
      if (!args) return rpcError(id, RPC.INVALID_PARAMS, 'Prompt arguments must be strings.');
      const ctx = await context();
      if (!ctx) return rpcError(id, RPC.ACCOUNT_REQUIRED, `${ACCOUNT_REQUIRED.code}: ${ACCOUNT_REQUIRED.message}`);
      try {
        return rpcResult(id, await prompt.get(ctx, args));
      } catch (error) {
        const { message } = failure(prompt.name, error);
        return rpcError(id, RPC.INVALID_PARAMS, message);
      }
    }
    default:
      return rpcError(id, RPC.METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}
