import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/shim/with-selector';
import type { Store } from './store';

const identity = <T>(s: T): T => s;

export function useStore<S extends object = any, T = S>(
  store: Pick<Store<S>, 'subscribe' | 'getState'>,
  selector?: (s: S) => T,
  isEqual?: (a: T, b: T) => boolean,
): T {
  return useSyncExternalStoreWithSelector(
    store.subscribe,
    store.getState,
    store.getState,
    selector ?? (identity as (s: S) => T),
    isEqual,
  );
}
