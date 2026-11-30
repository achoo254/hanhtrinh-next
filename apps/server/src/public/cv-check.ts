/**
 * The check of a CV before its owner may approve it, in every language it has. It runs here, on patterns only:
 * nothing is sent anywhere. `block` findings must be fixed (addresses, secrets, the owner's banned terms); each
 * `confirm` finding must be fixed or confirmed (technology, architecture, figures and internal tools in a text tied
 * to an employer). Plain skills are not tied to one, so they only get the `block` rules. Patterns miss things: the
 * owner reading the preview is the real check, this only points at what is easy to overlook.
 */
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import type { CvContent } from './cv-content';

export type CvRule = 'size' | 'address' | 'secret' | 'banned' | 'technology' | 'architecture' | 'figure' | 'internal';
export type CvFieldName = 'slug' | 'displayName' | 'headline' | 'bio' | 'company' | 'title' | 'description' | 'name' | 'issuer';

export interface CvFinding {
  /** Stable for the same rule on the same text in the same place, so a confirmation never covers another text. */
  readonly id: string;
  readonly level: 'block' | 'confirm';
  readonly rule: CvRule;
  /** The item the text belongs to (its title or name); null for the profile itself. */
  readonly item: string | null;
  /** Null when it is about the CV as a whole. */
  readonly field: CvFieldName | null;
  /** `vi` is the original. */
  readonly locale: 'vi' | 'en' | 'zh-CN';
  readonly matches: readonly string[];
}

interface CvTextToCheck {
  readonly key: string;
  readonly item: string | null;
  readonly field: CvFieldName;
  readonly locale: CvFinding['locale'];
  readonly text: string;
  /** Says something about an employer, so the `confirm` rules apply. */
  readonly tied: boolean;
}

// Texts ---------------------------------------------------------------------------------------------------------------

function textsOf(cv: CvContent): CvTextToCheck[] {
  const texts: CvTextToCheck[] = [];
  const add = (key: string, item: string | null, field: CvFieldName, tied: boolean, original: string | null | undefined, en?: string, zh?: string): void => {
    for (const [locale, text] of [['vi', original], ['en', en], ['zh-CN', zh]] as const) {
      if (text) texts.push({ key, item, field, locale, text, tied });
    }
  };
  add('profile', null, 'slug', false, cv.slug);
  add('profile', null, 'displayName', false, cv.displayName);
  if (cv.about) {
    const { headline, bio, headlineTranslations: h, bioTranslations: b } = cv.about;
    add('profile', null, 'headline', true, headline, h?.en, h?.['zh-CN']);
    add('profile', null, 'bio', true, bio, b?.en, b?.['zh-CN']);
  }
  for (const job of cv.positions ?? []) {
    const jobName = `${job.title} · ${job.company}`;
    add(job.id, jobName, 'company', false, job.company);
    for (const { id, item, record } of [{ id: job.id, item: jobName, record: job }, ...(job.achievements ?? []).map((a) => ({ id: a.id, item: a.title, record: a }))]) {
      const { en, 'zh-CN': zh } = record.translations ?? {};
      add(id, item, 'title', true, record.title, en?.title, zh?.title);
      add(id, item, 'description', true, record.description, en?.description, zh?.description);
    }
  }
  for (const s of cv.skills ?? []) add(s.id, s.name, 'name', false, s.name, s.translations?.en?.name, s.translations?.['zh-CN']?.name);
  for (const c of cv.certifications ?? []) {
    const { en, 'zh-CN': zh } = c.translations ?? {};
    add(c.id, c.name, 'name', false, c.name, en?.name, zh?.name);
    add(c.id, c.name, 'issuer', false, c.issuer, en?.issuer, zh?.issuer);
  }
  return texts;
}

/** Full-width forms made plain, characters that show as nothing (and can split a word unseen) removed, spaces collapsed. */
const plain = (text: string): string => text.normalize('NFKC').replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu, '').replace(/\s+/gu, ' ');
/** Also without case or Vietnamese accents, so a banned term is found however it is typed. */
const folded = (text: string): string => plain(text).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').trim();
const escaped = (term: string): string => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Rules that block ----------------------------------------------------------------------------------------------------

