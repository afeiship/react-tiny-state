import { Store, registry } from './store';
import type { StoreDef } from './types';

export function defineStore<S extends object = any>(def: StoreDef<S>): Store<S> {
  if (typeof def.state !== 'function') {
    throw new Error('[react-tiny-state] state must be a factory: state: () => ({ ... })');
  }
  if (!def.name) throw new Error('[react-tiny-state] defineStore requires name');
  registry.get(def.name)?.dispose();
  const store = new Store(def);
  registry.set(def.name, store);
  return store;
}

export type StoreHandle<S extends object = any> = Store<S>;
