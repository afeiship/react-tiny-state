import { beforeEach, describe, expect, test } from 'vitest';
import { defineStore } from '../src/define';
import { registry } from '../src/store';

beforeEach(() => {
  for (const s of [...registry.values()]) s.dispose();
  registry.clear();
});

describe('defineStore', () => {
  test('registers into registry and returns the handle', () => {
    const s = defineStore({ name: 'd1', state: () => ({ n: 0 }) });
    expect(registry.get('d1')).toBe(s);
    expect(s.getState().n).toBe(0);
  });

  test('rejects non-factory state', () => {
    expect(() => defineStore({ name: 'd2', state: { n: 0 } } as any)).toThrow(/state must be a factory/);
  });

  test('rejects missing name', () => {
    expect(() => defineStore({ state: () => ({ n: 0 }) } as any)).toThrow(/requires name/);
  });

  test('same-name redefinition replaces the old instance', () => {
    const first = defineStore({ name: 'd3', state: () => ({ n: 1 }) });
    const second = defineStore({ name: 'd3', state: () => ({ n: 2 }) });
    expect(registry.get('d3')).toBe(second);
    expect(first.getState().n).toBe(1);
    expect(second.getState().n).toBe(2);
  });
});
