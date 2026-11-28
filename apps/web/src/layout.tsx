import { AccountMenu, PublicPage, type ShellLinkComponent } from '@achoo254/app-shell';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { LOGIN_PATH, loginPageHref } from './api';
import { useAccount } from './account';
import { brand, SHELL_BRAND } from './brand';
import { LOCALES, useI18n } from './i18n';

/** The account pages of the account service, which the menu links to in a new tab. */
const IDP_ACCOUNT_URL = `${brand.primaryTenant.issuer}/account`;

/**
 * The link the shared shell draws: the app's own pages open through the router, without a reload; the server's
 * routes (/auth/…) and other sites are left to the browser.
 */
const RouterLink: ShellLinkComponent = ({ href, children, ...rest }) =>
  href.startsWith('/') && !href.startsWith('/auth/') ? (
    <Link to={href} {...rest}>
      {children}
    </Link>
  ) : (
    <a href={href} {...rest}>
      {children}
    </a>
  );

/** Path plus query of the current page: where sign-in comes back to. */
export function useHere(): string {
  const location = useLocation();
  return `${location.pathname}${location.search}`;
}

/**
 * The header's right side. Signed in: the shared account menu (picture or initial and name; sign-out inside).
 * Still checking, or sign-in not configured here: nothing. Signed out: undefined, so the shell shows its sign-in pill.
 */
function useAccountSlot(): ReactNode {
  const { locale } = useI18n();
  const { me, signOut } = useAccount();
  const [signingOut, setSigningOut] = useState(false);
  if (me?.signedIn === true) {
    return (
      <AccountMenu
        user={{ name: me.name, email: me.email, picture: me.picture }}
        locale={locale}
        domain={brand.primaryTenant.domain}
        idpAccountUrl={IDP_ACCOUNT_URL}
        linkComponent={RouterLink}
        signOut={{
          busy: signingOut,
          onClick: () => {
            setSigningOut(true);
            void signOut().finally(() => setSigningOut(false));
          },
        }}
      />
    );
  }
  if (me === null || !me.signInAvailable) return null;
  return undefined;
}

/** A notice when sign-in came back failed or unavailable (`?login=` from the server). */
function LoginNotice(): ReactNode {
  const [params] = useSearchParams();
  const { t } = useI18n();
  const login = params.get('login');
  if (login !== 'fail' && login !== 'unavailable') return null;
  return (
    <p className="notice notice-warning" role="status" data-id="login-notice">
      {t(login === 'fail' ? 'auth.failed' : 'auth.unavailable')}
    </p>
  );
}

/**
 * Every page, signed out or in: the shared header (mark, name, sign-in pill or account menu), the page, and the
 * shared footer (language and light/dark switches, "An app from hoandat.com", privacy, terms), as on every
 * hoandat.com app. /login centres its sign-in card instead.
 */
export function Layout({ children }: { readonly children: ReactNode }): ReactNode {
  const { locale, setLocale } = useI18n();
  const { pathname } = useLocation();
  const here = useHere();
  const accountSlot = useAccountSlot();
  const onLogin = pathname === LOGIN_PATH;
  return (
    <PublicPage
      brand={SHELL_BRAND}
      locale={locale}
      locales={LOCALES}
      onLocaleChange={setLocale}
      signInHref={loginPageHref(here)}
      signInCurrent={onLogin}
      accountSlot={accountSlot}
      linkComponent={RouterLink}
      layout={onLogin ? 'center' : 'flow'}
    >
      {onLogin ? (
        children
      ) : (
        <div className="page" data-id="page">
          <LoginNotice />
          {children}
        </div>
      )}
    </PublicPage>
  );
}
