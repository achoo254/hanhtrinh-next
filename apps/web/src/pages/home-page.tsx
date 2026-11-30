import { FeatureList, Hero, SignInCard } from '@achoo254/app-shell';
import { SupportCard } from '@achoo254/support-card';
import type { ReactNode } from 'react';
import { signInUrl } from '../api';
import { useAccount } from '../account';
import { SHELL_BRAND } from '../brand';
import { Dashboard } from '../dashboard/dashboard';
import { useI18n } from '../i18n';

/** What the app keeps, under the welcome; the same three cards for guests and the signed-in. */
function Features(): ReactNode {
  const { t } = useI18n();
  return (
    <FeatureList
      items={[
        { id: 'journey', title: t('home.feature.journey.title'), description: t('home.feature.journey.text') },
        { id: 'income', title: t('home.feature.income.title'), description: t('home.feature.income.text') },
        { id: 'plan', title: t('home.feature.plan.title'), description: t('home.feature.plan.text') },
      ]}
    />
  );
}

/**
 * Home. Signed in: the dashboard ("Chào <name>", income chart, this year, the journey). Signed out: the welcome with the sign-in card beside it
 * (only when sign-in is configured on this server), then the ecosystem's quiet coffee card, never shown to the signed-in. Nothing while the first /api/me runs, so it never flashes.
 */
export function HomePage(): ReactNode {
  const { t, locale } = useI18n();
  const { me } = useAccount();
  if (!me) return null;
  if (me.signedIn) return <Dashboard />;
  return (
    <>
      <Hero
        eyebrow={t('home.eyebrow')}
        title={t('home.title')}
        lede={t('home.lede')}
        aside={
          me.signInAvailable ? (
            <SignInCard brand={SHELL_BRAND} locale={locale} signInHref={signInUrl('/', locale)} title={t('signIn.title')} description={t('signIn.lead')} headingLevel={2} />
          ) : null
        }
      />
      <Features />
      <SupportCard app="hanhtrinh" locale={locale} className="home-support" />
    </>
  );
}
