/** A refused API call: the server's stable error code plus its extra fields. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly extra: Readonly<Record<string, unknown>>,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export interface Me {
  readonly signedIn: boolean;
  readonly signInAvailable: boolean;
  /** From the account service at the last sign-in; null when signed out or never sent. */
  readonly name: string | null;
  readonly picture: string | null;
  readonly email: string | null;
}

/** The answer when not signed in (or when /api/me could not be read). */
export function signedOut(signInAvailable: boolean): Me {
  return { signedIn: false, signInAvailable, name: null, picture: null, email: null };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const stringOrNull = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/** /api/me as the app uses it; anything malformed counts as signed out. */
export function parseMe(body: unknown): Me {
  if (!isRecord(body)) return signedOut(false);
  return {
    signedIn: body.signedIn === true,
    signInAvailable: body.signInAvailable === true,
    name: stringOrNull(body.name),
    picture: stringOrNull(body.picture),
    email: stringOrNull(body.email),
  };
}

/** A same-origin API call: the parsed JSON body (null for 204), or an ApiError carrying the server's error code. */
export async function call(path: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(path, { credentials: 'same-origin', ...init });
  const body: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const extra = isRecord(body) ? body : {};
    throw new ApiError(res.status, typeof extra.error === 'string' ? extra.error : 'generic', extra);
  }
  return body;
}

/** A JSON request body with its content type. */
export function jsonInit(method: 'POST' | 'PUT' | 'PATCH', body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export const getMe = async (): Promise<Me> => parseMe(await call('/api/me'));

export const signOut = async (): Promise<void> => {
  await call('/auth/logout', { method: 'POST' });
};

/** The app's sign-in page (the shared sign-in card), where the header's sign-in pill goes. */
export const LOGIN_PATH = '/login';

/** A page of this site to come back to after sign-in, as the server checks it; home otherwise, never /login. */
export function safeReturnPath(value: string | null | undefined): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  return value === LOGIN_PATH || value.startsWith(`${LOGIN_PATH}?`) ? '/' : value;
}

/** The sign-in page, remembering the page the visitor was on (home needs no reminder). */
export function loginPageHref(here: string): string {
  const back = safeReturnPath(here);
  return back === '/' ? LOGIN_PATH : `${LOGIN_PATH}?${new URLSearchParams({ return: back }).toString()}`;
}

/** The server's route to the account service, coming back to `returnTo`. */
export function signInUrl(returnTo: string, lang: string): string {
  return `/auth/login?${new URLSearchParams({ return: safeReturnPath(returnTo), lang }).toString()}`;
}
