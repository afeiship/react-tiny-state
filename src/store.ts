import deepEqual from 'fast-deep-equal';
import { getIn, setImmutable } from './immutable';
import type { StoreDef } from './types';

export type Listener = () => void;

type WatchEntry = { path: string[]; cb: (nv: any, ov: any) => void };
type GetterEntry = { value: any; version: number; deps: Map<Store, number> };

export const registry = new Map<string, Store>();

/**
 * Registry-wide listeners. The compat `nx.$use` binds to a module name, not a
 * store instance, so it needs to hear writes from whichever instance currently
 * owns that name (HMR / re-registration replaces the instance).
 */
const globalListeners = new Set<Listener>();

export function subscribeGlobal(l: Listener): () => void {
  globalListeners.add(l);
  return () => {
    globalListeners.delete(l);
  };
}

let batchDepth = 0;
let flushing = false;
const dirty = new Set<Store>();

function recordDep(reader: Store | undefined, target: Store): void {
  if (reader?.computing) reader.computing.deps.set(target, target.version);
}

function depsValid(entry: GetterEntry): boolean {
  for (const [s, v] of entry.deps) if (s.version !== v) return false;
  return true;
}

export function maybeDrain(): void {
  if (batchDepth > 0 || flushing || dirty.size === 0) return;
  flushing = true;
  try {
    while (dirty.size) {
      const s = dirty.values().next().value as Store;
      dirty.delete(s);
      s.flush();
    }
  } finally {
    flushing = false;
  }
}

export function batch<T>(fn: () => T): T {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0) maybeDrain();
  }
}

export function dispatch(path: string, args: any[]): any {
  const [mod, action] = path.split('.');
  const s = registry.get(mod);
  if (!s) throw new Error(`store not found: ${mod}`);
  return s.call(action, args);
}

export class Store<S extends object = any> {
  name: string;
  state: S;
  version = 0;
  protected def: StoreDef<S>;
  private watchers: WatchEntry[];
  private listeners = new Set<Listener>();
  private pendingBefore: S | null = null;
  private pendingKeys = new Set<string>();
  getterCache = new Map<string, GetterEntry>();
  computing: GetterEntry | null = null;
  private computingNames = new Set<string>();
  private getterObj: Record<string, any> | null = null;

  constructor(def: StoreDef<S>) {
    this.def = def;
    this.name = def.name;
    this.state = def.state() as S;
    this.watchers = Object.entries(def.watch ?? {}).map(([p, cb]) => ({ path: p.split('.'), cb }));
  }

  getState = (): S => this.state;

  /** Replace the whole state (v2 `$set('模块', obj)` semantics). */
  replace = (next: S): void => {
    const before = this.state;
    this.state = next;
    this.commit(before, Object.keys(next as any));
  };

  set = (patch: Partial<S> | ((prev: S) => Partial<S>)): void => {
    const p = typeof patch === 'function' ? patch(this.state) : patch;
    const before = this.state;
    this.state = { ...this.state, ...p } as S;
    this.commit(before, Object.keys(p));
  };

  setPath = (path: string, value: any): void => {
    const keys = path.split('.');
    const before = this.state;
    this.state = setImmutable(this.state, keys, value) as S;
    this.commit(before, [keys[0]]);
  };

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  get(name: string): any {
    return this.readGetter(name);
  }

