/**
 * The write tools (scope `read_write`): each takes the zod schema of the matching REST route (career/schemas.ts) and
 * calls the same owner-scoped repository, so a record an agent writes is exactly one the web form could have written.
 * Changing the records the add_* tools write is in update-tools.ts, deleting in delete-tools.ts.
 */
import { z } from 'zod';
import { salaryChangesRepository, upsertIncomeYear } from '../career/income-repository';
import { createAchievement, positionsRepository } from '../career/positions-repository';
import { updateProfile } from '../career/profile-repository';
import { certificationsRepository, journalRepository, skillsRepository } from '../career/records-repository';
import {
  AchievementCreate,
  careerYear,
  CertificationCreate,
  IncomeYearUpsert,
  JournalCreate,
  PositionCreate,
  PositionPatch,
  ProfileUpdate,
  SalaryChangeCreate,
  SkillCreate,
  SkillPatch,
} from '../career/schemas';
import { requireMoney } from './money-access';
import { CV_ITEM_RULES, DATE_RULES, defineTool, MONEY_RULES, parseArguments, SETS, ToolError, translationRules, WRITES, type McpTool } from './tool-kit';

const recordId = z.uuid();
const notFound = (what: string): ToolError => new ToolError('not_found', `No ${what} with this id for this account; get_profile_summary lists the ids.`);

const upsertPosition = defineTool({
  name: 'upsert_position',
  title: 'Add or change a job',
  description:
    'Adds a job (position) the person held, or changes one when `id` is given (only the fields given change; null clears an optional one). ' +
    'To add: company, title and startDate are required; endDate null or omitted means it is the current job. ' +
    'industry (optional, ≤ 80 characters): the field of work (ngành) in a few words, e.g. "Dược phẩm", "Bán lẻ thực phẩm", "An ninh mạng"; ' +
    'it sets the scene of the job\'s AI picture together with description, so fill both when the person says what the company does and what they did. ' +
    `leaveReason: why they left (lý do nghỉ). ${DATE_RULES} ` +
    `${translationRules('title and description')} ${CV_ITEM_RULES} ` +
    'Projects and achievements of the job go in add_achievement, salary in add_salary_change; delete_position deletes a job. ' +
    'Example: {"company":"FPT Software","title":"Backend Developer","industry":"Phần mềm","startDate":"2019-07-01","endDate":"2022-03-01","estimated":true}; ' +
    'translating it later: {"id":"…","translations":{"en":{"title":"Backend Developer","description":"Built the payment APIs."},"zh-CN":{"title":"后端开发工程师"}}}.',
  scope: 'read_write',
  annotations: WRITES,
  input: PositionPatch.extend({ id: recordId.optional().describe('The position to change; omit to add a new one.') }),
  async run({ career }, { id, ...fields }) {
    if (id !== undefined) {
      const position = await positionsRepository.update(career, id, fields);
      if (!position) throw notFound('position');
      return { position, action: 'updated' };
    }
    const position = await positionsRepository.create(career, parseArguments(PositionCreate, fields));
    return { position, action: 'created' };
  },
});

const addAchievement = defineTool({
  name: 'add_achievement',
  title: 'Add a project or achievement to a job',
  description:
    'Adds a project (kind "project") or an achievement (kind "achievement": an award, a result with numbers, a promotion story) to one of the person\'s jobs. ' +
    `positionId comes from get_profile_summary or upsert_position. achievedOn is optional. ${DATE_RULES} ${translationRules('title and description')} ${CV_ITEM_RULES} ` +
    'Example: {"positionId":"…","kind":"achievement","title":"Giảm 30% chi phí hạ tầng","achievedOn":"2021-06-01","translations":{"en":{"title":"Cut infrastructure costs by 30%"},"zh-CN":{"title":"基础设施成本降低 30%"}}}.',
  scope: 'read_write',
  annotations: WRITES,
  input: AchievementCreate.extend({ positionId: recordId }),
  async run({ career }, { positionId, ...input }) {
    const achievement = await createAchievement(career, positionId, input);
    if (!achievement) throw notFound('position');
    return { achievement };
  },
});

const setIncomeYear = defineTool({
  name: 'set_income_year',
  title: 'Set the income of a year',
  description:
    'Records the income of one calendar year: gross (before tax), net (take-home), bonus and side income, each as actual and as target. ' +
    'Only the amounts given change; null clears one. ' +
    `${MONEY_RULES} ` +
    'Example: "năm 2025 net 600 triệu" → {"year":2025,"netActual":600000000}; "mục tiêu 2026 gross 1 tỷ" → {"year":2026,"grossTarget":1000000000}.',
  scope: 'read_write',
  annotations: SETS,
  input: IncomeYearUpsert.extend({ year: careerYear }),
  async run({ career, money }, { year, ...amounts }) {
    requireMoney({ money });
    return { incomeYear: await upsertIncomeYear(career, year, amounts) };
  },
});

const addSalaryChange = defineTool({
  name: 'add_salary_change',
  title: 'Add a change of monthly salary',
  description:
    'Records the monthly salary from a date on: when joining a job (reason "joined"), a raise ("raise"), a promotion ("promotion") or anything else ("other"). ' +
    `monthlySalary is per month. ${MONEY_RULES} positionId (optional) ties it to one of the person's jobs. ${DATE_RULES} ` +
    'Example: {"effectiveOn":"2023-01-01","monthlySalary":35000000,"reason":"raise"}.',
  scope: 'read_write',
  annotations: WRITES,
  input: SalaryChangeCreate,
  async run({ career, money }, input) {
    requireMoney({ money });
    return { salaryChange: await salaryChangesRepository.create(career, input) };
  },
});

