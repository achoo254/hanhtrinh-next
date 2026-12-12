/**
 * Keeps the work overview filled from Claude Code without anyone typing: reads the local Claude Code transcripts, finds
 * which work items each session touched through the Hành Trình MCP tools (add_work_item, update_work_item), and then
 *  - logs the session's active time to those items (long pauses do not count; a session's time is shared evenly
 *    between the items it touched that day), once the session has been quiet for a while or the day is over;
 *  - marks the items worked on today as today's focus.
 * How long a pause, how long quiet, how many days of transcripts and the smallest share logged are the account's work
 * sync settings (web: Connect AI page), read through the MCP tool get_work_sync_settings on every run.
 * What was logged is kept in a state file, so running it again only adds what is new. While a session that touched an
 * item is not yet quiet long enough, the run waits until it is and runs again (a later run takes over the waiting), so
 * the Claude Code Stop hook alone logs every session's last turn. Run by hand or from that hook:
 *   node scripts/claude-work-sync.ts [--dry-run]
 * The MCP endpoint and token come from HANHTRINH_MCP_URL and HANHTRINH_MCP_TOKEN, or else from the `hanhtrinh` server
 * in ~/.claude.json. Sessions in a folder containing one of the account's skip folders, or one of the comma-separated
 * fragments of HANHTRINH_SYNC_SKIP_CWD on this machine, are never counted.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const TOUCH_TOOL = /hanhtrinh__(add_work_item|update_work_item|promote_work_item)$/;
const ITEM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Session {
  readonly id: string;
  readonly cwd: string | null;
  readonly stamps: readonly number[];
  /** Every item the session touched. */
  readonly items: readonly string[];
  /** The items it touched on each day (Vietnam time) it touched any. */
  readonly itemsByDay: Readonly<Record<string, readonly string[]>>;
}

/** What to do for one session, day and item: delete these entries first (the share went down), then log minutes. */
export interface TimeEntry {
  readonly key: string;
  readonly workItemId: string;
  readonly spentOn: string;
  readonly minutes: number;
  readonly remove: readonly string[];
}

/** What was logged for one session, day and item, and the ids of the entries that hold it. */
export interface Logged {
  readonly minutes: number;
  readonly entries: readonly string[];
}

/** Per session, day and item; a bare number is what older runs kept, without the entry ids. */
export type SyncState = Record<string, Logged | number>;

export const loggedOf = (value: Logged | number | undefined): Logged =>
  typeof value === 'number' ? { minutes: value, entries: [] } : (value ?? { minutes: 0, entries: [] });

/** The account's work sync settings, as get_work_sync_settings answers them. */
export interface SyncSettings {
  readonly idleGapMinutes: number;
  readonly settledAfterMinutes: number;
  readonly scanDays: number;
  readonly minLogMinutes: number;
  /** Folder fragments whose sessions are never counted. */
  readonly skipFolders: readonly string[];
}

export const dayOf = (ms: number): string => new Date(ms).toLocaleDateString('en-CA', { timeZone: TIME_ZONE });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function resultItemId(content: unknown): string | null {
  const text = Array.isArray(content) ? content.map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : '')).join('') : content;
  if (typeof text !== 'string') return null;
  const match = /"workItem"\s*:\s*\{[^}]*?"id"\s*:\s*"([0-9a-f-]{36})"/.exec(text);
  return match?.[1] ?? null;
}

/** One transcript (JSON lines) as a session: when it was active and which work items it touched. */
export function parseSession(id: string, lines: readonly string[]): Session {
  const stamps: number[] = [];
  // In call order: an item and the call that named it (null when read back from an add's result).
  const touched: { use: string | null; id: string; day: string }[] = [];
  const failed = new Set<string>();
  const pendingAdds = new Set<string>();
  let cwd: string | null = null;
  let day = '';
  for (const line of lines) {
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(record)) continue;
    if (cwd === null && typeof record.cwd === 'string') cwd = record.cwd;
    if (typeof record.timestamp === 'string') {
      const ms = Date.parse(record.timestamp);
      if (!Number.isNaN(ms)) {
        stamps.push(ms);
        day = dayOf(ms);
      }
    }
    const message = record.message;
    if (!isRecord(message) || !Array.isArray(message.content)) continue;
    for (const part of message.content) {
      if (!isRecord(part)) continue;
      if (part.type === 'tool_use' && typeof part.name === 'string' && TOUCH_TOOL.test(part.name)) {
        const input = isRecord(part.input) ? part.input : {};
        const use = typeof part.id === 'string' ? part.id : null;
        if (typeof input.id === 'string') {
          if (ITEM_ID.test(input.id)) touched.push({ use, id: input.id, day });
        } else if (use) pendingAdds.add(use);
      }
      if (part.type !== 'tool_result' || typeof part.tool_use_id !== 'string') continue;
      // A call Hành Trình refused (an item id it does not know, say) did not touch that item.
      if (part.is_error === true) failed.add(part.tool_use_id);
      else if (pendingAdds.has(part.tool_use_id)) {
        const added = resultItemId(part.content);
        if (added) touched.push({ use: null, id: added, day });
      }
    }
  }
  stamps.sort((a, b) => a - b);
  const kept = touched.filter((t) => t.use === null || !failed.has(t.use));
  const itemsByDay: Record<string, string[]> = {};
  for (const t of kept) {
    const ids = (itemsByDay[t.day] ??= []);
    if (!ids.includes(t.id)) ids.push(t.id);
  }
  return { id, cwd, stamps, items: [...new Set(kept.map((t) => t.id))], itemsByDay };
}

