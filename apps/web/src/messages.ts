import { artEn, artVi, artZhCN } from './messages-art';
import { assessmentEn, assessmentVi, assessmentZhCN } from './messages-assessment';
import { intelEn, intelVi, intelZhCN } from './messages-intel';
import { careerEn, careerVi, careerZhCN } from './messages-career';
import { connectEn, connectVi, connectZhCN } from './messages-connect';
import { cvEn, cvVi, cvZhCN } from './messages-cv';
import { remindersEn, remindersVi, remindersZhCN } from './messages-reminders';
import { roadmapEn, roadmapVi, roadmapZhCN } from './messages-roadmap';

/** Every UI string, Vietnamese first (the default), then English and Simplified Chinese, the three languages of the shared shell. `{name}` placeholders are filled by `t`. */
const vi = {
  'auth.unavailable': 'Đăng nhập tạm thời chưa dùng được. Bạn thử lại sau nhé.',
  'auth.failed': 'Đăng nhập không thành công. Hãy thử lại.',
  'home.eyebrow': 'Kho trí nhớ sự nghiệp của bạn',
  'home.title': 'Lưu lại cả hành trình làm việc, để khỏi phải tự nhớ',
  'home.lede':
    'Công việc, dự án, thu nhập từng năm, kỹ năng và kế hoạch các năm tới, gom về một chỗ chỉ mình bạn xem. AI của bạn (Claude Code) ghi giúp và tư vấn qua MCP.',
  'home.greeting': 'Chào {name}',
  'home.greetingNoName': 'Chào bạn',
  'home.signedInLede': 'Kho trí nhớ sự nghiệp của bạn: thu nhập qua các năm và cả hành trình làm việc.',
  'home.feature.journey.title': 'Hành trình',
  'home.feature.journey.text': 'Công ty, vị trí, dự án, thành tích và lý do mỗi lần chuyển việc.',
  'home.feature.income.title': 'Thu nhập',
  'home.feature.income.text': 'Gross, net, thưởng từng năm, thực tế so với mục tiêu. Số tiền được mã hoá trên máy chủ.',
  'home.feature.plan.title': 'Kế hoạch',
  'home.feature.plan.text': 'Mục tiêu 1, 3, 5 năm chia thành từng mốc, tự tính tiến độ.',
  'signIn.title': 'Đăng nhập để mở kho của bạn',
  'signIn.lead': 'Mỗi người chỉ thấy dữ liệu của mình.',
  'privacy.title': 'Quyền riêng tư',
  'terms.title': 'Điều khoản sử dụng',
  'notFound.title': 'Không có trang này',
  'notFound.back': 'Về trang chủ',
  ...careerVi,
  ...roadmapVi,
  ...connectVi,
  ...artVi,
  ...cvVi,
  ...remindersVi,
  ...assessmentVi,
  ...intelVi,
} as const;

export type MessageKey = keyof typeof vi;

const en: Readonly<Record<MessageKey, string>> = {
  'auth.unavailable': 'Sign-in is not available right now. Please try again later.',
  'auth.failed': 'Sign-in did not go through. Please try again.',
  'home.eyebrow': 'The memory of your career',
  'home.title': 'Keep your whole working journey, so you never have to remember it',
  'home.lede':
    'Jobs, projects, income year by year, skills and plans for the years ahead, in one place only you can see. Your own AI (Claude Code) records and advises through MCP.',
  'home.greeting': 'Hi {name}',
  'home.greetingNoName': 'Hi there',
  'home.signedInLede': 'The memory of your career: income over the years and your whole working journey.',
  'home.feature.journey.title': 'Journey',
  'home.feature.journey.text': 'Companies, roles, projects, achievements and why you moved on each time.',
  'home.feature.income.title': 'Income',
  'home.feature.income.text': 'Gross, net and bonus per year, actual against target. Amounts are encrypted on the server.',
  'home.feature.plan.title': 'Plans',
  'home.feature.plan.text': 'Goals for 1, 3 and 5 years in milestones, with progress worked out for you.',
  'signIn.title': 'Sign in to open your memory',
  'signIn.lead': 'Everyone sees only their own data.',
  'privacy.title': 'Privacy',
  'terms.title': 'Terms of use',
  'notFound.title': 'There is no such page',
  'notFound.back': 'Back home',
  ...careerEn,
  ...roadmapEn,
  ...connectEn,
  ...artEn,
  ...cvEn,
  ...remindersEn,
  ...assessmentEn,
  ...intelEn,
};

const zhCN: Readonly<Record<MessageKey, string>> = {
  'auth.unavailable': '登录暂时不可用，请稍后再试。',
  'auth.failed': '登录没有成功，请重试。',
  'home.eyebrow': '你的职业记忆库',
  'home.title': '记下完整的工作历程，从此不必再靠脑子记',
  'home.lede':
    '工作、项目、每年的收入、技能和未来几年的计划，集中在一个只有你能看到的地方。你自己的 AI（Claude Code）通过 MCP 帮你记录并给出建议。',
  'home.greeting': '你好，{name}',
  'home.greetingNoName': '你好',
  'home.signedInLede': '你的职业记忆库：历年收入和完整的工作历程。',
  'home.feature.journey.title': '历程',
  'home.feature.journey.text': '公司、职位、项目、成就，以及每次换工作的原因。',
  'home.feature.income.title': '收入',
  'home.feature.income.text': '每年的税前、税后和奖金，实际与目标对比。金额在服务器上加密保存。',
  'home.feature.plan.title': '计划',
  'home.feature.plan.text': '1 年、3 年、5 年的目标拆成一个个里程碑，进度自动计算。',
  'signIn.title': '登录，打开你的记忆库',
  'signIn.lead': '每个人只能看到自己的数据。',
  'privacy.title': '隐私',
  'terms.title': '使用条款',
  'notFound.title': '没有这个页面',
  'notFound.back': '返回首页',
  ...careerZhCN,
  ...roadmapZhCN,
  ...connectZhCN,
  ...artZhCN,
  ...cvZhCN,
  ...remindersZhCN,
  ...assessmentZhCN,
  ...intelZhCN,
};

export type Locale = 'vi' | 'en' | 'zh-CN';

export const DICTIONARIES: Readonly<Record<Locale, Readonly<Record<MessageKey, string>>>> = { vi, en, 'zh-CN': zhCN };
