import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Store, batch, registry } from '../src/store';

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

describe('store.set', () => {
  test('produces a new state reference and shares untouched subtrees', () => {
    const s = mk('t', { state: () => ({ x: 1, meta: { a: 1 } }) });
    const before = s.getState();
    s.set({ x: 2 });
    expect(s.getState()).not.toBe(before);
    expect(s.getState().x).toBe(2);
    expect(s.getState().meta).toBe(before.meta);
    expect(s.version).toBe(1);
  });

  test('evaluates a functional patch against the current state', () => {
    const s = mk('t2', { state: () => ({ n: 0 }) });
    s.set((prev) => ({ n: prev.n + 1 }));
    expect(s.getState().n).toBe(1);
  });
});

describe('store.setPath', () => {
  test('writes nested path and bumps version', () => {
    const s = mk('t3', { state: () => ({ a: { b: { c: 1 } }, keep: { z: 1 } }) });
    const before = s.getState();
    s.setPath('a.b.c', 9);
    expect(s.getState().a.b.c).toBe(9);
    expect(s.getState().keep).toBe(before.keep);
    expect(s.getState().a).not.toBe(before.a);
    expect(s.version).toBe(1);
  });
});

describe('store.subscribe', () => {
  test('notifies once per synchronous write and unsubscribe stops it', () => {
    const s = mk('t4', { state: () => ({ x: 0 }) });
    const l = vi.fn();
    const off = s.subscribe(l);
    s.set({ x: 1 });
    expect(l).toHaveBeenCalledTimes(1);
    off();
    s.set({ x: 2 });
    expect(l).toHaveBeenCalledTimes(1);
  });

  test('listener throwing does not prevent the rest', () => {
    const s = mk('t5', { state: () => ({ x: 0 }) });
    const seen: string[] = [];
    s.subscribe(() => {
      seen.push('a');
      throw new Error('boom');
    });
    s.subscribe(() => {
      seen.push('b');
    });
    s.set({ x: 1 });
    expect(seen).toEqual(['a', 'b']);
  });
});

describe('store.batch', () => {
  test('merges writes across stores into one notification each', () => {
    const a = mk('t6a', { state: () => ({ x: 0 }) });
    const b = mk('t6b', { state: () => ({ y: 0 }) });
    const la = vi.fn();
    const lb = vi.fn();
    a.subscribe(la);
    b.subscribe(lb);
    batch(() => {
      a.set({ x: 1 });
      a.set({ x: 2 });
      b.set({ y: 1 });
    });
    expect(la).toHaveBeenCalledTimes(1);
    expect(lb).toHaveBeenCalledTimes(1);
    expect(a.getState()).toEqual({ x: 2 });
  });
});

describe('store.watch', () => {
  test('fires only for changed top-level keys and deep-compares values', () => {
    const cb = vi.fn();
    const nested = vi.fn();
    const s = mk('t7', {
      state: () => ({ primary: 'green', child: { n1: { a: 123 } } }),
      watch: { primary: cb, 'child.n1.a': nested },
    });
    s.set({ child: { n1: { a: 123 } } }); // deep-equal, key changed
    expect(cb).not.toHaveBeenCalled();
    expect(nested).not.toHaveBeenCalled();
    s.set({ primary: 'red' });
    expect(cb).toHaveBeenCalledWith('red', 'green');
    expect(nested).not.toHaveBeenCalled();
    s.setPath('child.n1.a', 7);
    expect(nested).toHaveBeenCalledWith(7, 123);
  });

  test('watcher that writes again is drained without re-entering flush', () => {
    const log: any[] = [];
    const s = mk('t8', {
      state: () => ({ a: 0, b: 0 }),
      watch: {
        a: (nv: number) => {
          log.push(['a', nv]);
          s.set({ b: nv * 10 });
        },
        b: (nv: number) => {
          log.push(['b', nv]);
        },
      },
    });
    s.set({ a: 1 });
    expect(log).toEqual([['a', 1], ['b', 10]]);
  });
});

describe('store.watch error isolation', () => {
  test('a throwing watcher does not stall other stores queued in the same batch', () => {
    const a = mk('w1a', {
      state: () => ({ x: 0 }),
      watch: {
        x: () => {
          throw new Error('watcher boom');
        },
      },
    });
    const otherCb = vi.fn();
    const b = mk('w1b', { state: () => ({ y: 0 }), watch: { y: otherCb } });
    const lb = vi.fn();
    b.subscribe(lb);
    batch(() => {
      a.set({ x: 1 });
      b.set({ y: 1 });
    });
    expect(otherCb).toHaveBeenCalledWith(1, 0);
    expect(lb).toHaveBeenCalledTimes(1);
  });
});