const INTERNAL_SUFFIX = /\.(?:local|localdomain|internal|intranet|lan|corp|home\.arpa)$/i;
const INTERNAL_LABEL = /^(?:dev|develop|staging|stg|uat|internal|intranet|noibo|vpn|bastion|gitlabs?|jenkins|grafana|kibana|jira|confluence)(?:[-\d].*)?$|-(?:dev|staging|stg|uat|internal)$/i;

function isInternalHost(host: string): boolean {
  if (INTERNAL_SUFFIX.test(host)) return true;
  // The registrable name itself ("gitlab.com") is public; a label in front of it ("gitlab.company.vn") is not.
  return host.split('.').slice(0, -2).some((label) => INTERNAL_LABEL.test(label));
}

function addresses(text: string): string[] {
  const ipv4 = text.match(/(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.]*\d)/g) ?? [];
  const ipv6 = (text.match(/(?<![a-z\d:])[a-f\d:]{3,}/gi) ?? []).map((found) => found.replace(/(?<!:):$/, ''));
  const hosts = text.match(/(?<![a-z\d.-])(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}(?![a-z\d-])/gi) ?? [];
  const local = text.match(/(?<![a-z\d])localhost(?![a-z\d])/gi) ?? [];
  return [...[...ipv4, ...ipv6].filter((found) => isIP(found) !== 0 && /\d/.test(found)), ...hosts.filter(isInternalHost), ...local];
}

