import type { ReactNode } from 'react';
import { ACCOUNT_DELETE_URL, brand, HOME_URL } from '../brand';
import { useI18n } from '../i18n';

function Page({ title, dataId, children }: { readonly title: string; readonly dataId: string; readonly children: ReactNode }): ReactNode {
  return (
    <article className="shell-card prose" data-id={dataId}>
      <h1 className="shell-card-title">{title}</h1>
      {children}
    </article>
  );
}

export function PrivacyPage(): ReactNode {
  const { t, locale } = useI18n();
  const name = brand.appName;
  const account = brand.primaryTenant.domain;
  return (
    <Page title={t('privacy.title')} dataId="privacy">
      {locale === 'vi' ? (
        <>
          <p>Trang này nói {name} lưu gì về bạn, vì sao, ai đọc được, và bao lâu.</p>
          <h2>Tài khoản</h2>
          <p>
            Bạn đăng nhập bằng tài khoản {account}. Mỗi lần đăng nhập, {name} nhận từ {account} mã định danh tài khoản, tên hiển thị, địa chỉ
            ảnh đại diện và email, rồi lưu cùng tài khoản trên máy chủ của {name}. Chúng chỉ dùng để chào bạn và hiện trong menu tài khoản,
            chỉ bạn thấy; {name} không gửi thư tới email đó và không chia sẻ cho ai. Ảnh đại diện được trình duyệt tải thẳng từ Google hoặc
            GitHub, {name} chỉ lưu địa chỉ của ảnh.
          </p>
          <p>
            {name} đặt một cookie phiên đăng nhập, chỉ để giữ bạn đăng nhập. Phiên hết hạn sau 30 ngày (hoặc sau 7 ngày không dùng) và bị xoá
            khỏi máy chủ.
          </p>
          <h2>Dữ liệu sự nghiệp</h2>
          <p>
            Những gì bạn ghi vào {name}: công việc, dự án, thành tích, kỹ năng, chứng chỉ, mục tiêu, nhật ký và thu nhập. Mỗi tài khoản chỉ thấy
            dữ liệu của chính mình, qua web cũng như qua AI bạn kết nối bằng token cá nhân. Dữ liệu chỉ nằm trong cơ sở dữ liệu trên máy chủ
            của {name} và bản sao lưu hằng ngày của nó (giữ 14 bản gần nhất).
          </p>
          <p>
            Thu nhập, mục tiêu, nhật ký và các bản đánh giá năng lực không bao giờ hiện công khai. Trang CV công khai, nếu bạn tự bật, chỉ hiện
            đúng những mục bạn chọn.
          </p>
          <h2>Thu nhập, nhật ký và ghi chú lương được mã hoá</h2>
          <p>
            Các số tiền, nội dung nhật ký và ghi chú mốc lương được mã hoá trên máy chủ trước khi lưu, mỗi tài khoản một khoá riêng. Ai lấy được
            bản sao cơ sở dữ liệu hay tệp sao lưu chỉ thấy chuỗi mã hoá; ngày, thẻ và độ dài gần đúng của nội dung thì không được giấu. Nhật ký
            và ghi chú được mã hoá từ 30/11/2026; tệp sao lưu tạo trước đó vẫn đọc được chúng và bị xoá sau tối đa 14 ngày. Nói thẳng: đây là mã
            hoá phía máy chủ, không phải mã hoá đầu cuối. Máy chủ giữ khoá để hiện chúng cho bạn và cho AI của bạn, nên người quản trị {name} về
            mặt kỹ thuật vẫn giải mã được. Chúng tôi không làm việc đó.
          </p>
          <h2>Ảnh chân dung</h2>
          <p>
            Nếu bạn gửi ảnh chân dung để vẽ minh hoạ cho hành trình, ảnh gốc chỉ được giữ tới khi vẽ xong rồi bị xoá, trừ khi bạn chọn giữ
            nó. Ảnh đã vẽ đầu tiên được giữ làm ảnh nhân vật để các ảnh sau cùng một gương mặt. Bạn xoá được ảnh chân dung và ảnh nhân vật bất
            cứ lúc nào ở trang Hồ sơ. Không ai khác xem được ảnh của bạn, trừ ảnh của công việc mà bạn tự chọn hiện trên trang CV công khai.
          </p>
          <p>
            Ảnh được vẽ theo một trong hai cách. Với tài khoản được vẽ trên máy riêng của chủ {name}, ảnh không gửi cho dịch vụ AI bên
            ngoài. Với các tài khoản khác, ảnh chỉ được vẽ khi bạn tự thêm khoá API OpenAI hoặc Google Gemini của bạn: khi đó ảnh chân
            dung (hoặc ảnh nhân vật) và lời nhắc vẽ được gửi tới OpenAI hoặc Google, theo điều khoản của dịch vụ đó và tính tiền vào
            tài khoản AI của bạn. Bạn cũng có thể tự tải ảnh lên cho từng công việc hay từng năm mà không gửi gì đi đâu.
          </p>
          <p>
            Khoá API được mã hoá trên máy chủ trước khi lưu, giống thu nhập, và không bao giờ hiện lại (chỉ 4 ký tự cuối). Đây cũng là
            mã hoá phía máy chủ: người quản trị {name} về mặt kỹ thuật vẫn giải mã được. Bạn xoá khoá bất cứ lúc nào ở trang Hồ sơ.
          </p>
          <h2>Nhắc nhở Telegram</h2>
          <p>
            Nếu bạn liên kết Telegram, {name} lưu mã số của chat riêng giữa bạn và bot để gửi lời nhắc cuối quý và đầu năm; lời nhắc
            không bao giờ có số tiền. Gõ /stop cho bot hoặc bấm gỡ liên kết ở trang Hồ sơ thì mã đó bị xoá ngay.
          </p>
          <h2>AI</h2>
          <p>
            Phần tư vấn do AI của chính bạn làm (ví dụ Claude Code), qua token cá nhân bạn tạo và thu hồi được bất cứ lúc nào; dữ liệu chỉ
            tới AI đó khi bạn cho phép. Ngoài việc vẽ ảnh bằng khoá của bạn (ở trên), {name} không tự gọi mô hình AI nào.
          </p>
          <h2>Xoá tài khoản</h2>
          <p>
            Tài khoản chỉ xoá được ở <a href={ACCOUNT_DELETE_URL}>trang tài khoản {account}</a>. Khi bạn xoá ở đó, {name} xoá ngay mọi thứ đã lưu
            về bạn: tài khoản (tên, ảnh, email), phiên đăng nhập và toàn bộ dữ liệu sự nghiệp. Bản sao lưu cũ tự hết hạn sau 14 ngày.
          </p>
          <h2>Không có</h2>
          <p>Không quảng cáo, không công cụ theo dõi, không bán hay chia sẻ dữ liệu cho bên thứ ba.</p>
        </>
      ) : locale === 'zh-CN' ? (
        <>
          <p>本页说明 {name} 保存了你的哪些信息、为什么保存、谁能读取，以及保存多久。</p>
          <h2>账户</h2>
          <p>
            你使用 {account} 账户登录。每次登录时，{name} 从 {account} 获得你的账户标识、显示名称、头像地址和邮箱，并与你的账户一起保存在{' '}
            {name} 的服务器上。这些信息只用于向你问好和显示在账户菜单中，只有你能看到；{name} 不会给这个邮箱发邮件，也不会分享给任何人。头像由浏览器直接从
            Google 或 GitHub 加载，{name} 只保存头像的地址。
          </p>
          <p>{name} 只设置一个登录会话 Cookie，仅用于保持你的登录状态。会话在 30 天后（或 7 天未使用后）失效，并从服务器上删除。</p>
          <h2>职业数据</h2>
          <p>
            你在 {name} 中记录的内容：工作、项目、成就、技能、证书、目标、日记和收入。每个账户只能看到自己的数据，无论是通过网页，还是通过你用个人令牌连接的 AI。数据只存在于{' '}
            {name} 服务器上的数据库及其每日备份中（保留最近 14 份）。
          </p>
          <p>收入、目标、日记和能力评估永远不会公开。公开简历页面只有在你自己开启后才会显示，并且只显示你选择的部分。</p>
          <h2>收入经过加密</h2>
          <p>
            金额在保存之前会在服务器上加密，每个账户使用各自的密钥。任何人拿到数据库副本或备份文件，看到的也只是密文，读不出金额。坦白地说：这是服务器端加密，不是端到端加密。服务器持有密钥，以便把金额显示给你和你的
            AI，因此 {name} 的管理员在技术上仍然可以解密。我们不会这样做。
          </p>
          <h2>肖像照片</h2>
          <p>如果你上传肖像照片来为你的历程绘制插图，原图只保留到绘制完成，随后即被删除，除非你选择保留。第一张绘制好的图片会作为人物参考图保存，让之后的插图保持同一张脸。你可以随时在个人资料页删除肖像照片和人物参考图。其他人看不到你的图片；只有你自己选择在公开简历页面上显示的工作插画除外。</p>
          <p>插图有两种绘制方式。由 {name} 作者自己的机器绘制的账户，图片不会发送给外部 AI 服务。其他账户只有在你自己添加 OpenAI 或 Google Gemini API 密钥后才会绘制：此时肖像照（或人物参考图）和绘制提示会发送给 OpenAI 或 Google，适用该服务的条款，费用计入你的 AI 账户。你也可以为任何工作或年份上传自己的图片，不会发送到任何地方。</p>
          <p>API 密钥在保存前会在服务器上加密（与收入相同），之后不会再显示（只显示最后 4 个字符）。这同样是服务器端加密：{name} 的管理员在技术上仍可以解密。你可以随时在个人资料页删除密钥。</p>
          <h2>Telegram 提醒</h2>
          <p>如果你关联 Telegram，{name} 会保存你与机器人私聊的编号，用于发送季末和年初提醒；提醒中从不包含金额。向机器人发送 /stop 或在个人资料页取消关联，该编号会立即删除。</p>
          <h2>AI</h2>
          <p>建议来自你自己的 AI（例如 Claude Code），通过你创建、可随时撤销的个人令牌连接；只有在你允许时，数据才会发送到那个 AI。除了用你的密钥绘制插图（见上文），{name} 本身不调用任何 AI 模型。</p>
          <h2>删除账户</h2>
          <p>
            账户只能在 <a href={ACCOUNT_DELETE_URL}>{account} 账户页面</a>删除。你在那里删除后，{name} 会立即删除保存的关于你的一切：账户（名称、头像、邮箱）、登录会话以及全部职业数据。旧备份会在
            14 天内自动过期。
          </p>
          <h2>我们不做的事</h2>
          <p>没有广告，没有追踪工具，不出售也不向第三方分享数据。</p>
        </>
      ) : (
        <>
          <p>This page says what {name} keeps about you, why, who can read it, and for how long.</p>
          <h2>Your account</h2>
          <p>
            You sign in with a {account} account. At each sign-in {name} receives from {account} your account identifier, display name, picture
            address and email, and stores them with your account on the {name} server. They are only used to greet you and in the account menu,
            seen by you alone; {name} never mails that address and shares none of it. Your browser loads the picture straight from Google or
            GitHub; {name} only keeps its address.
          </p>
          <p>
            {name} sets one session cookie, only to keep you signed in. A session ends after 30 days (or 7 days unused) and is deleted from the
            server.
          </p>
          <h2>Your career data</h2>
          <p>
            What you record in {name}: jobs, projects, achievements, skills, certificates, goals, journal entries and income. Each account sees
            only its own data, on the web as through the AI you connect with a personal token. The data lives only in the database on the {name}{' '}
            server and its daily backup (the latest 14 are kept).
          </p>
          <p>
            Income, goals, journal entries and skill assessments are never public. The public CV page, if you turn it on, shows only the parts you
            pick.
          </p>
          <h2>Income, journal text and salary notes are encrypted</h2>
          <p>
            Amounts, the text of journal entries and the notes of salary changes are encrypted on the server before they are stored, with a key of
            their own for each account. Anyone holding a copy of the database or a backup file sees only ciphertext; dates, tags and the
            approximate length of a text are not hidden. Journal text and notes are encrypted since 30 November 2026; backup files made before
            that can still be read and are deleted within 14 days. To be plain: this is server-side encryption, not end-to-end. The server holds
            the keys to show them to you and your AI, so the administrator of {name} can technically decrypt them. We do not.
          </p>
          <h2>Portrait photos</h2>
          <p>
            If you send a portrait to have your journey illustrated, the original is kept only until the drawing is done and then deleted, unless
            you choose to keep it. The first drawing is kept as a character picture so later ones keep the same face. You can delete the portrait
            and the character picture at any time on the Profile page. Nobody else can see your pictures, except those of jobs you choose to show
            on your public CV page.
          </p>
          <p>
            Pictures are drawn one of two ways. For the accounts drawn on the {name} owner&apos;s own machine, nothing is sent to an outside AI
            service. Other accounts are drawn only once you add your own OpenAI or Google Gemini API key: your portrait (or character picture)
            and the drawing prompt are then sent to OpenAI or Google, under that service&apos;s terms and billed to your AI account. You can also
            upload a picture of your own for any job or year, which sends nothing anywhere.
          </p>
          <p>
            The API key is encrypted on the server before it is stored, like income, and never shown again (only its last 4 characters). This
            too is server-side encryption: the administrator of {name} can technically decrypt it. Delete the key at any time on the Profile page.
          </p>
          <h2>Telegram reminders</h2>
          <p>
            If you link Telegram, {name} keeps the id of your private chat with the bot to send the end-of-quarter and new-year reminders;
            they never contain an amount of money. Send /stop to the bot or unlink on the Profile page and the id is deleted at once.
          </p>
          <h2>AI</h2>
          <p>
            Advice comes from your own AI (Claude Code, for example), through a personal token you create and can revoke at any time; data
            reaches that AI only when you allow it. Apart from drawing pictures with your key (above), {name} calls no AI model itself.
          </p>
          <h2>Deleting your account</h2>
          <p>
            An account is deleted only on the <a href={ACCOUNT_DELETE_URL}>{account} account page</a>. When you delete it there, {name} at once
            deletes everything it kept about you: the account (name, picture, email), its sessions and all your career data. Older backups expire
            within 14 days.
          </p>
          <h2>None of this</h2>
          <p>No ads, no trackers, no selling or sharing of data with third parties.</p>
        </>
      )}
    </Page>
  );
}

