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
          <h2>Thu nhập được mã hoá</h2>
          <p>
            Các số tiền được mã hoá trên máy chủ trước khi lưu, mỗi tài khoản một khoá riêng. Ai lấy được bản sao cơ sở dữ liệu hay tệp sao lưu
            cũng chỉ thấy chuỗi mã hoá, không đọc được số tiền. Nói thẳng: đây là mã hoá phía máy chủ, không phải mã hoá đầu cuối. Máy chủ giữ
            khoá để hiện số tiền cho bạn và cho AI của bạn, nên người quản trị {name} về mặt kỹ thuật vẫn giải mã được. Chúng tôi không làm việc
            đó.
          </p>
          <h2>Ảnh chân dung</h2>
          <p>
            Nếu bạn gửi ảnh chân dung để vẽ minh hoạ cho hành trình, ảnh gốc chỉ được giữ tới khi vẽ xong rồi bị xoá; chỉ ảnh đã vẽ được giữ
            lại. Ảnh được vẽ bằng máy của chính {name}, không gửi cho dịch vụ AI bên ngoài.
          </p>
          <h2>AI</h2>
          <p>
            {name} không tự gọi mô hình AI nào. Phần tư vấn do AI của chính bạn làm (ví dụ Claude Code), qua token cá nhân bạn tạo và thu hồi
            được bất cứ lúc nào; dữ liệu chỉ tới AI đó khi bạn cho phép.
          </p>
          <h2>Xoá tài khoản</h2>
          <p>
            Tài khoản chỉ xoá được ở <a href={ACCOUNT_DELETE_URL}>trang tài khoản {account}</a>. Khi bạn xoá ở đó, {name} xoá ngay mọi thứ đã lưu
            về bạn: tài khoản (tên, ảnh, email), phiên đăng nhập và toàn bộ dữ liệu sự nghiệp. Bản sao lưu cũ tự hết hạn sau 14 ngày.
          </p>
          <h2>Không có</h2>
          <p>Không quảng cáo, không công cụ theo dõi, không bán hay chia sẻ dữ liệu cho bên thứ ba.</p>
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
          <h2>Income is encrypted</h2>
          <p>
            Amounts are encrypted on the server before they are stored, with a key of their own for each account. Anyone holding a copy of the
            database or a backup file sees only ciphertext, not the amounts. To be plain: this is server-side encryption, not end-to-end. The
            server holds the keys to show the amounts to you and your AI, so the administrator of {name} can technically decrypt them. We do not.
          </p>
          <h2>Portrait photos</h2>
          <p>
            If you send a portrait to have your journey illustrated, the original is kept only until the drawing is done and then deleted; only the
            drawing stays. Drawings are made on {name}&apos;s own machine, never sent to an outside AI service.
          </p>
          <h2>AI</h2>
          <p>
            {name} calls no AI model itself. Advice comes from your own AI (Claude Code, for example), through a personal token you create and can
            revoke at any time; data reaches that AI only when you allow it.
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
