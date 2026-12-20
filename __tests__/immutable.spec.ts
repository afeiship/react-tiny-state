import { describe, expect, test } from 'vitest';
import { getIn, setImmutable } from '../src/immutable';

describe('immutable.setImmutable', () => {
  test('clones only the path and shares untouched subtrees', () => {
    const a = { x: 1, meta: { a: 1 }, list: [1, 2, 3] };
    const b = setImmutable(a, ['x'], 2);
    expect(b).not.toBe(a);
    expect(b.x).toBe(2);
    expect(b.meta).toBe(a.meta);
    expect(b.list).toBe(a.list);
  });

  test('creates missing intermediate objects', () => {
    expect(setImmutable({}, ['a', 'b', 'c'], 1)).toEqual({ a: { b: { c: 1 } } });
  });

  test('clones arrays by index and keeps other elements', () => {
    const a = { list: [{ id: 1 }, { id: 2 }] };
    const b = setImmutable(a, ['list', '1', 'id'], 9);
    expect(b).not.toBe(a);
    expect(b.list).not.toBe(a.list);
    expect(b.list[0]).toBe(a.list[0]);
    expect(b.list[1].id).toBe(9);
  });

  test('replaces the root when path is empty', () => {
    expect(setImmutable({ a: 1 }, [], { b: 2 })).toEqual({ b: 2 });
  });

  test('throws when descending into a non-plain value', () => {
    expect(() => setImmutable({ m: new Map() }, ['m', 'k'], 1)).toThrow(/non-plain/);
  });
});

describe('immutable.getIn', () => {
  test('reads nested values and returns undefined on missing', () => {
    const a = { list: [{ id: 1 }] };
    expect(getIn(a, ['list', '0', 'id'])).toBe(1);
    expect(getIn(a, ['list', '9', 'id'])).toBeUndefined();
    expect(getIn(null, ['a'])).toBeUndefined();
  });
});
