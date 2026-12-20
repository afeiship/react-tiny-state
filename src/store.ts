import deepEqual from 'fast-deep-equal';
import { getIn, setImmutable } from './immutable';
import type { StoreDef } from './types';

export type Listener = () => void;

type WatchEntry = { path: string[]; cb: (nv: any, ov: any) => void };

export const registry = new Map<string, Store>();

let batchDepth = 0;
let flushing = false;
const dirty = new Set<Store>();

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

export class Store<S extends object = any> {
  name: string;
  state: S;
  version = 0;
  protected def: StoreDef<S>;
  private watchers: WatchEntry[];
  private listeners = new Set<Listener>();
  private pendingBefore: S | null = null;
  private pendingKeys = new Set<string>();

  constructor(def: StoreDef<S>) {
    this.def = def;
    this.name = def.name;
    this.state = def.state() as S;
    this.watchers = Object.entries(def.watch ?? {}).map(([p, cb]) => ({ path: p.split('.'), cb }));
  }

  getState = (): S => this.state;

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
        if (!deepEqual(ov, nv)) w.cb(nv, ov);
      }
    } finally {
      for (const l of [...this.listeners]) {
        try {
          l();
        } catch {
          // one broken listener must not starve the rest
        }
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
