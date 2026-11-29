/**
 * The reminders the web shows as banners on the dashboard (docs/reminders.md): end of a quarter, a new year, a lost
 * Telegram link. Same store as /api/banners. Linking Telegram stays on the web: it is one tap in Telegram, and the
 * link code must not pass through a third party's AI.
 */
import { z } from 'zod';
import { bannersFor, dismissBanner, isBannerId } from '../reminders/reminder-store';
import { defineTool, READ_ONLY, SETS, ToolError, type McpTool } from './tool-kit';

const getReminders = defineTool({
  name: 'get_reminders',
  title: 'Reminders due now',
  description:
    'The reminders due now, as the dashboard banners show them: "quarter-review" (a quarter just ended: time to note what happened and update income), "new-year" (review last year, plan this one), ' +
    '"telegram-lost" (the Telegram reminders stopped reaching the person; they relink on the web page Profile). Bring them up with the person, then dismiss_reminder.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({}),
  async run({ career }) {
    return { items: await bannersFor(career.db, career.accountId, new Date()) };
  },
});

const dismissReminder = defineTool({
  name: 'dismiss_reminder',
  title: 'Close a reminder',
  description: 'Closes a reminder for good (its banner no longer shows on the web) by its id from get_reminders, e.g. "2026-Q4", "2027-new-year", "telegram-lost".',
  scope: 'read_write',
  annotations: SETS,
  input: z.strictObject({ id: z.string().max(40) }),
  async run({ career }, { id }) {
    if (!isBannerId(id)) throw new ToolError('not_found', 'No reminder with this id; get_reminders lists them.');
    await dismissBanner(career.db, career.accountId, id, new Date());
    return { dismissed: id };
  },
});

export const REMINDER_TOOLS: readonly McpTool[] = [getReminders, dismissReminder];
