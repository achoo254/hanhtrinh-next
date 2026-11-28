import { useCallback, useEffect, useState } from 'react';
import { useAccount } from '../account';

export type Loaded<T> = { readonly state: 'loading' } | { readonly state: 'ready'; readonly data: T } | { readonly state: 'error'; readonly error: unknown };

/**
 * Loads a page's career data and reloads it on demand (after a save). Nothing is requested until /api/me says the
 * visitor is signed in, so a signed-out visitor only sees the sign-in card. An answer that arrives after the page went away, or
 * after a newer reload started, is dropped. `load` must be stable (a module function or a memoised callback).
 */
export function useLoader<T>(load: () => Promise<T>): { readonly loaded: Loaded<T>; readonly reload: () => void } {
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: 'loading' });
  const [round, setRound] = useState(0);
  const signedIn = useAccount().me?.signedIn === true;
  useEffect(() => {
    if (!signedIn) return undefined;
    let live = true;
    load().then(
      (data) => {
        if (live) setLoaded({ state: 'ready', data });
      },
      (error: unknown) => {
        if (live) setLoaded({ state: 'error', error });
      },
    );
    return () => {
      live = false;
    };
  }, [load, round, signedIn]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { loaded, reload };
}
