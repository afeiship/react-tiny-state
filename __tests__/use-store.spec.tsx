import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { defineStore } from '../src/define';
import { registry } from '../src/store';
import { useStore } from '../src/react';

beforeEach(() => {
  for (const s of [...registry.values()]) s.dispose();
  registry.clear();
});

describe('useStore', () => {
  test('subscribing to the whole state re-renders on nested writes', () => {
    const s = defineStore({ name: 'u1', state: () => ({ count: 0, meta: { a: 1 } }) });
    const renders = vi.fn();
    const { result } = renderHook(() => {
      renders();
      return useStore(s);
    });
    const before = result.current;
    act(() => s.setPath('count', 1));
    expect(result.current.count).toBe(1);
    expect(result.current).not.toBe(before);
    expect(result.current.meta).toBe(before.meta);
    expect(renders).toHaveBeenCalledTimes(2);
  });

  test('derived array selector does not loop and getter is stable within a version', () => {
    const s = defineStore({
      name: 'u2',
      state: () => ({ list: [1, 2, 3] }),
      getters: { active: (st: any) => st.list.filter((x: number) => x > 1) },
    });
    const renders = vi.fn();
    const { result } = renderHook(() => {
      renders();
      return useStore(s, (st) => st.list.filter((x: number) => x > 1));
    });
    expect(result.current).toEqual([2, 3]);
    expect(s.get('active')).toBe(s.get('active'));
    // A write that produces the same contents still yields a new state reference,
    // so listeners fire again. The test pins "no infinite loop", not "no render".
    act(() => s.set({ list: [2, 3] }));
    expect(renders).toHaveBeenCalledTimes(2);
    act(() => s.set({ list: [2, 3, 4, 5] }));
    expect(result.current).toEqual([2, 3, 4, 5]);
    expect(renders).toHaveBeenCalledTimes(3);
  });

  test('isEqual hit skips re-render', () => {
    const s = defineStore({ name: 'u3', state: () => ({ a: 1, b: 2 }) });
    const renders = vi.fn();
    const { result } = renderHook(() => {
      renders();
      return useStore(s, (st) => ({ sum: st.a + st.b }), (x, y) => x.sum === y.sum);
    });
    act(() => s.set({ b: 2 }));
    expect(renders).toHaveBeenCalledTimes(1);
    act(() => s.set({ a: 2 }));
    expect(renders).toHaveBeenCalledTimes(2);
    expect(result.current.sum).toBe(4);
  });

  test('action running three writes renders once', () => {
    const s = defineStore({
      name: 'u4',
      state: () => ({ n: 0, tag: '' }),
      actions: {
        run(ctx: any) {
          ctx.set({ n: 1 });
          ctx.setPath('tag', 'x');
          ctx.set({ n: 3 });
        },
      },
    });
    const renders = vi.fn();
    const { result } = renderHook(() => {
      renders();
      return useStore(s, (st) => st.n);
    });
    act(() => s.call('run', []));
    expect(renders).toHaveBeenCalledTimes(2);
    expect(result.current).toBe(3);
  });
});
