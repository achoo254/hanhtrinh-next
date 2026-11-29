/**
 * The skill assessment over MCP: the context the AI reads, the tool it saves its assessment with, and the prompts
 * `danh-gia-nang-luc` (Vietnamese) and `skill-review` (English) that walk it through. The app never calls a model:
 * the person's own AI does the thinking and the web search, the app keeps and shows the result.
 */
import { certifications } from '@hanhtrinh/db';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getAssessment, listAssessments, listRecommendations, saveAssessment } from '../assessments/assessment-repository';
import { AssessmentInput } from '../assessments/assessment-schemas';
import { saigonToday } from '../career/goal-progress';
import { listGoals, type Goal } from '../career/goals-repository';
import { listIncomeYears } from '../career/income-repository';
import { positionsRepository } from '../career/positions-repository';
import { getOrCreateProfile } from '../career/profile-repository';
import { skillsRepository } from '../career/records-repository';
import { HttpError } from '../http-error';
import { APP_NAME, defineTool, READ_ONLY, ToolError, WRITES, type McpPrompt, type McpTool, type ToolContext } from './tool-kit';

/** Past recommendations listed in the context: enough to see what was done or dismissed, and why. */
const PAST_RECOMMENDATIONS = 60;

/** A goal without its money: the income threshold stays out unless the person asked to compare pay. */
function goalWithoutMoney(goal: Goal): Omit<Goal, 'incomeThreshold'> {
  const { incomeThreshold: _incomeThreshold, ...rest } = goal;
  return rest;
}

const getAssessmentContext = defineTool({
  name: 'get_assessment_context',
  title: 'Context for a skill assessment',
  description:
    'Everything a skill assessment needs, in one call: profile, jobs (with industry and description) and their projects and achievements, skills (level 1–5; translations holds the English and Chinese versions of a name, null when none), certifications, roadmap goals with progress, ' +
    'the latest assessment in full, and past recommendations with what became of them (done, or dismissed with the person\'s reason: respect it). Ids here are the evidence ids save_assessment takes. ' +
    'No amounts by default; include_income: true adds income per year, only when the person asked to compare pay with the market.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({ include_income: z.boolean().optional().describe('Add income per year (whole VND).') }),
  async run({ career }, { include_income: includeIncome = false }) {
    const now = new Date();
    const [profile, positions, skills, certs, goals, heads, past] = await Promise.all([
      getOrCreateProfile(career),
      positionsRepository.list(career),
      skillsRepository.list(career),
      career.db
        .select({ id: certifications.id, name: certifications.name, issuer: certifications.issuer, issuedOn: certifications.issuedOn })
        .from(certifications)
        .where(eq(certifications.accountId, career.accountId))
        .orderBy(desc(certifications.issuedOn)),
      listGoals(career, now),
      listAssessments(career),
      listRecommendations(career),
    ]);
    const latest = heads[0] ? await getAssessment(career, heads[0].id) : null;
    return {
      today: saigonToday(now),
      profile: { displayName: profile.displayName, headline: profile.headline, bio: profile.bio },
      positions,
      skills,
      certifications: certs,
      goals: includeIncome ? goals : goals.map(goalWithoutMoney),
      latestAssessment: latest,
      assessmentHistory: heads.map(({ id, createdAt, role, domains }) => ({ id, createdAt, role, domains: domains.map(({ name, level }) => ({ name, level })) })),
      pastRecommendations: past.slice(0, PAST_RECOMMENDATIONS).map(({ title, kind, status, dismissReason, updatedAt }) => ({ title, kind, status, dismissReason, updatedAt })),
      ...(includeIncome ? { income: await listIncomeYears(career), currency: 'VND' } : {}),
    };
  },
});