export function TermsPage(): ReactNode {
  const { t, locale } = useI18n();
  const name = brand.appName;
  const domain = brand.primaryTenant.domain;
  return (
    <Page title={t('terms.title')} dataId="terms">
      {locale === 'vi' ? (
        <>
          <p>Khi dùng {name}, bạn đồng ý với các điều sau.</p>
          <h2>Dữ liệu của bạn</h2>
          <p>
            Bạn sở hữu những gì bạn ghi vào {name} và chịu trách nhiệm về nội dung đó. Đừng ghi thông tin của người khác khi chưa được họ đồng
            ý, và đừng đăng gì trái pháp luật lên trang CV công khai.
          </p>
          <h2>Token cá nhân</h2>
          <p>Giữ kín token kết nối AI như mật khẩu. Ai có token là đọc (và nếu bạn cho quyền thì ghi) được dữ liệu của bạn; lộ thì thu hồi ngay.</p>
          <h2>Dịch vụ</h2>
          <p>
            {name} miễn phí, cung cấp như hiện có, có thể tạm ngừng hoặc thay đổi. Số liệu trong app là do bạn ghi, không phải lời khuyên tài
            chính hay nghề nghiệp. Một app của <a href={HOME_URL}>{domain}</a>.
          </p>
        </>
      ) : locale === 'zh-CN' ? (
        <>
          <p>使用 {name} 即表示你同意以下内容。</p>
          <h2>你的数据</h2>
          <p>你拥有你在 {name} 中记录的内容，并对其负责。未经他人同意，请不要记录他人的信息；也不要在公开简历页面上发布任何违法内容。</p>
          <h2>个人令牌</h2>
          <p>请像保管密码一样保管 AI 连接令牌。持有令牌的人可以读取（如果你授予了权限，还可以写入）你的数据；一旦泄露，请立即撤销。</p>
          <h2>服务</h2>
          <p>
            {name} 免费提供，按现状提供，可能暂停或变更。应用中的数字是你自己记录的，不构成财务或职业建议。<a href={HOME_URL}>{domain}</a> 旗下的应用。
          </p>
        </>
      ) : (
        <>
          <p>By using {name} you agree to the following.</p>
          <h2>Your data</h2>
          <p>
            You own what you record in {name} and are responsible for it. Do not record other people&apos;s details without their consent, and do
            not publish anything unlawful on the public CV page.
          </p>
          <h2>Personal tokens</h2>
          <p>Keep AI connection tokens secret like a password. Whoever holds one can read (and, if you allowed it, write) your data; revoke a leaked one at once.</p>
          <h2>The service</h2>
          <p>
            {name} is free, provided as is, and may pause or change. The figures in it are what you recorded, not financial or career advice. An app
            from <a href={HOME_URL}>{domain}</a>.
          </p>
        </>
      )}
    </Page>
  );
}