const sameName = (a: string, b: string): boolean => a.trim().toLocaleLowerCase('vi') === b.trim().toLocaleLowerCase('vi');

const upsertSkill = defineTool({
  name: 'upsert_skill',
  title: 'Add or change a skill',
  description:
    'Adds a skill or changes one: by `id` when given, otherwise the skill with the same name (case-insensitive) is changed, so calling it again does not make a duplicate. ' +
    'Only the original name is matched; translations never are, and a name in English or Chinese is not looked up among them. ' +
    'level is 1–5 (1 beginner, 3 works alone, 5 expert) and is required when the skill is new (no id, no skill of that name yet); startedYear is the year they started learning it. ' +
    `${translationRules('name')} ` +
    'Example: {"name":"TypeScript","level":4,"startedYear":2018}; naming a skill in English and Chinese: {"name":"Quản lý dự án","translations":{"en":{"name":"Project management"},"zh-CN":{"name":"项目管理"}}}.',
  scope: 'read_write',
  annotations: SETS,
  input: SkillPatch.extend({
    id: recordId.optional().describe('The skill to change; omit to match by name or add.'),
    level: SkillPatch.shape.level.describe('1–5. Required when adding a new skill; optional when changing one.'),
  }),
  async run({ career }, { id, ...fields }) {
    if (id !== undefined) {
      const skill = await skillsRepository.update(career, id, fields);
      if (!skill) throw notFound('skill');
      return { skill, action: 'updated' };
    }
    const { name, ...rest } = fields;
    const same = name === undefined ? undefined : (await skillsRepository.list(career)).find((skill) => sameName(skill.name, name));
    if (same) {
      // Matched by name: the name stays as first written.
      const skill = await skillsRepository.update(career, same.id, rest);
      if (!skill) throw notFound('skill');
      return { skill, action: 'updated' };
    }
    return { skill: await skillsRepository.create(career, parseArguments(SkillCreate, fields)), action: 'created' };
  },
});

const addCertification = defineTool({
  name: 'add_certification',
  title: 'Add a certification',
  description:
    `Adds a certificate or certification: name required, issuer and issuedOn optional. ${DATE_RULES} ${translationRules('name and issuer')} ` +
    'Example: {"name":"Chứng chỉ tiếng Nhật N2","issuer":"Quỹ Giao lưu Quốc tế Nhật Bản","issuedOn":"2022-05-01","translations":{"en":{"name":"JLPT N2","issuer":"The Japan Foundation"},"zh-CN":{"name":"日语能力考试 N2"}}}.',
  scope: 'read_write',
  annotations: WRITES,
  input: CertificationCreate,
  async run({ career }, input) {
    return { certification: await certificationsRepository.create(career, input) };
  },
});

const addJournalEntry = defineTool({
  name: 'add_journal_entry',
  title: 'Add a journal entry',
  description:
    'Writes down a small thing worth remembering at work: praise, a finished task, a lesson, a hard conversation (nhật ký). ' +
    `happenedOn is the day it happened; tags (up to 20) help find it later. ${DATE_RULES} ` +
    'The timeline shows the first sentence as the title, so put what happened there. For a reference note (source data, an archived copy, a to-do list) send showOnTimeline: false: it stays in the journal only. In a long text, "## " headings and "- " lists are drawn as such. ' +
    'Write it the way the person said it, in their language. Example: {"happenedOn":"2025-11-20","content":"Sếp khen bản thiết kế API mới","tags":["praise","api"]}.',
  scope: 'read_write',
  annotations: WRITES,
  input: JournalCreate,
  async run({ career }, input) {
    return { journalEntry: await journalRepository.create(career, input) };
  },
});

/** An AI may take the CV down, never put it up. */
const McpProfileUpdate = ProfileUpdate.extend({ cvPublic: z.literal(false).optional() });

const updateProfileTool = defineTool({
  name: 'update_profile',
  title: 'Change the profile',
  description:
    'Changes the person\'s profile: displayName, headline (one line, e.g. "Senior Backend Engineer · 8 năm"), bio, and slug (3–30 lowercase letters, digits, single hyphens: the address of the public CV). ' +
    'headline and bio are the originals, in Vietnamese; headlineTranslations and bioTranslations hold their English and Simplified Chinese versions for the public CV, which shows the language of whoever views it and falls back to the original: ' +
    'an object with "en" and/or "zh-CN" (no other key); a language given is set, null removes it, a language left out stays; null for the whole object removes every translation. ' +
    'Translate faithfully when the person asks, e.g. {"headlineTranslations":{"en":"Senior Backend Engineer · 8 years","zh-CN":"高级后端工程师 · 8 年"}}. ' +
    'cvPublic can only be turned off (false) here: the person approves the CV and turns it on themselves on the web (Profile → Public CV). Other changes to the CV show after that approval, except removals, which take effect at once; changing slug takes the CV down until it is approved again. ' +
    'The show* switches (showBio, showPositions, showAchievements, showSkills, showCertifications, showArt) decide what the public CV shows, cvTheme ("paper" or "ink") its colours and cvIndexable whether search engines may list it; change them only when the person asks to. Only the fields given change.',
  scope: 'read_write',
  annotations: SETS,
  input: McpProfileUpdate,
  async run({ career }, patch) {
    return { profile: await updateProfile(career, patch) };
  },
});

export const WRITE_TOOLS: readonly McpTool[] = [
  upsertPosition,
  addAchievement,
  setIncomeYear,
  addSalaryChange,
  upsertSkill,
  addCertification,
  addJournalEntry,
  updateProfileTool,
];