  hasGetter(name: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.def.getters ?? {}, name);
  }

  readGetter(name: string, reader?: Store): any {
    if (this.computingNames.has(name)) throw new Error(`circular getter: ${name}`);
    const hit = this.getterCache.get(name);
    if (hit && hit.version === this.version && depsValid(hit)) {
      recordDep(reader, this);
      return hit.value;
    }
    const entry: GetterEntry = { value: undefined, version: this.version, deps: new Map() };
    this.computingNames.add(name);
    const prev = this.computing;
    this.computing = entry;
    try {
      entry.value = (this.def.getters as any)?.[name]?.(this.state, this.helper());
      this.getterCache.set(name, entry); // only a successful computation is cacheable
    } catch (e) {
      this.getterCache.delete(name); // a failed getter must not poison later reads
      throw e;
    } finally {
      this.computing = prev;
      this.computingNames.delete(name);
    }
    recordDep(reader, this);
    return entry.value;
  }

  helper(): { get(name: string): any; of(mod: string): { state(): any; get(name: string): any } } {
    return {
      get: (name: string) => this.readGetter(name),
      of: (mod: string) => {
        const other = registry.get(mod);
        if (!other) throw new Error(`unknown store: ${mod}`);
        return {
          state: () => {
            recordDep(this, other);
            return other.state;
          },
          get: (name: string) => other.readGetter(name, this),
        };
      },
    };
  }

  getterView(): Record<string, any> {
    if (!this.getterObj) {
      const o: Record<string, any> = {};
      for (const k of Object.keys(this.def.getters ?? {})) {
        Object.defineProperty(o, k, { enumerable: true, get: () => this.readGetter(k) });
      }
      this.getterObj = o;
    }
    return this.getterObj;
  }

  flush(): void {
    const before = (this.pendingBefore ?? this.state) as S;
    const keys = this.pendingKeys;
    this.pendingBefore = null;
    this.pendingKeys = new Set();
    try {
      for (const w of [...this.watchers]) {
        if (!keys.has(w.path[0])) continue;
        const ov = getIn(before, w.path);
        const nv = getIn(this.state, w.path);
        if (!deepEqual(ov, nv)) {
          try {
            w.cb(nv, ov);
          } catch {
            // one broken watcher must not stall the rest of the drain loop
          }
        }
      }
    } finally {
      for (const l of [...this.listeners]) {
        try {
          l();
        } catch {
          // one broken listener must not starve the rest
        }
      }
      for (const l of [...globalListeners]) {
        try {
          l();
        } catch {
          // same isolation for registry-wide listeners
        }
      }
    }
  }

  private ctxObj: any = null;

  private actionCtx(): any {
    if (!this.ctxObj) {
      const store = this;
      this.ctxObj = {
        get state() {
          return store.state;
        },
        get getters() {
          return store.getterView();
        },
        set: (patch: any) => store.set(patch),
        setPath: (p: string, v: any) => store.setPath(p, v),
        call: (path: string, ...args: any[]) => dispatch(path, args),
      };
    }
    return this.ctxObj;
  }

  call(actionName: string, args: any[]): any {
    const fn = (this.def.actions as any)?.[actionName];
    if (!fn) throw new Error(`action not found: ${this.name}.${actionName}`);
    const before = this.state;
    batchDepth++;
    try {
      return fn(this.actionCtx(), ...args);
    } catch (e) {
      this.state = before;
      this.version++;
      this.getterCache.clear();
      this.pendingBefore = null;
      this.pendingKeys.clear();
      dirty.delete(this);
      throw e;
    } finally {
      batchDepth--;
      if (batchDepth === 0) maybeDrain();
    }
  }

  legacyActions: Record<string, Function> | null = null;

  private legacyGetterView(view: any, entry: any): Record<string, any> {
    const merged = (): any => {
      const base: any = { ...this.state };
      for (const k of Object.keys(view)) if (!Object.is(view[k], entry[k])) base[k] = view[k];
      return base;
    };
    const o: Record<string, any> = {};
    for (const k of Object.keys(this.def.getters ?? {})) {
      Object.defineProperty(o, k, {
        enumerable: true,
        get: () => (this.def.getters as any)[k](merged(), this.helper()),
      });
    }
    return o;
  }

  legacyCall(actionName: string, args: any[]): any {
    const fn = this.legacyActions?.[actionName];
    if (!fn) throw new Error(`action not found: ${this.name}.${actionName}`);
    const entry = { ...this.state } as any;
    const view = { ...this.state } as any;
    const getters = this.legacyGetterView(view, entry);
    batchDepth++;
    let out: any;
    try {
      out = fn.call(view, view, getters, ...args);
    } finally {
      const patch: any = {};
      for (const k of Object.keys(view)) if (!Object.is(view[k], entry[k])) patch[k] = view[k];
      if (Object.keys(patch).length) this.set(patch as Partial<S>);
      batchDepth--;
      if (batchDepth === 0) maybeDrain();
    }
    return out;
  }

  reset(initial?: Partial<S>): void {
    this.state = { ...this.def.state(), ...initial } as S;
    this.version++;
    this.getterCache.clear();
    this.pendingBefore = null;
    this.pendingKeys.clear();
    for (const l of [...this.listeners]) {
      try {
        l();
      } catch {
        // one broken listener must not starve the rest
      }
    }
    for (const l of [...globalListeners]) {
      try {
        l();
      } catch {
        // same isolation for registry-wide listeners
      }
    }
  }

  dispose(): void {
    this.listeners.clear();
    this.watchers.length = 0;
    registry.delete(this.name);
  }

  protected commit(before: S, keys: string[]): void {
    this.version++;
    if (this.pendingBefore === null) this.pendingBefore = before;
    for (const k of keys) this.pendingKeys.add(k);
    dirty.add(this);
    maybeDrain();
  }
}
