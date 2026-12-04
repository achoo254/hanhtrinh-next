// Self-hosted font with the Vietnamese subset (no font CDN: the CSP allows only 'self').
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/800.css';
// The shared tokens and shell (header, footer, cards, light and dark), then the app's own colours and rules.
import '@achoo254/app-shell/tokens.css';
import '@achoo254/app-shell/app-shell.css';
// The coffee card of the guest home (@achoo254/support-card), before the app's rules that place it.
import '@achoo254/support-card/support-card.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/career.css';
import './styles/roadmap.css';
import './styles/art.css';
import './styles/cv.css';
import './styles/assessment.css';
import './styles/intel.css';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AccountProvider } from './account';
import { MoneyVisibilityProvider } from './career/money-visibility';
import { I18nProvider } from './i18n';
import { Layout } from './layout';
import { HomePage } from './pages/home-page';
import { IncomePage } from './pages/income-page';
import { PrivacyPage, TermsPage } from './pages/legal-pages';
import { LoginPage } from './pages/login-page';
import { NotFound } from './pages/not-found';
import { PositionsPage } from './pages/positions-page';
import { ConnectAiPage } from './pages/connect-ai-page';
import { ProfilePage } from './pages/profile-page';
import { RoadmapPage } from './pages/roadmap-page';
import { HandleRoute } from './public-cv/handle-route';
import { CertificationsPage } from './pages/certifications-page';
import { JournalPage, SkillsPage } from './pages/records-pages';
import { SalaryPage } from './pages/salary-page';

/** The assessment page (radar, recommendations) loads on first visit, keeping it out of the main bundle. */
const AssessmentPage = lazy(async () => ({ default: (await import('./pages/assessment-page')).AssessmentPage }));

/** The intelligence page loads on first visit, keeping it out of the main bundle. */
const IntelPage = lazy(async () => ({ default: (await import('./pages/intel-page')).IntelPage }));

/** The CV review (with the CV page it previews) loads only when opened. */
const CvReviewPage = lazy(async () => ({ default: (await import('./public-cv/cv-review-page')).CvReviewPage }));

const container = document.getElementById('root');
if (!container) throw new Error('#root missing in index.html');
createRoot(container).render(
  <StrictMode>
    <I18nProvider>
      <AccountProvider>
        <MoneyVisibilityProvider>
          <BrowserRouter>
            <Layout>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/positions" element={<PositionsPage />} />
                <Route path="/income" element={<IncomePage />} />
                <Route path="/salary" element={<SalaryPage />} />
                <Route path="/roadmap" element={<RoadmapPage />} />
                <Route
                  path="/assessment"
                  element={
                    <Suspense fallback={null}>
                      <AssessmentPage />
                    </Suspense>
                  }
                />
                <Route
                  path="/intel"
                  element={
                    <Suspense fallback={null}>
                      <IntelPage />
                    </Suspense>
                  }
                />
                <Route path="/skills" element={<SkillsPage />} />
                <Route path="/certifications" element={<CertificationsPage />} />
                <Route path="/journal" element={<JournalPage />} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route
                  path="/cv-review"
                  element={
                    <Suspense fallback={null}>
                      <CvReviewPage />
                    </Suspense>
                  }
                />
                <Route path="/connect-ai" element={<ConnectAiPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route path="/:handle" element={<HandleRoute />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Layout>
          </BrowserRouter>
        </MoneyVisibilityProvider>
      </AccountProvider>
    </I18nProvider>
  </StrictMode>,
);
