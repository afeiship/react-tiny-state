import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Store, registry } from '../src/store';

const cleanup = () => {
  for (const s of [...registry.values()]) s.dispose();
  registry.clear();
};
beforeEach(cleanup);

const mk = (name: string, def: any) => {
  const s = new Store({ name, ...def });
  registry.set(name, s);
  return s;
};

describe('store.reset', () => {
  test('restores initial state and keeps watchers', () => {
    const cb = vi.fn();
    const s = mk('r1', { state: () => ({ n: 0 }), watch: { n: cb } });
    s.set({ n: 3 });
    expect(cb).toHaveBeenCalledTimes(1);
    s.reset();
    expect(s.getState().n).toBe(0);
    s.set({ n: 4 });
    expect(cb).toHaveBeenCalledTimes(2);
  });

  test('merges hydration data and invalidates getter cache', () => {
    const s = mk('r2', {
      state: () => ({ n: 0, tag: 'a' }),
      getters: { double: (st: any) => st.n * 2 },
    });
    s.set({ n: 5 });
    expect(s.get('double')).toBe(10);
    s.reset({ n: 7 });
    expect(s.getState()).toEqual({ n: 7, tag: 'a' });
    expect(s.get('double')).toBe(14);
  });

  test('version keeps increasing (never resets to zero)', () => {
    const s = mk('r3', { state: () => ({ n: 0 }) });
    s.set({ n: 1 });
    const v = s.version;
    s.reset();
    expect(s.version).toBeGreaterThan(v);
  });
});

describe('store.dispose', () => {
  test('removes itself from registry and drops listeners/watchers', () => {
    const cb = vi.fn();
    const s = mk('r4', { state: () => ({ n: 0 }), watch: { n: cb } });
    const l = vi.fn();
    s.subscribe(l);
    s.dispose();
    expect(registry.has('r4')).toBe(false);
    s.set({ n: 9 });
    expect(cb).not.toHaveBeenCalled();
    expect(l).not.toHaveBeenCalled();
  });

  test('a fresh store registered under the same name has its own watcher only', () => {
    const old = vi.fn();
    const fresh = vi.fn();
    mk('r5', { state: () => ({ n: 0 }), watch: { n: old } }).dispose();
    const s = mk('r5', { state: () => ({ n: 0 }), watch: { n: fresh } });
    s.set({ n: 1 });
    expect(old).not.toHaveBeenCalled();
    expect(fresh).toHaveBeenCalledTimes(1);
  });
});

describe('store.hasGetter', () => {
  test('reports declared getter names only', () => {
    const s = mk('r6', { state: () => ({ n: 1 }), getters: { double: (st: any) => st.n * 2 } });
    expect(s.hasGetter('double')).toBe(true);
    expect(s.hasGetter('n')).toBe(false);
  });
});
