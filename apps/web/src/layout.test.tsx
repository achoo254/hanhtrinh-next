import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider } from './account';
import { loginPageHref, parseMe, safeReturnPath, signedOut, signInUrl, type Me } from './api';
import { MoneyVisibilityProvider } from './career/money-visibility';
import { I18nProvider } from './i18n';
import { Layout } from './layout';
import { HomePage } from './pages/home-page';
import { PrivacyPage } from './pages/legal-pages';
import { LoginPage } from './pages/login-page';

function clearPreferences(): void {
  for (const name of ['hd_lang', 'hd_theme']) document.cookie = `${name}=; Max-Age=0; Path=/`;
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
}

/** /api/me answers `me` (profile fields null unless given); sign-out answers 204. Returns the fetch mock. */
function answerMe(me: Pick<Me, 'signedIn' | 'signInAvailable'> & Partial<Me>): ReturnType<typeof vi.fn> {
  const body: Me = { ...signedOut(me.signInAvailable), ...me };
  const fetchMock = vi.fn(async (path: string) =>
    path === '/auth/logout'
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function show(path: string, page: ReactNode): void {
  render(
    <I18nProvider>
      <AccountProvider>
        <MoneyVisibilityProvider>
          <MemoryRouter initialEntries={[path]}>
            <Layout>
              <Routes>
                <Route path="*" element={page} />
              </Routes>
            </Layout>
          </MemoryRouter>
        </MoneyVisibilityProvider>
      </AccountProvider>
    </I18nProvider>,
  );
}

async function accountMenu(): Promise<Element> {
  return waitFor(() => {
    const element = document.querySelector('[data-id=public-header] [data-id=account-menu]');
    if (!element) throw new Error('no account menu yet');
    return element;
  });
}

beforeEach(clearPreferences);
afterEach(() => {
  cleanup();
  clearPreferences();
  vi.unstubAllGlobals();
});

describe('sign-in links and /api/me', () => {
  it('only comes back to a page of this site, never to the sign-in page', () => {
    expect(safeReturnPath('/privacy?x=1')).toBe('/privacy?x=1');
    for (const unsafe of ['https://evil.example', '//evil.example', '/\\evil', '', null, '/login', '/login?return=/x']) expect(safeReturnPath(unsafe)).toBe('/');
    expect(loginPageHref('/')).toBe('/login');
    expect(loginPageHref('/terms')).toBe('/login?return=%2Fterms');
    expect(signInUrl('//evil.example', 'en')).toBe('/auth/login?return=%2F&lang=en');
  });

  it('reads anything malformed from /api/me as signed out', () => {
    expect(parseMe(null)).toEqual(signedOut(false));
    expect(parseMe({ signedIn: 'yes', signInAvailable: true, name: 3 })).toEqual(signedOut(true));
    expect(parseMe({ signedIn: true, signInAvailable: true, name: 'Lan', picture: '', email: 'lan@example.com' })).toEqual({
      signedIn: true,
      signInAvailable: true,
      name: 'Lan',
      picture: null,
      email: 'lan@example.com',
    });
  });
});

describe('signed out', () => {
  it('welcomes with the app line, the sign-in card and what the app keeps', async () => {
    answerMe({ signedIn: false, signInAvailable: true });
    show('/', <HomePage />);
    const cta = await screen.findByRole('link', { name: 'Đăng nhập bằng hoandat.com' });
    expect(cta.getAttribute('href')).toBe('/auth/login?return=%2F&lang=vi');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Lưu lại cả hành trình làm việc, để khỏi phải tự nhớ');
    expect(document.querySelector('[data-id=hero]')?.textContent).toContain('Kho trí nhớ sự nghiệp của bạn');
    expect(document.querySelectorAll('[data-id^=feature-]')).toHaveLength(3);
    expect(document.querySelector('[data-id=public-sign-in]')?.getAttribute('href')).toBe('/login');
    // The ecosystem's coffee card, at the end of the guest home, in the page's language.
    expect(screen.getByRole('link', { name: 'Mời ly cà phê' }).getAttribute('href')).toBe(
      'https://hoandat.com/ung-ho?utm_source=hanhtrinh&utm_medium=support_card&lang=vi',
    );
  });

  it('has the shared header and footer: language and light/dark switches, hoandat.com, privacy and terms', async () => {
    answerMe({ signedIn: false, signInAvailable: true });
    show('/', <HomePage />);
    await screen.findByRole('link', { name: 'Đăng nhập bằng hoandat.com' });
    expect(document.querySelector('[data-id=public-header]')).not.toBeNull();
    expect(document.querySelector('[data-id=theme-switch]')).not.toBeNull();
    expect(document.querySelector('[data-id=lang-vi]')?.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('link', { name: 'Quyền riêng tư' }).getAttribute('href')).toBe('/privacy');
    expect(screen.getByRole('link', { name: 'Điều khoản' }).getAttribute('href')).toBe('/terms');
    expect(document.querySelector('[data-id=skip-link]')?.getAttribute('href')).toBe('#main');
    expect(document.querySelector('main#main')).not.toBeNull();
  });

  it('switches to dark and keeps it in the shared cookie', async () => {
    answerMe({ signedIn: false, signInAvailable: true });
    show('/', <HomePage />);
    fireEvent.click(document.querySelector('[data-id=theme-dark]') as HTMLElement);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.cookie).toContain('hd_theme=dark');
  });

  it('switches the language and keeps it in the shared cookie', async () => {
    answerMe({ signedIn: false, signInAvailable: true });
    show('/', <HomePage />);
    await screen.findByRole('link', { name: 'Đăng nhập bằng hoandat.com' });
    fireEvent.click(document.querySelector('[data-id=lang-en]') as HTMLElement);
    expect(await screen.findByRole('link', { name: 'Sign in with hoandat.com' })).not.toBeNull();
    expect(document.cookie).toContain('hd_lang=en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('speaks the third shell language, Simplified Chinese', async () => {
    answerMe({ signedIn: false, signInAvailable: true });
    show('/', <HomePage />);
    await screen.findByRole('link', { name: 'Đăng nhập bằng hoandat.com' });
    fireEvent.click(document.querySelector('[data-id="lang-zh-CN"]') as HTMLElement);
    expect(await screen.findByText('你的职业记忆库')).not.toBeNull();
    expect(document.cookie).toContain('hd_lang=zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
  });

  it('has no sign-in when it is not configured', async () => {
    answerMe({ signedIn: false, signInAvailable: false });
    show('/', <HomePage />);
    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelector('[data-id=public-sign-in]')).toBeNull();
    expect(document.querySelector('[data-id=sign-in-card]')).toBeNull();
  });

  it('puts the sign-in card on /login, back to the page the visitor came from', async () => {
    answerMe({ signedIn: false, signInAvailable: true });
    show('/login?return=%2Fprivacy', <LoginPage />);
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Đăng nhập để mở kho của bạn');
    expect(document.querySelector('[data-id=sign-in-cta]')?.getAttribute('href')).toBe('/auth/login?return=%2Fprivacy&lang=vi');
    expect(document.querySelector('[data-id=public-sign-in]')?.getAttribute('aria-current')).toBe('page');
  });

  it('says on the privacy page that income is encrypted but the administrator can decrypt it', async () => {
    answerMe({ signedIn: false, signInAvailable: true });
    show('/privacy', <PrivacyPage />);
    const page = await screen.findByRole('heading', { level: 1, name: 'Quyền riêng tư' });
    const text = page.closest('[data-id=privacy]')?.textContent ?? '';
    expect(text).toContain('mã hoá trên máy chủ');
    expect(text).toContain('về mặt kỹ thuật vẫn giải mã được');
    expect(text).toContain('ảnh gốc chỉ được giữ tới khi vẽ xong rồi bị xoá');
    expect(page.closest('[data-id=privacy]')?.querySelector('a[href="https://auth.hoandat.com/account#account-delete"]')).not.toBeNull();
  });
});

describe('signed in', () => {
  it('greets the person by name and shows the account menu instead of sign-in', async () => {
    answerMe({ signedIn: true, signInAvailable: true, name: 'Lan Anh', email: 'lan@example.com', picture: 'https://lh3.googleusercontent.com/a/abc' });
    show('/', <HomePage />);
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Chào Lan Anh');
    const menu = await accountMenu();
    expect(document.querySelector('[data-id=public-sign-in]')).toBeNull();
    expect(document.querySelector('[data-id=sign-in-card]')).toBeNull();
    // The coffee card stays on the guest home, never on the dashboard.
    expect(document.querySelector('.sn-support-card')).toBeNull();
    expect(menu.querySelector('.shell-account-name')?.textContent).toBe('Lan Anh');
    expect(menu.querySelector('img.shell-avatar')?.getAttribute('referrerpolicy')).toBe('no-referrer');
  });

  it('greets without a name for an account that has not sent its profile yet', async () => {
    answerMe({ signedIn: true, signInAvailable: true });
    show('/', <HomePage />);
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Chào bạn');
  });

  it('signs out from the account menu', async () => {
    const fetchMock = answerMe({ signedIn: true, signInAvailable: true, name: 'Lan Anh' });
    show('/', <HomePage />);
    const menu = await accountMenu();
    fireEvent.click(menu.querySelector('[data-id=account-menu-sign-out]') as HTMLElement);
    await waitFor(() => expect(document.querySelector('[data-id=public-sign-in]')).not.toBeNull());
    expect(fetchMock).toHaveBeenCalledWith('/auth/logout', expect.objectContaining({ method: 'POST' }));
    expect(document.querySelector('[data-id=account-menu]')).toBeNull();
  });
});
