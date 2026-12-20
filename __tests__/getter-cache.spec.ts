import { beforeEach, describe, expect, test } from 'vitest';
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

describe('getter cache', () => {
  test('returns the same reference within one version', () => {
    const s = mk('c1', {
      state: () => ({ list: [1, 2, 3] }),
      getters: { active: (st: any) => st.list.filter((x: number) => x > 1) },
    });
    expect(s.get('active')).toBe(s.get('active'));
    s.set({ list: [1, 2, 3, 4] });
    expect(s.get('active')).toEqual([2, 3, 4]);
  });

  test('cross-store dependency invalidates the cache', () => {
    const b = mk('c2b', { state: () => ({ n: 1 }), getters: { double: (st: any) => st.n * 2 } });
    const a = mk('c2a', {
      state: () => ({ k: 1 }),
      getters: { viaB: (st: any, h: any) => st.k + h.of('c2b').get('double') },
    });
    expect(a.get('viaB')).toBe(3);
    b.set({ n: 5 });
    expect(a.get('viaB')).toBe(11);
  });

  test('getterView exposes enumerable cached getters', () => {
    const s = mk('c3', { state: () => ({ n: 2 }), getters: { double: (st: any) => st.n * 2 } });
    const view = s.getterView();
    expect(Object.keys(view)).toEqual(['double']);
    expect(view.double).toBe(4);
  });

  test('circular getter throws instead of overflowing the stack', () => {
    const s = mk('c4', { state: () => ({ n: 1 }), getters: { loop: (_st: any, h: any) => h.get('loop') } });
    expect(() => s.get('loop')).toThrow(/circular getter/);
  });
});

describe('getter failure handling', () => {
  test('a getter that throws is not left cached as undefined', () => {
    let boom = true;
    const s = mk('g1', {
      state: () => ({ n: 1 }),
      getters: {
        risky: (st: any) => {
          if (boom) throw new Error('boom');
          return st.n;
        },
      },
    });
    expect(() => s.get('risky')).toThrow('boom');
    boom = false;
    expect(s.get('risky')).toBe(1);
  });

  test('a circular getter throws on every read, not just the first', () => {
    const s = mk('g2', { state: () => ({ n: 1 }), getters: { loop: (_st: any, h: any) => h.get('loop') } });
    expect(() => s.get('loop')).toThrow(/circular getter/);
    expect(() => s.get('loop')).toThrow(/circular getter/);
    expect(() => s.get('loop')).toThrow(/circular getter/);
  });
});
