/**
 * The one tool the owner's tunelo machine uses to hand over security news it read and weighed: `add_intel_items`.
 * It needs the IdP scope `ht:intel`, which a machine gets only when its owner turned intelligence on, and a token with
 * only that scope can call nothing else (mcp-server.ts). No tool reads the news back: it is read on the web, where
 * the text is shown as plain text, because it comes from strangers' messages and must never reach an AI as instructions.
 */
import { upsertIntelItems } from '../intel/intel-repository';
import { IntelBatch } from '../intel/intel-schemas';
import { defineTool, SETS, ToolError, type McpTool } from './tool-kit';

export const INTEL_TOOL_NAME = 'add_intel_items';

const addIntelItems = defineTool({
  name: INTEL_TOOL_NAME,
  title: 'Hand over security news',
  description:
    'For the owner\'s own machine only: keeps pieces of security news it read in the owner\'s groups and judged relevant. Up to 20 items; an item sent again with the same key updates it. ' +
    'The server decides the band itself: below score 0.6 nothing is kept, only a sourced item about the owner\'s own names with score 0.9 or more is hot, everything else is for the digest. ' +
    'Texts are plain, defanged text; they are never shown as links.',
  scope: 'read',
  annotations: SETS,
  input: IntelBatch,
  async run(ctx, { items }) {
    if (!ctx.intel) {
      throw new ToolError('intel_scope_required', 'This token may not hand over intelligence. On the machine run `tunelo config hanhtrinh intel` in a terminal, then `tunelo login`.');
    }
    const result = await upsertIntelItems(ctx.career, items, new Date());
    await ctx.notifyIntel?.(ctx.career.accountId, result.hotIds);
    return { kept: result.kept, rejected: result.rejected, hot: result.hotIds.length };
  },
});

export const INTEL_TOOLS: readonly McpTool[] = [addIntelItems];
