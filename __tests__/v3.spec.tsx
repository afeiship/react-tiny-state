import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { batch, defineStore, registry, useStore } from '../src';

const reset = () => {
  for (const s of [...registry.values()]) s.dispose();
  registry.clear();
};
beforeEach(reset);
afterEach(reset);

describe('v3 acceptance', () => {
  test('1. whole-state subscription re-renders on nested writes', () => {
    const st = defineStore({ name: 'v1', state: () => ({ count: 0, meta: { a: 1 } }) });
    const renders = vi.fn();
    const { result } = renderHook(() => {
      renders();
      return useStore(st);
    });
    const before = result.current;
    const meta = before.meta;
    act(() => st.setPath('count', 1));
    expect(result.current.count).toBe(1);
    expect(result.current).not.toBe(before);
    expect(result.current.meta).toBe(meta);
    expect(renders).toHaveBeenCalledTimes(2);
  });

  test('2. derived array selector does not loop', () => {
    const st = defineStore({
      name: 'v2',
      state: () => ({ list: [1, 2, 3] }),
      getters: { active: (s: any) => s.list.filter((x: number) => x > 1) },
    });
    const err = vi.spyOn(console, 'error');
    const { result } = renderHook(() => useStore(st, (s) => s.list.filter((x: number) => x > 1)));
    expect(result.current).toEqual([2, 3]);
    expect(st.get('active')).toBe(st.get('active'));
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });

  test('3. batch merges writes across stores into one notification each', () => {
    const a = defineStore({ name: 'v3a', state: () => ({ x: 0 }) });
    const b = defineStore({ name: 'v3b', state: () => ({ y: 0 }) });
    const na = vi.fn();
    const nb = vi.fn();
    a.subscribe(na);
    b.subscribe(nb);
    batch(() => {
      a.set({ x: 1 });
      a.set({ x: 2 });
      b.set({ y: 1 });
    });
    expect(na).toHaveBeenCalledTimes(1);
    expect(nb).toHaveBeenCalledTimes(1);
    expect(a.getState()).toEqual({ x: 2 });
  });

  test('4. an action with three writes renders once', () => {
    const st = defineStore({
      name: 'v4',
      state: () => ({ count: 0, tag: '' }),
      actions: {
        bump(ctx: any, n: number) {
          ctx.set({ count: ctx.state.count + n });
          ctx.setPath('tag', 'x');
          ctx.set({ count: ctx.state.count + 1 });
        },
      },
    });
    const renders = vi.fn();
    const { result } = renderHook(() => {
      renders();
      return useStore(st, (s) => s.count);
    });
    act(() => st.call('bump', [2]));
    expect(renders).toHaveBeenCalledTimes(2);
    expect(result.current).toBe(3);
  });

  test('5. dispose then redefine leaves no stale watcher; reset does not stack', () => {
    const spy = vi.fn();
    const mk = () => defineStore({ name: 'v5', state: () => ({ v: 0 }), watch: { v: (nv: any, ov: any) => spy(nv, ov) } });
    mk().dispose();
    const b = mk();
    b.set({ v: 1 });
    expect(spy).toHaveBeenCalledTimes(1);
    b.reset();
    b.set({ v: 2 });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  test('6. isEqual hit skips re-render', () => {
    const st = defineStore({ name: 'v6', state: () => ({ a: 1, b: 2 }) });
    const renders = vi.fn();
    const { result } = renderHook(() => {
      renders();
      return useStore(st, (s) => ({ sum: s.a + s.b }), (x, y) => x.sum === y.sum);
    });
    act(() => st.set({ b: 2 }));
    expect(renders).toHaveBeenCalledTimes(1);
    act(() => st.set({ a: 2 }));
    expect(renders).toHaveBeenCalledTimes(2);
    expect(result.current.sum).toBe(4);
  });
});