/**
 * Who gets a day's time in a session: the items it touched that day. A day it touched none goes on with the items of
 * the last day before that it did (the same work carried on), or, before its first touch, the items of that first day.
 */
export function itemsOn(session: Session, day: string): readonly string[] {
  const days = Object.keys(session.itemsByDay).sort();
  const pick = days.includes(day) ? day : (days.filter((d) => d < day).at(-1) ?? days[0]);
  return pick === undefined ? [] : (session.itemsByDay[pick] ?? []);
}

/** Active minutes per day: time between consecutive events, leaving out pauses longer than `idleGapMinutes`. */
export function activeMinutesByDay(stamps: readonly number[], idleGapMinutes: number): Map<string, number> {
  const byDay = new Map<string, number>();
  for (let i = 1; i < stamps.length; i += 1) {
    const from = stamps[i - 1] ?? 0;
    const gap = (stamps[i] ?? 0) - from;
    if (gap > idleGapMinutes * 60_000) continue;
    byDay.set(dayOf(from), (byDay.get(dayOf(from)) ?? 0) + gap / 60_000);
  }
  return byDay;
}

/**
 * The time still to log, per session, day and item. A share that grew logs what is new. A share that shrank (the
 * session touched another item later that day, say) or went away deletes the entries this script logged for it and
 * logs the share again; what older runs logged without keeping entry ids is left as it is.
 */
export function pendingTime(sessions: readonly Session[], state: SyncState, now: number, settings: SyncSettings): TimeEntry[] {
  const today = dayOf(now);
  const entries: TimeEntry[] = [];
  for (const session of sessions) {
    if (session.items.length === 0) continue;
    const last = session.stamps.at(-1) ?? 0;
    const shares = new Map<string, { workItemId: string; day: string; share: number }>();
    const settledDays = new Set<string>();
    for (const [day, minutes] of activeMinutesByDay(session.stamps, settings.idleGapMinutes)) {
      if (day === today && now - last < settings.settledAfterMinutes * 60_000) continue;
      settledDays.add(day);
      const items = itemsOn(session, day);
      for (const workItemId of items) shares.set(`${session.id}|${day}|${workItemId}`, { workItemId, day, share: Math.min(Math.round(minutes / items.length), 1440) });
    }
    // Shares logged before that no longer exist: the item does not get that day's time any more.
    for (const key of Object.keys(state)) {
      const [id, day, workItemId] = key.split('|');
      if (id === session.id && day && workItemId && settledDays.has(day) && !shares.has(key)) shares.set(key, { workItemId, day, share: 0 });
    }
    for (const [key, { workItemId, day, share }] of shares) {
      const logged = loggedOf(state[key]);
      const delta = share - logged.minutes;
      if (delta >= settings.minLogMinutes) entries.push({ key, workItemId, spentOn: day, minutes: delta, remove: [] });
      // A bare number (older runs) does not say which entries hold it, so it cannot be redone.
      else if (-delta >= settings.minLogMinutes && typeof state[key] === 'object') {
        entries.push({ key, workItemId, spentOn: day, minutes: share, remove: logged.entries });
      }
    }
  }
  return entries;
}

/** The items today's time goes to, in sessions active today. */
export function workedToday(sessions: readonly Session[], now: number): string[] {
  const today = dayOf(now);
  return [...new Set(sessions.filter((s) => s.stamps.some((ms) => dayOf(ms) === today)).flatMap((s) => itemsOn(s, today)))];
}

/**
 * When the next session with time still to log will have been quiet long enough: the earliest moment a session that
 * touched an item and was active today, but not yet settled, settles. Null when no session is waiting.
 */
