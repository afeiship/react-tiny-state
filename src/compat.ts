import '@jswork/next';
import { dispatch, registry, subscribeGlobal } from './store';
import { getIn } from './immutable';
import { defineStore } from './define';
import { useStore } from './react';
import { camelize, resolveModuleNameFromPath } from './utils';

declare const nx: any;

const legacyActions = new Map<string, Set<string>>();

function wrapState(state: any): any {
  return typeof state === 'function' ? state : () => state;
}

nx.$defineStore = function (desc: any, autoName?: string) {
  const rawName = desc.name ?? autoName;
  if (!rawName) return desc; // v2 parity: no name => not registered
  // v2 camelized the module name at registration time; keep that contract.
  const name = camelize(rawName);
  const def = { ...desc, name, state: wrapState(desc.state) };
  const store = defineStore(def);
  if (desc.actions) {
    store.legacyActions = desc.actions;
    legacyActions.set(name, new Set(Object.keys(desc.actions)));
  }
  return desc;
};

nx.$registerStores = function (modules: Record<string, any>) {
  const out: Record<string, any> = {};
  for (const path of Object.keys(modules)) {
    const raw = modules[path]?.default ?? modules[path];
    const rawName = resolveModuleNameFromPath(path);
    if (!raw || !rawName) continue;
    const name = raw.name ?? rawName;
    nx.$defineStore(raw, name);
    out[camelize(name)] = raw;
  }
  return out;
};

nx.$get = function (path?: string, dv?: any) {
  if (!path) {
    const o: Record<string, any> = {};
    for (const [k, s] of registry) o[k] = s.getState();
    return o;
  }
  const segments = path.split('.');
  const store = registry.get(segments[0]);
  if (!store) return dv;
  const rest = segments.slice(1);
  if (rest.length === 1 && store.hasGetter(rest[0])) return store.get(rest[0]);
  const v = getIn(store.getState(), rest);
  return v === undefined ? dv : v;
};

nx.$set = function (path: string, value: any) {
  const [mod, ...rest] = path.split('.');
  const store = registry.get(mod);
  if (!store) return;
  if (rest.length) store.setPath(rest.join('.'), value);
  else store.replace(value); // v2: assigning to a module replaces it outright
};

nx.$call = function (path: string, ...args: any[]) {
  const [mod, action] = path.split('.');
  const store = registry.get(mod);
  if (!store) throw new Error(`store not found: ${mod}`);
  if (legacyActions.get(mod)?.has(action)) return store.legacyCall(action, args);
  return dispatch(path, args);
};

/**
 * Compat `$use` subscribes at registry level on purpose: re-registration and
 * `$resetStore` replace the Store instance, and a listener bound to the old
 * instance would never fire again. The snapshot is always re-read from
 * whatever instance currently owns the module name.
 *
 * Server snapshot: v2 contract is `defaultValue`, so SSG output is the same
 * placeholder on both sides of hydration.
 */
nx.$use = function (path: string, dv?: any) {
  const mod = path.split('.')[0];
  const snap = () => {
    const store = registry.get(mod);
    if (!store) return undefined;
    const rest = path.split('.').slice(1);
    const v = rest.length === 1 && store.hasGetter(rest[0]) ? store.get(rest[0]) : getIn(store.getState(), rest);
    return v === undefined ? dv : v;
  };
  return useStore({ subscribe: subscribeGlobal, getState: snap }, undefined, undefined, () => dv);
};

nx.$resetStore = function () {
  // v2 outcome: `nx.$get()` is `{}` again and the watcher table is empty.
  for (const s of [...registry.values()]) s.dispose();
  registry.clear();
  legacyActions.clear();
};
