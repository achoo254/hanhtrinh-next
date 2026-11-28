/** Every UI string, Vietnamese first (the default), English second. `{name}` placeholders are filled by `t`. */
const vi = {
  'auth.unavailable': 'Đăng nhập tạm thời chưa dùng được. Bạn thử lại sau nhé.',
  'auth.failed': 'Đăng nhập không thành công. Hãy thử lại.',
  'home.eyebrow': 'Kho trí nhớ sự nghiệp của bạn',
  'home.title': 'Lưu lại cả hành trình làm việc, để khỏi phải tự nhớ',
  'home.lede':
    'Công việc, dự án, thu nhập từng năm, kỹ năng và kế hoạch các năm tới, gom về một chỗ chỉ mình bạn xem. AI của bạn (Claude Code) ghi giúp và tư vấn qua MCP.',
  'home.greeting': 'Chào {name}',
  'home.greetingNoName': 'Chào bạn',
  'home.signedInLede': 'Đây là kho trí nhớ sự nghiệp của bạn. Các mục nhập hành trình, thu nhập, kỹ năng và kế hoạch sẽ sớm có ở đây.',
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
  'home.signedInLede': 'This is the memory of your career. Entries for your journey, income, skills and plans are coming here soon.',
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
};

export type Locale = 'vi' | 'en';

export const DICTIONARIES: Readonly<Record<Locale, Readonly<Record<MessageKey, string>>>> = { vi, en };
