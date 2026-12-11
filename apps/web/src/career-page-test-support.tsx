/**
 * Rendering a career page in tests: a fetch mock answering `"METHOD /path"` routes, the page inside the real providers
 * and layout, and lookups by data-id.
 */
import { render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { vi } from 'vitest';
import { AccountProvider } from './account';
import { MoneyVisibilityProvider } from './career/money-visibility';
import { I18nProvider } from './i18n';
import { Layout } from './layout';

export type Handler = (body: unknown) => { readonly status?: number; readonly body?: unknown };

export const ME = { signedIn: true, signInAvailable: true, name: 'Lan Anh', picture: null, email: 'lan@example.com' };
export const EMPTY_SUMMARY = { incomeSeries: [], salarySteps: [], skillCount: 0 };

/** fetch answering `"METHOD /path"` routes (JSON in, JSON out); /api/me is signed in unless given. Returns the mock. */
export function mockApi(routes: Readonly<Record<string, Handler>>): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (path: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${path}`;
    const signedInMe: Handler = () => ({ body: ME });
    const handler = routes[key] ?? (key === 'GET /api/me' ? signedInMe : undefined);
    if (!handler) return new Response(JSON.stringify({ error: 'not-found' }), { status: 404 });
    const { status = 200, body = null } = handler(typeof init.body === 'string' ? JSON.parse(init.body) : undefined);
    return status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export function show(path: string, page: ReactNode): void {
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

export const byDataId = (id: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(`[data-id="${id}"]`);
  if (!element) throw new Error(`no [data-id=${id}]`);
  return element;
};
export const findDataId = (id: string): Promise<HTMLElement> => waitFor(() => byDataId(id));

/** Income amounts of a summary point with only `net` set. */
export const amounts = (net: number | null) => ({ gross: null, net, bonus: null, side: null });

/** The calls of the dashboard, the summary given and every list empty. */
export function dashboardRoutes(summary: unknown): Record<string, Handler> {
  return {
    'GET /api/summary': () => ({ body: summary }),
    'GET /api/positions': () => ({ body: { items: [] } }),
    'GET /api/skills': () => ({ body: { items: [] } }),
    'GET /api/journal': () => ({ body: { items: [] } }),
    'GET /api/work-items': () => ({ body: { items: [] } }),
  };
}
