import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Store, dispatch, registry } from '../src/store';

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

describe('store.call', () => {
  test('passes ctx then user args and returns the action result', () => {
    const s = mk('a1', {
      state: () => ({ n: 0 }),
      getters: { double: (st: any) => st.n * 2 },
      actions: {
        add(ctx: any, by: number) {
          ctx.set({ n: ctx.state.n + by });
          return ctx.getters.double;
        },
      },
    });
    expect(s.call('add', [3])).toBe(6);
    expect(s.getState().n).toBe(3);
  });

  test('multiple writes inside one action produce a single notification', () => {
    const s = mk('a2', {
      state: () => ({ n: 0, tag: '' }),
      actions: {
        run(ctx: any) {
          ctx.set({ n: 1 });
          ctx.setPath('tag', 'x');
          ctx.set({ n: 2 });
        },
      },
    });
    const l = vi.fn();
    s.subscribe(l);
    s.call('run', []);
    expect(l).toHaveBeenCalledTimes(1);
    expect(s.getState()).toEqual({ n: 2, tag: 'x' });
  });

  test('synchronous failure rolls back the store and clears pending', () => {
    const s = mk('a3', {
      state: () => ({ n: 0 }),
      getters: { double: (st: any) => st.n * 2 },
      actions: {
        boom(ctx: any) {
          ctx.set({ n: 5 });
          throw new Error('boom');
        },
      },
    });
    const before = s.getState();
    expect(() => s.call('boom', [])).toThrow('boom');
    expect(s.getState()).toBe(before);
    expect(s.get('double')).toBe(0);
    const l = vi.fn();
    s.subscribe(l);
    s.set({ n: 1 });
    expect(l).toHaveBeenCalledTimes(1);
  });

  test('throws on unknown action', () => {
    const s = mk('a4', { state: () => ({}) });
    expect(() => s.call('missing', [])).toThrow(/action not found: a4\.missing/);
  });

  test('writes after await commit separately and are not rolled back', async () => {
    const s = mk('a5', {
      state: () => ({ phase: 'idle', n: 0 }),
      actions: {
        async run(ctx: any) {
          ctx.set({ phase: 'loading' });
          await Promise.resolve();
          ctx.set({ n: 1 });
          throw new Error('late');
        },
      },
    });
    const l = vi.fn();
    s.subscribe(l);
    await expect(s.call('run', [])).rejects.toThrow('late');
    expect(s.getState()).toEqual({ phase: 'loading', n: 1 });
    expect(l).toHaveBeenCalledTimes(2);
  });
});

describe('dispatch', () => {
  test('calls an action on another store', () => {
    const b = mk('a5b', { state: () => ({ n: 0 }), actions: { bump(ctx: any) { ctx.set({ n: ctx.state.n + 1 }); } } });
    expect(dispatch('a5b.bump', [])).toBeUndefined();
    expect(b.getState().n).toBe(1);
  });

  test('throws on unknown store', () => {
    expect(() => dispatch('nope.x', [])).toThrow(/store not found: nope/);
  });
});
