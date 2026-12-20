import '@jswork/next';
import { dispatch, registry } from './store';
import { getIn } from './immutable';
import { defineStore } from './define';
import { useStore } from './react';
import { camelize, resolveModuleNameFromPath } from './utils';

declare const nx: any;

const legacyActions = new Map<string, Set<string>>();

function wrapState(state: any): any {
  return typeof state === 'function' ? state : () => state;
}

function allSubscribe(l: () => void): () => void {
  const offs = Array.from(registry.values()).map((s) => s.subscribe(l));
  return () => offs.forEach((off) => off());
}

nx.$defineStore = function (desc: any, autoName?: string) {
  const name = desc.name ?? autoName;
  if (!name) return desc; // v2 parity: no name => not registered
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
  else store.set(value);
};

nx.$call = function (path: string, ...args: any[]) {
  const [mod, action] = path.split('.');
  const store = registry.get(mod);
  if (!store) throw new Error(`store not found: ${mod}`);
  if (legacyActions.get(mod)?.has(action)) return store.legacyCall(action, args);
  return dispatch(path, args);
};

nx.$use = function (path: string, dv?: any) {
  const mod = path.split('.')[0];
  const store = registry.get(mod);
  const snap = () => {
    if (!store) return undefined;
    const rest = path.split('.').slice(1);
    const v = rest.length === 1 && store.hasGetter(rest[0]) ? store.get(rest[0]) : getIn(store.getState(), rest);
    return v === undefined ? dv : v;
  };
  return useStore({ subscribe: store ? store.subscribe : allSubscribe, getState: snap });
};

nx.$resetStore = function () {
  for (const s of [...registry.values()]) s.dispose();
  registry.clear();
  legacyActions.clear();
};
