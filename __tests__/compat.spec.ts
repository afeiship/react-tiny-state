import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import '@jswork/next';
import '../src/compat';
import { registry } from '../src/store';

const fn = nx;
beforeEach(() => fn.$resetStore());

describe('compat.$defineStore', () => {
  test('accepts plain object state and legacy action signature', () => {
    fn.$defineStore({
      state: { count: 0 },
      actions: {
        inc(state: any) { fn.$set('counter.count', state.count + 1); },
        sum(_state: any, getters: any, a: number, b: number) { return a + b + getters.double; },
      },
      getters: { double: (state: any) => state.count * 2 },
    }, 'counter');
    expect(fn.$call('counter.inc')).toBeUndefined();
    expect(fn.$get('counter.count')).toBe(1);
    expect(fn.$call('counter.sum', 1, 2)).toBe(5);
  });

  test('legacy action mutating its first argument commits the change', () => {
    fn.$defineStore({
      state: { profile: null as any },
      actions: {
        setProfile(state: any, getters: any, profile: any) {
          state.profile = profile;
          return getters.isLogin;
        },
        whoami() { return this.profile?.login; },
      },
      getters: { isLogin: (state: any) => !!state.profile?.login },
    }, 'user');
    expect(fn.$call('user.setProfile', { login: 'afei' })).toBe(true);
    expect(fn.$get('user.profile')).toEqual({ login: 'afei' });
    expect(fn.$call('user.whoami')).toBe('afei');
  });

  test('mixed writes: $set inside the action survives, view writes commit', () => {
    fn.$defineStore({
      state: { count: 0, profile: null as any },
      actions: {
        both(state: any) {
          fn.$set('mixed.count', 7);
          state.profile = { login: 'x' };
        },
      },
    }, 'mixed');
    fn.$call('mixed.both');
    expect(fn.$get('mixed.count')).toBe(7);
    expect(fn.$get('mixed.profile')).toEqual({ login: 'x' });
  });

  test('returns the original descriptor and keeps optional name', () => {
    const desc = { state: { n: 0 } };
    expect(fn.$defineStore(desc)).toBe(desc);
    expect(fn.$get()).toEqual({});
  });
});

describe('compat.$set/$get', () => {
  test('$set on module root replaces the module (v2 semantics)', () => {
    fn.$defineStore({ state: { a: 1, b: 2 } }, 'm');
    fn.$set('m', { a: 9 });
    expect(fn.$get('m')).toEqual({ a: 9 });
  });

  test('$set on unknown module is silent', () => {
    expect(() => fn.$set('ghost.x', 1)).not.toThrow();
  });

  test('$get prefers getter on second segment and supports default value', () => {
    fn.$defineStore({
      state: { profile: null as any },
      getters: { isLogin: (state: any) => !!state.profile },
    }, 'u');
    expect(fn.$get('u.isLogin')).toBe(false);
    expect(fn.$get('u.missing', 'dv')).toBe('dv');
  });

  test('$set inside a watcher does not stack notifications', () => {
    const log: string[] = [];
    fn.$defineStore({
      state: { a: 0, b: 0 },
      watch: {
        a: (nv: number) => {
          log.push('a' + nv);
          fn.$set('w.b', nv);
        },
        b: (nv: number) => { log.push('b' + nv); },
      },
    }, 'w');
    fn.$set('w.a', 2);
    expect(log).toEqual(['a2', 'b2']);
  });
});

describe('compat.$resetStore', () => {
  test('drops every store and registration', () => {
    fn.$defineStore({ state: { n: 1 } }, 'z');
    expect(registry.size).toBe(1);
    fn.$resetStore();
    expect(registry.size).toBe(0);
    expect(fn.$get('z.n', 'none')).toBe('none');
  });
});

describe('compat.$use rebinding', () => {
  test('follows a redefined store instead of staying bound to the disposed one', () => {
    fn.$defineStore({ state: { v: 'old' } }, 'rebind');
    const { result } = renderHook(() => fn.$use('rebind.v'));
    expect(result.current).toBe('old');

    // 同名重定义 = 旧实例被 dispose、新实例注册（HMR / 测试隔离的常见链路）
    act(() => {
      fn.$defineStore({ state: { v: 'new' } }, 'rebind');
      fn.$set('rebind.v', 'newer');
    });
    expect(result.current).toBe('newer');
  });
});


describe('compat v2 semantics', () => {
  test('$set on a module root replaces the whole module (dropping keys)', () => {
    fn.$defineStore({ state: { a: 1, b: 2 } }, 'rep');
    fn.$set('rep', { a: 9 });
    expect(fn.$get('rep')).toEqual({ a: 9 });
  });

  test('$resetStore drops watchers (v2 contract)', () => {
    const cb = vi.fn();
    fn.$defineStore({ state: { n: 0 }, watch: { n: cb } }, 'dropw');
    fn.$set('dropw.n', 1);
    expect(cb).toHaveBeenCalledTimes(1);
    fn.$resetStore();
    expect(registry.size).toBe(0);
  });
});
