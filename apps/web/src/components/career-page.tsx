/**
 * Frame of every signed-in career page: the section navigation, then the page's heading, lede and body. A visitor
 * who is not signed in gets the sign-in card instead (coming back to this page); nothing shows while /api/me runs.
 */
import { SignInCard } from '@achoo254/app-shell';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { signInUrl } from '../api';
import { errorMessage } from '../career/api-error-message';
import type { Loaded } from '../career/use-loader';
import { useAccount } from '../account';
import { SHELL_BRAND } from '../brand';
import { useI18n, type MessageKey } from '../i18n';
import { useHere } from '../layout';

/** The signed-in pages, in navigation order. */
export const CAREER_ROUTES: readonly { readonly path: string; readonly label: MessageKey; readonly id: string }[] = [
  { path: '/', label: 'nav.dashboard', id: 'dashboard' },
  { path: '/work', label: 'nav.work', id: 'work' },
  { path: '/positions', label: 'nav.positions', id: 'positions' },
  { path: '/income', label: 'nav.income', id: 'income' },
  { path: '/salary', label: 'nav.salary', id: 'salary' },
  { path: '/roadmap', label: 'nav.roadmap', id: 'roadmap' },
  { path: '/assessment', label: 'nav.assessment', id: 'assessment' },
  { path: '/skills', label: 'nav.skills', id: 'skills' },
  { path: '/certifications', label: 'nav.certifications', id: 'certifications' },
  { path: '/journal', label: 'nav.journal', id: 'journal' },
  { path: '/profile', label: 'nav.profile', id: 'profile' },
  { path: '/connect-ai', label: 'nav.connectAi', id: 'connect-ai' },
];

export function CareerNav(): ReactNode {
  const { t } = useI18n();
  return (
    <nav className="career-nav" aria-label={t('nav.label')} data-id="career-nav">
      <ul>
        {CAREER_ROUTES.map((route) => (
          <li key={route.path}>
            <NavLink to={route.path} end={route.path === '/'} className="career-nav-link" data-id={`nav-${route.id}`}>
              {t(route.label)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The sign-in card for a page that needs an account. */
export function SignInGate(): ReactNode {
  const { t, locale } = useI18n();
  const { me } = useAccount();
  const here = useHere();
  if (me !== null && !me.signInAvailable) {
    return (
      <p className="notice notice-warning" role="status" data-id="sign-in-unavailable">
        {t('auth.unavailable')}
      </p>
    );
  }
  return (
    <div className="gate" data-id="sign-in-gate">
      <SignInCard brand={SHELL_BRAND} locale={locale} signInHref={signInUrl(here, locale)} title={t('signIn.title')} description={t('gate.lead')} />
    </div>
  );
}

export function CareerPage({
  id,
  title,
  lede,
  actions,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly lede?: string | undefined;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}): ReactNode {
  const { me } = useAccount();
  if (!me) return null;
  if (!me.signedIn) return <SignInGate />;
  return (
    <>
      <CareerNav />
      <section className="career-page" data-id={id} aria-labelledby={`${id}-title`}>
        <header className="page-head">
          <div>
            <h1 className="page-title" id={`${id}-title`}>
              {title}
            </h1>
            {lede ? <p className="page-lede">{lede}</p> : null}
          </div>
          {actions ? <div className="page-head-actions">{actions}</div> : null}
        </header>
        {children}
      </section>
    </>
  );
}

/** While data loads: "loading", or the failure in words with a retry button. */
export function LoadState({ loaded, onRetry }: { readonly loaded: Loaded<unknown>; readonly onRetry: () => void }): ReactNode {
  const { t } = useI18n();
  if (loaded.state !== 'error') {
    return (
      <p className="load-state" role="status" data-id="loading">
        {t('common.loading')}
      </p>
    );
  }
  return (
    <div className="load-state" data-id="load-error">
      <p className="form-error" role="alert">
        {errorMessage(loaded.error, t)}
      </p>
      <button type="button" className="shell-btn btn-secondary" onClick={onRetry} data-id="load-retry">
        {t('common.retry')}
      </button>
    </div>
  );
}