const SECRETS = [
  /-----BEGIN [A-Z ]*(?:PRIVATE KEY|CERTIFICATE)-----/g,
  /(?<![A-Za-z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}/g,
  /(?<![A-Za-z0-9])(?:gh[opusr]_|github_pat_|glpat-|xox[abprs]-|sk[-_]|pk_live_|rk_live_|AIza|ht_|hf_|npm_)[A-Za-z0-9_-]{16,}/g,
  /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /(?<!\d)\d{8,10}:[A-Za-z0-9_-]{35}/g,
  /(?<![a-z0-9+.-])[a-z0-9+.-]+:\/\/[^\s/:@]*:[^\s/@]+@/gi,
  /(?<![\p{L}\p{N}])(?:password|passwd|pwd|secret|token|api[ _-]?key|mật khẩu|密码|密钥)\s*(?:[:=]|là |is )\s*[^\s,;]{4,}/giu,
  /(?<![A-Za-z0-9])[A-Fa-f0-9]{32,}(?![A-Za-z0-9])/g,
  // A long run mixing lower case, upper case and digits reads as a key, not as a word.
  /(?<![A-Za-z0-9+/_-])(?=[A-Za-z0-9+/_-]*[a-z])(?=[A-Za-z0-9+/_-]*[A-Z])(?=[A-Za-z0-9+/_-]*\d)[A-Za-z0-9+/_-]{32,}/g,
];

interface BannedTerms {
  readonly pattern: RegExp;
  /** Each term as its owner wrote it. */
  readonly byFolded: ReadonlyMap<string, string>;
}

/** One pattern for all the terms, built once for a check; null when there is none. */
function bannedPattern(terms: readonly string[]): BannedTerms | null {
  const byFolded = new Map(terms.map((term) => [folded(term), term] as const).filter(([needle]) => needle !== ''));
  if (byFolded.size === 0) return null;
  const any = [...byFolded.keys()].sort((a, b) => b.length - a.length).map(escaped).join('|');
  return { pattern: new RegExp(`(?<![\\p{Script=Latin}\\p{N}])(?:${any})(?![\\p{Script=Latin}\\p{N}])`, 'gu'), byFolded };
}

/** The banned terms `text` holds, as whole words (a term next to Chinese text still counts). */
function bannedIn(text: string, banned: BannedTerms | null): string[] {
  return banned ? (folded(text).match(banned.pattern) ?? []).map((found) => banned.byFolded.get(found) ?? found) : [];
}

// Rules to confirm ----------------------------------------------------------------------------------------------------

/** Any of `words`, not inside a longer Latin word; a version may follow ("Vue3"). */
const anyWord = (words: readonly string[], flags: string): RegExp =>
  new RegExp(`(?<![\\p{Script=Latin}\\p{N}])(?:${[...words].sort((a, b) => b.length - a.length).map(escaped).join('|')})(?!\\p{Script=Latin})`, flags);

const TECHNOLOGY = anyWord(
  (
    'JavaScript|TypeScript|Node.js|NodeJS|Deno|Python|Java|Kotlin|Golang|C#|C++|.NET|ASP.NET|WinForm|WinForms|PHP|Laravel|Symfony|Ruby|Rails|Scala|Elixir|Perl|Flutter|Dart|React Native|' +
    'React|ReactJS|Vue|Vue.js|VueJS|Vuetify|Nuxt|Next.js|NextJS|Angular|AngularJS|Svelte|jQuery|Bootstrap|Tailwind|Vite|Webpack|Electron|Capacitor|Three.js|HTML5|CSS3|' +
    'ExpressJS|Express.js|NestJS|Fastify|Django|Flask|FastAPI|Spring Boot|Hibernate|Mongoose|Drizzle|Prisma|GraphQL|gRPC|REST|RESTful|WebSocket|' +
    'MongoDB|MySQL|MariaDB|PostgreSQL|Postgres|SQL Server|SQLite|Oracle|Redis|Memcached|Cassandra|ClickHouse|Elasticsearch|OpenSearch|Solr|Meilisearch|Firebase|DynamoDB|' +
    'Kafka|RabbitMQ|NATS|BullMQ|Hadoop|Spark|Airflow|Docker|Kubernetes|K8s|Nomad|Helm|Terraform|Ansible|Jenkins|GitLab CI|GitHub Actions|nginx|Apache|HAProxy|Traefik|systemd|' +
    'AWS|Azure|GCP|Google Cloud|Cloudflare|S3|Ceph|MinIO|OpenStack|VMware|Proxmox|KVM|Linux|Ubuntu|CentOS|Windows Server|' +
    'OpenTelemetry|Prometheus|Grafana|VictoriaMetrics|Zabbix|Sentry|Jaeger|Zimbra|Postfix|Dovecot|OAuth|OIDC|SAML|JWT|Keycloak|WireGuard|OpenVPN|MCP|LLM|LangChain|PyTorch|TensorFlow|OpenAI|ComfyUI'
  ).split('|'),
  'giu',
);
/** Names that are also plain words: only as they are written. */
const TECHNOLOGY_AS_WRITTEN = anyWord(['Go', 'Rust', 'Swift', 'Spring', 'Express', 'Node', 'Consul', 'Vault'], 'gu');

const ARCHITECTURE = anyWord(
  (
    'kiến trúc|backend|back-end|frontend|front-end|microservice|microservices|monolith|cơ sở dữ liệu|hạ tầng|máy chủ|tìm kiếm toàn văn|lưu trữ đối tượng|hàng đợi|cân bằng tải|mã nguồn|triển khai riêng|agent|' +
    'architecture|database|infrastructure|server|servers|full-text search|object storage|message queue|load balancer|source code|self-hosted|cluster|' +
    '架构|后端|前端|微服务|数据库|基础设施|服务器|全文搜索|全文检索|对象存储|消息队列|负载均衡|源代码|源码|集群|代理程序'
  ).split('|'),
  'giu',
);

const INTERNAL = [
  /(?<!kiểm soát )nội bộ/giu,
  /(?<!\p{L})internal(?! (?:control|audit))/giu,
  /内部(?!控制|审计)/gu,
  anyWord(
    (
      'trang quản trị|bảng quản trị|bảng điều khiển|quản trị viên cấp cao|đăng nhập đáng ngờ|giám sát|lỗ hổng|sự cố|mật khẩu|tường lửa|ghi nhận IP|môi trường lab|khách hàng|quy trình|' +
      'admin panel|admin dashboard|admin console|dashboard|super admin|suspicious login|suspicious logins|suspicious sign-ins|monitoring|vulnerability|vulnerabilities|incident|incidents|password|passwords|firewall|lab environment|' +
      '管理后台|管理面板|控制台|超级管理员|可疑登录|监控|漏洞|安全事件|密码|防火墙|实验环境'
    ).split('|'),
    'giu',
  ),
];

/** Standards and spans of years are not figures about an employer. */
const NOT_FIGURES = /(?<!\p{L})(?:ISO|IEC|TCVN)(?:\/(?:IEC|TS))?\s*\d[\d:.-]*|(?<![\d.,])(?:19|20)\d{2}(?![\d.,]*\d|\s*(?:%|\p{L}*(?:triệu|nghìn|khách|users?|customers?|用户|客户)))|(?<![\d.,])\d{1,2}\+?\s*(?:năm|years?|年)/giu;
const FIGURES = [
  /(?<![\p{Script=Latin}\d.,])(?:\d+(?:[.,]\d+)?\s*(?:%|phần trăm|percent|nghìn|ngàn|triệu|tỷ|tỉ|thousand|million|billion|[kKmM](?!\p{L})|千|万|亿|百|成)|\d[\d.,]*\d)\+?/giu,
  /(?<!\p{L})(?:một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|hàng|vài)\s+(?:chục|trăm|nghìn|ngàn|vạn|triệu|tỷ|tỉ)(?!\p{L})/giu,
  /(?<!\p{L})(?:dozens|hundreds?|thousands?|millions?|billions?)(?!\p{L})/giu,
  /(?<![一二两三四五六七八九十百千数几])[一二两三四五六七八九十百千数几]+(?:成|百|千|万|亿)/gu,
];

// Check ---------------------------------------------------------------------------------------------------------------

const matchesOf = (text: string, patterns: readonly RegExp[]): string[] => patterns.flatMap((pattern) => text.match(pattern) ?? []);

function findingsIn(source: CvTextToCheck, banned: BannedTerms | null): CvFinding[] {
  const text = plain(source.text);
  const found: { readonly level: CvFinding['level']; readonly rule: CvRule; readonly matches: readonly string[] }[] = [
    { level: 'block', rule: 'address', matches: addresses(text) },
    { level: 'block', rule: 'secret', matches: matchesOf(text, SECRETS) },
    { level: 'block', rule: 'banned', matches: bannedIn(text, banned) },
  ];
  if (source.tied) {
    found.push(
      { level: 'confirm', rule: 'technology', matches: matchesOf(text, [TECHNOLOGY, TECHNOLOGY_AS_WRITTEN]) },
      { level: 'confirm', rule: 'architecture', matches: matchesOf(text, [ARCHITECTURE]) },
      { level: 'confirm', rule: 'figure', matches: matchesOf(text.replace(NOT_FIGURES, ' '), FIGURES) },
      { level: 'confirm', rule: 'internal', matches: matchesOf(text, INTERNAL) },
    );
  }
  const { key, item, field, locale } = source;
  return found
    .filter(({ matches }) => matches.length > 0)
    .map(({ level, rule, matches }) => ({
      id: createHash('sha256').update(JSON.stringify([rule, key, field, locale, source.text])).digest('hex').slice(0, 32),
      level,
      rule,
      item,
      field,
      locale,
      matches: [...new Set(matches.map((match) => match.trim()))],
    }));
}

/** Most characters a CV may hold, all languages together: far above a long CV, and it bounds the time of a check. */
export const CV_TEXT_MAX = 100_000;

/** Everything the rules find in `cv`, what blocks first. A CV too long to check is blocked as a whole. */
export function checkCv(cv: CvContent, bannedTerms: readonly string[]): CvFinding[] {
  const texts = textsOf(cv);
  if (texts.reduce((sum, { text }) => sum + text.length, 0) > CV_TEXT_MAX) {
    return [{ id: 'size', level: 'block', rule: 'size', item: null, field: null, locale: 'vi', matches: [] }];
  }
  const banned = bannedPattern(bannedTerms);
  const findings = texts.flatMap((source) => findingsIn(source, banned));
  return [...findings.filter((f) => f.level === 'block'), ...findings.filter((f) => f.level === 'confirm')];
}