const saveAssessmentTool = defineTool({
  name: 'save_assessment',
  title: 'Save a skill assessment',
  description:
    `Saves your skill assessment of the person into ${APP_NAME}, where they see it on the page "Năng lực" (radar of the domains, strengths and gaps, recommendations they can turn into goals). ` +
    'Give: model, role, summary, domains (name, level 1–5, judgement, evidence ids from get_assessment_context), points (strength or gap), trends (each with at least one source url and its date: a trend without a source is refused), ' +
    'and 3–7 recommendations (kind learn/change/try, title, reason naming the trend or gap, priority 1–3, resources, and optionally goal {targetYear, skillName, skillLevel, milestones}). ' +
    'Evidence must name records of this person; an unknown id is refused.',
  scope: 'read_write',
  annotations: WRITES,
  input: AssessmentInput,
  async run({ career, publicUrl }, input) {
    try {
      const saved = await saveAssessment(career, input);
      return { id: saved.id, createdAt: saved.createdAt, recommendations: saved.recommendations.length, url: `${publicUrl}/assessment` };
    } catch (error) {
      if (error instanceof HttpError && error.code === 'unknown-evidence') {
        throw new ToolError('unknown_evidence', `These evidence ids are not records of this person: ${String(error.extra.ids)}. Use ids from get_assessment_context, or leave evidence out.`);
      }
      if (error instanceof HttpError && error.code === 'too-many-records') throw new ToolError('too_many_assessments', 'This account keeps at most 200 assessments.');
      throw error;
    }
  },
});

export const ASSESSMENT_TOOLS: readonly McpTool[] = [getAssessmentContext, saveAssessmentTool];

const STEPS_VI = (focus: string): string => `Hãy đánh giá năng lực của mình và đề xuất hướng phát triển, rồi lưu vào ${APP_NAME}.${focus ? ` Mình muốn tập trung vào: ${focus}.` : ''}

1. Gọi get_assessment_context (không cần số tiền, trừ khi mình nói muốn so lương với thị trường).
2. Tìm xu hướng mới của ngành và vai trò của mình bằng web search. Mỗi xu hướng ghi rõ nguồn (link) và ngày đăng; không có nguồn thì đừng đưa vào.
3. Đánh giá thẳng thắn từng mảng chuyên môn, mức 1–5, mỗi nhận định dựa trên dữ liệu thật (dẫn id công việc, thành tích, kỹ năng, chứng chỉ làm bằng chứng). Không tâng bốc.
4. Nếu đã có bản đánh giá trước: so sánh, nói rõ mảng nào tiến, mảng nào đứng yên. Tôn trọng các đề xuất mình đã bỏ qua và lý do mình ghi; đừng đề xuất lại y nguyên.
5. Đưa 3–7 đề xuất có ưu tiên (1 là quan trọng nhất): nên học gì, nên thay đổi gì, nên thử gì. Mỗi đề xuất gắn với một xu hướng hoặc lỗ hổng, kèm tài nguyên nếu có, và gợi ý mục tiêu (năm, kỹ năng và mức nếu hợp, vài mốc).
6. Gọi save_assessment với toàn bộ kết quả, rồi tóm tắt ngắn cho mình bằng tiếng Việt.`;

const STEPS_EN = (focus: string): string => `Assess my skills and suggest how to grow, then save it in ${APP_NAME}.${focus ? ` I want to focus on: ${focus}.` : ''}

1. Call get_assessment_context (no amounts, unless I say I want to compare my pay with the market).
2. Look up recent trends in my field and role with web search. Give each trend its source (link) and date; leave out anything without a source.
3. Assess each domain frankly, level 1–5, each judgement backed by my real records (cite the ids of jobs, achievements, skills, certifications as evidence). No flattery.
4. If there is a previous assessment: compare, say which domains moved and which did not. Respect the recommendations I dismissed and my reasons; don't suggest them again as they were.
5. Give 3–7 prioritised recommendations (1 most important): what to learn, what to change, what to try. Tie each to a trend or a gap, with resources when there are good ones, and a suggested goal (year, skill and level when it fits, a few milestones).
6. Call save_assessment with the whole result, then summarise it briefly for me.`;

function prompt(name: string, title: string, steps: (focus: string) => string): McpPrompt {
  return {
    name,
    title,
    description: `${title}: the AI reads your career, searches recent trends, saves a sourced assessment with recommendations in ${APP_NAME}.`,
    arguments: [{ name: 'focus', description: 'Optional: what to focus on (a role you aim for, a domain).', required: false }],
    async get(_ctx: ToolContext, args) {
      const focus = (args.focus ?? '').trim().slice(0, 300);
      return { description: title, messages: [{ role: 'user', content: { type: 'text', text: steps(focus) } }] };
    },
  };
}

export const ASSESSMENT_PROMPTS: readonly McpPrompt[] = [
  prompt('danh-gia-nang-luc', 'Đánh giá năng lực và đề xuất phát triển', STEPS_VI),
  prompt('skill-review', 'Skill assessment and growth advice', STEPS_EN),
];
