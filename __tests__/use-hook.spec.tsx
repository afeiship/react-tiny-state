import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test } from 'vitest';
import '@jswork/next';
import '../src';

const fn = nx;

describe('hook.$use', () => {
  beforeEach(() => {
    fn.$resetStore();
    fn.$defineStore(
      {
        state: { count: 0, child: { n1: { a: 1 } } },
        getters: { double: (state: any) => state.count * 2 },
        actions: {
          inc(state: any) {
            fn.$set('counter.count', state.count + 1);
          },
        },
      },
      'counter'
    );
  });

  test('reads the current value on first render', () => {
    const { result } = renderHook(() => fn.$use('counter.count'));
    expect(result.current).toBe(0);
  });

  test('re-renders the component when the watched path changes', () => {
    const { result } = renderHook(() => fn.$use('counter.count'));
    act(() => fn.$set('counter.count', 5));
    expect(result.current).toBe(5);
  });

  test('re-renders when a getter result changes', () => {
    const { result } = renderHook(() => fn.$use('counter.double'));
    act(() => fn.$set('counter.count', 3));
    expect(result.current).toBe(6);
  });

  test('re-renders on nested path change', () => {
    const { result } = renderHook(() => fn.$use('counter.child.n1.a'));
    act(() => fn.$set('counter.child.n1.a', 9));
    expect(result.current).toBe(9);
  });

  test('does not re-render when an unrelated path changes', () => {
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return fn.$use('counter.count');
    });
    const before = renders;

    act(() => fn.$set('counter.child.n1.a', 42));
    expect(renders).toBe(before);
  });

  test('re-renders when an action mutates state', () => {
    const { result } = renderHook(() => fn.$use('counter.count'));
    act(() => fn.$call('counter.inc'));
    expect(result.current).toBe(1);
  });

  test('falls back to the default value for unknown paths', () => {
    const { result } = renderHook(() => fn.$use('counter.nope', 'fallback'));
    expect(result.current).toBe('fallback');
  });
});