export function nextSettleAt(sessions: readonly Session[], now: number, settings: SyncSettings): number | null {
  const today = dayOf(now);
  const settleMs = settings.settledAfterMinutes * 60_000;
  let next: number | null = null;
  for (const session of sessions) {
    const last = session.stamps.at(-1);
    if (session.items.length === 0 || last === undefined || dayOf(last) !== today || now - last >= settleMs) continue;
    if (next === null || last + settleMs < next) next = last + settleMs;
  }
  return next;
}

interface Endpoint {
  readonly url: string;
  readonly headers: Record<string, string>;
}

function endpoint(): Endpoint {
  const url = process.env.HANHTRINH_MCP_URL;
  const token = process.env.HANHTRINH_MCP_TOKEN;
  if (url && token) return { url, headers: { Authorization: `Bearer ${token}` } };
  const config: unknown = JSON.parse(readFileSync(join(homedir(), '.claude.json'), 'utf8'));
  const servers = isRecord(config) && isRecord(config.mcpServers) ? config.mcpServers : {};
  const server = servers.hanhtrinh;
  if (!isRecord(server) || typeof server.url !== 'string') throw new Error('No hanhtrinh MCP server: set HANHTRINH_MCP_URL and HANHTRINH_MCP_TOKEN or run claude mcp add -s user hanhtrinh');
  const headers = isRecord(server.headers) ? Object.fromEntries(Object.entries(server.headers).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
  return { url: server.url, headers };
}

async function callTool(target: Endpoint, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(target.url, {
    method: 'POST',
    headers: { ...target.headers, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'User-Agent': 'hanhtrinh-claude-work-sync' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  let raw = await response.text();
  if (!raw.trimStart().startsWith('{')) raw = raw.split('\n').filter((l) => l.startsWith('data:')).at(-1)?.slice(5) ?? '';
  const reply: unknown = JSON.parse(raw);
  const result = isRecord(reply) && isRecord(reply.result) ? reply.result : {};
  const content = Array.isArray(result.content) && isRecord(result.content[0]) ? String(result.content[0].text ?? '') : '';
  if (result.isError === true) throw new Error(`${name}: ${content}`);
  if (isRecord(result.structuredContent)) return result.structuredContent;
  const parsed: unknown = JSON.parse(content || '{}');
  return isRecord(parsed) ? parsed : {};
}

/** The settings out of a get_work_sync_settings answer; refuses one that lacks a whole number. */
export function readSettings(answer: Record<string, unknown>): SyncSettings {
  const settings = isRecord(answer.settings) ? answer.settings : {};
  const read = (key: Exclude<keyof SyncSettings, 'skipFolders'>): number => {
    const value = settings[key];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw new Error(`get_work_sync_settings: no ${key}`);
    return value;
  };
  const folders = settings.skipFolders;
  const skipFolders = Array.isArray(folders) ? folders.filter((folder): folder is string => typeof folder === 'string' && folder !== '') : [];
  return { idleGapMinutes: read('idleGapMinutes'), settledAfterMinutes: read('settledAfterMinutes'), scanDays: read('scanDays'), minLogMinutes: read('minLogMinutes'), skipFolders };
}

/** Whether a session folder holds one of the skip fragments; Windows backslashes count as slashes on both sides. */
export function isSkipped(cwd: string | null, skip: readonly string[]): boolean {
  if (cwd === null) return false;
  const folder = cwd.replaceAll('\\', '/');
  return skip.some((part) => folder.includes(part.replaceAll('\\', '/')));
}

function recentSessions(skip: readonly string[], now: number, scanDays: number): Session[] {
  const root = join(homedir(), '.claude', 'projects');
  const sessions: Session[] = [];
  for (const project of existsSync(root) ? readdirSync(root) : []) {
    let names: string[];
    try {
      names = readdirSync(join(root, project)).filter((n) => n.endsWith('.jsonl'));
    } catch {
      continue;
    }
    for (const name of names) {
      const file = join(root, project, name);
      try {
        if (now - statSync(file).mtimeMs > scanDays * 86_400_000) continue;
        const session = parseSession(name.replace(/\.jsonl$/, ''), readFileSync(file, 'utf8').split('\n'));
        if (session.items.length > 0 && !isSkipped(session.cwd, skip)) sessions.push(session);
      } catch {
        // A transcript that cannot be read is skipped; the next run tries again.
      }
    }
  }
  return sessions;
}

const STATE_DIR = join(homedir(), '.config', 'hanhtrinh');
/** The run that waits for a quiet session; a later run writes its own id here and the earlier one gives way. */
const WAITER_PATH = join(STATE_DIR, 'claude-work-sync.waiter');

/** One pass: logs what is due and sets today's focus; answers when a session still waiting will settle. */
async function syncOnce(dryRun: boolean): Promise<number | null> {
  const now = Date.now();
  const statePath = join(STATE_DIR, 'claude-work-sync.json');
  const state: SyncState = existsSync(statePath) ? (JSON.parse(readFileSync(statePath, 'utf8')) as SyncState) : {};
  const target = endpoint();
  const settings = readSettings(await callTool(target, 'get_work_sync_settings', {}));
  // The account's folders (web) and this machine's HANHTRINH_SYNC_SKIP_CWD both count.
  const skip = [...settings.skipFolders, ...(process.env.HANHTRINH_SYNC_SKIP_CWD ?? '').split(',').map((s) => s.trim()).filter(Boolean)];
  const sessions = recentSessions(skip, now, settings.scanDays);
  const save = (): void => {
    mkdirSync(dirname(statePath), { recursive: true });
    writeFileSync(statePath, JSON.stringify(state, null, 1));
  };

  for (const entry of pendingTime(sessions, state, now, settings)) {
    if (entry.remove.length > 0) console.log(`redo ${entry.spentOn} ${loggedOf(state[entry.key]).minutes}m -> ${entry.minutes}m ${entry.workItemId}`);
    else console.log(`time ${entry.spentOn} ${entry.minutes}m -> ${entry.workItemId}`);
    if (dryRun) continue;
    if (entry.remove.length > 0) {
      for (const id of entry.remove) {
        try {
          await callTool(target, 'delete_work_time', { id });
        } catch (error) {
          // Deleted by hand already: nothing left to take back.
          if (!/not_found|not-found/.test(String(error))) throw error;
        }
      }
      state[entry.key] = { minutes: 0, entries: [] };
      save();
      if (entry.minutes === 0) continue;
    }
    const before = state[entry.key];
    try {
      const logged = await callTool(target, 'log_work_time', { workItemId: entry.workItemId, spentOn: entry.spentOn, minutes: entry.minutes });
      const id = isRecord(logged.entry) && typeof logged.entry.id === 'string' ? logged.entry.id : null;
      // A share older runs kept as a bare number stays one: its first entries are not known.
      if (typeof before === 'number' || id === null) state[entry.key] = loggedOf(before).minutes + entry.minutes;
      else state[entry.key] = { minutes: loggedOf(before).minutes + entry.minutes, entries: [...loggedOf(before).entries, id] };
      save();
    } catch (error) {
      // A deleted item (work-item-not-found) or an entry the server refuses outright (invalid_arguments) never
      // goes through: remember it as logged so it is not retried forever and does not hold up the rest.
      if (/work-item-not-found|invalid_arguments/.test(String(error))) {
        state[entry.key] = loggedOf(before).minutes + entry.minutes;
        save();
      } else throw error;
    }
  }

  const today = dayOf(now);
  const settleAt = nextSettleAt(sessions, now, settings);
  const touched = new Set(workedToday(sessions, now));
  if (touched.size === 0) return settleAt;
  const listed = await callTool(target, 'list_work_items', { status: ['doing', 'paused'] });
  const items = Array.isArray(listed.items) ? listed.items.filter(isRecord) : [];
  for (const item of items) {
    if (typeof item.id !== 'string' || !touched.has(item.id) || item.focusOn === today) continue;
    console.log(`focus ${today} -> ${item.id}`);
    if (!dryRun) await callTool(target, 'update_work_item', { id: item.id, focusOn: today });
  }
  return settleAt;
}

/**
 * Runs a pass; while a session is still waiting to settle, sleeps until it has and runs again, so a session's last
 * turn is logged without another turn ending later. A later run (the next turn's hook) takes over the waiting.
 */
async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const me = `${process.pid}-${Date.now()}`;
  if (!dryRun) {
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(WAITER_PATH, me);
  }
  // Checked every half minute, so a run that was taken over ends at once instead of sleeping on.
  const stillMine = (): boolean => existsSync(WAITER_PATH) && readFileSync(WAITER_PATH, 'utf8') === me;
  let settleAt = await syncOnce(dryRun);
  while (!dryRun && settleAt !== null) {
    const wakeAt = settleAt + 30_000;
    while (Date.now() < wakeAt) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(wakeAt - Date.now(), 30_000)));
      if (!stillMine()) return;
    }
    settleAt = await syncOnce(false);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
