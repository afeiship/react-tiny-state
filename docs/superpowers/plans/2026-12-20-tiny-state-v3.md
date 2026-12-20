# react-tiny-state v3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 v2 的路径式全局 store 重写为「不可变写 + store handle 主 API + per-store 通知」，同时保留 `nx.$*` 兼容层并让现有两个测试文件原样通过。

**Architecture:** `src/store.ts` 持有每个 store 的 state 与版本号，写入经 `set`/`setPath` 生成新引用并进入 dirty 集合，由全局 drain 循环按批次排空；getter 按 store 版本缓存并记账跨 store 依赖；`src/react.ts` 用 uSES with-selector 暴露 `useStore`；`src/compat.ts` 只做形状适配，挂回 `nx.$*`。

**Tech Stack:** TypeScript 5、React 18/19（peer）、`use-sync-external-store` shim、`fast-deep-equal`、vitest + @testing-library/react、rslib。

**Spec:** `docs/superpowers/specs/2026-12-19-tiny-state-v3-design.md`

## Assumptions（spec §14 未答复，按文档默认值裁定，review 时可推翻）

1. `$set('mod', obj)` = 浅合并（spec §7.4 / §8.4）；不新增 `replace()`。
2. 异步 action 非事务：`await` 之后的每次写入各自通知、不回滚（spec §8.2）。
3. 兼容层 `$use`：路径带模块名 → 订阅该 store；模块不存在 → 订阅全部 store 并用递增 tick 作快照。
4. 版本按 `3.0.0` 规划（破坏性变更已在 spec §13 列明）；实际发版由用户执行。
5. Vite 插件在库外仓库，本次不修改，只保证 `nx.$defineStore` 调用契约不变。
6. 组件侧用独立导出的 `useStore(store, selector?, isEqual?)`，不给 handle 挂 `store.use`（hook 挂在普通对象上容易被当普通函数调用）。spec §7.1 的 `useStore` 即此函数。
7. spec §10 把 `setImmutable` / `getIn` 放在 `store.ts`；计划拆出 `src/immutable.ts` 以便独立单测（纯函数、无 registry 依赖），`store.ts` 只 import 不重导出。

## Global Constraints

- 运行时依赖只允许 `fast-deep-equal` + `use-sync-external-store`（新增）；禁止 zustand / mobx / valtio / immer。
- `peerDependencies` 保持 `react >=18`，不抬到 19。
- 本仓库 `tsconfig.json` 启用 `verbatimModuleSyntax` 与 `noUnusedParameters`；以 `pnpm typecheck` 通过为准。
- 现有 `__tests__/index.spec.ts` 与 `__tests__/use-hook.spec.tsx` **一行不改**，必须原样通过。
- `src/index.ts` 里的 `declare global { ... }` 块保持字面形式（rslib.config.ts 正则从该文件截取作为 dts footer）。
- 提交信息英文；不 push（用户自行执行）。
- 文档（README / `__sites__` / llms.txt）中文；代码标识符与注释英文。
- 每个测试 `describe` 前清理全局单例：`for (const s of [...registry.values()]) s.dispose(); registry.clear();`

## Review Focus

以下五类是 spec 隐含但用例未必覆盖的输入，各自的测试钉在拥有该代码的任务里：

1. `setPath` 走数组下标（`list.2`）与缺失中间节点：合理预期是复制数组、未触及元素保持原引用，缺失层补成 `{}` —— Task 2。
2. `$set` 写入与原值 deep-equal 的内容（如 `{ a: 123 }` 写入同一位置）：watcher 不得回调，但版本仍推进 —— Task 3。
3. watcher 回调里再次 `set`（reentrant）：合理预期是本次及后续通知都被排空、不递归爆栈、不丢通知 —— Task 3。
4. action 同步段内先写后抛错：合理预期是 store 指回进入前引用、getter 缓存作废、无 pending 残留 —— Task 5。
5. 旧式 action 直接改 `state.key = v` 后 `$call` 返回值与 `$get` 一致：合理预期是返回值来自旧式 live view，提交后 `$get` 能读到 —— Task 8。

---

### Task 1: 工程基座（依赖与严格开关）

**Files:**
- Modify: `package.json`（dependencies / devDependencies）
- Modify: `tsconfig.json`（compilerOptions）

**Interfaces:**
- Produces: 供 Task 7 使用的 `use-sync-external-store/shim/with-selector` 模块与 `@types/use-sync-external-store`。

- [ ] **Step 1: 安装依赖**

Run:
```bash
pnpm add use-sync-external-store
pnpm add -D @types/use-sync-external-store
```
Expected: `package.json` 的 dependencies 出现 `use-sync-external-store`，devDependencies 出现 `@types/use-sync-external-store`；`pnpm-lock.yaml` 更新。

- [ ] **Step 2: 打开严格开关**

`tsconfig.json` 的 `compilerOptions` 增加：
```json
"verbatimModuleSyntax": true,
"noUnusedParameters": true
```

- [ ] **Step 3: 验证现状仍绿**

Run:
```bash
pnpm typecheck
pnpm test
```
Expected: 两条命令均 PASS。若 `verbatimModuleSyntax` 触发存量报错（典型是类型导入没写 `import type`），就地改成 `import type`，仅改报错行。`@jswork/next` 的声明用 `export =`，在本仓库只允许以副作用形式 `import '@jswork/next'`（现有代码已是如此）；如果出现 `TS1479` 类报错，把该文件改成副作用导入而不是关掉开关。

- [ ] **Step 4: Commit**

```bash
git add package.json pnpm-lock.yaml tsconfig.json
git commit -m "chore: add uSES shim dependency and enable strict compiler flags"
```
（若 Step 3 顺带改了 `src/` 或 `__tests__/` 里的类型导入，把这些改动一并 `git add`。）

---

### Task 2: 不可变路径写入（`setImmutable` / `getIn`）

**Files:**
- Create: `src/immutable.ts`
- Test: `__tests__/immutable.spec.ts`

**Interfaces:**
- Produces:
  - `setImmutable(node: any, path: string[], value: any): any` —— 空 path 返回 `value`；只克隆经过的层
  - `getIn(obj: any, path: string[]): any` —— 逐段取值，缺失返回 `undefined`
  - `isPlainObject(o: any): boolean`

- [ ] **Step 1: 写失败测试**

```ts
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
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- __tests__/immutable.spec.ts`
Expected: FAIL —— `Failed to resolve import "../src/immutable"`。

- [ ] **Step 3: 实现 `src/immutable.ts`**

签名如上。实现要点：`isPlainObject` 用原型判断（`Object.prototype` 或 `null`）；`setImmutable` 递归逐层浅拷贝，数组用 `[...node]` 并以 `+key` 作下标，对象用 `{ ...node }`；遇到既非 plain object 也非数组的已存在节点抛 `setImmutable: cannot descend into non-plain value at "<key>"`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- __tests__/immutable.spec.ts`
Expected: PASS（6 条）。

- [ ] **Step 5: Commit**

```bash
git add src/immutable.ts __tests__/immutable.spec.ts
git commit -m "feat: add immutable path writes with structural sharing"
```

---

### Task 3: Store 核心（state / 版本 / 写入 / 订阅 / drain / watcher）

**Files:**
- Create: `src/store.ts`
- Modify: `src/types.ts`（新增 `StoreDef` / `GetterHelper` / `ActionCtx`，保留 `StoreModuleDef` 直到 Task 9 删除）
- Test: `__tests__/store.spec.ts`

**Interfaces:**
- Consumes: `setImmutable`、`getIn`（Task 2）
- Produces（后续任务依赖这些精确签名）:
  - `export type GetterHelper = { get(name: string): any; of(mod: string): { state(): any; get(name: string): any } }`（Task 4 才完整实现，本任务先给 `readGetter` 抛 `not implemented`）
  - `export class Store<S extends object = any>`，字段 `name: string`、`state: S`、`version: number`
  - `getState: () => S`（箭头函数字段，稳定引用）
  - `set(patch: Partial<S> | ((prev: S) => Partial<S>)): void`
  - `setPath(path: string, value: any): void`
  - `subscribe(l: () => void): () => void`
  - `flush(): void`
  - `export const registry: Map<string, Store>`
  - `export function batch<T>(fn: () => T): T`
  - 类型 `StoreDef` / `GetterHelper` / `ActionCtx`（定义在 `src/types.ts`）

注意：`src/store.ts` 本任务先只实现 state 部分；getter/action 相关成员在 Task 4、5 追加，`dispose`/`reset` 在 Task 6 追加。

- [ ] **Step 1: 写失败测试**

```ts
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
    s.subscribe(() => { seen.push('a'); throw new Error('boom'); });
    s.subscribe(() => { seen.push('b'); });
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
    batch(() => { a.set({ x: 1 }); a.set({ x: 2 }); b.set({ y: 1 }); });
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
    s.set({ child: { n1: { a: 123 } } });        // deep-equal, key changed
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
        a: (nv: number) => { log.push(['a', nv]); s.set({ b: nv * 10 }); },
        b: (nv: number) => { log.push(['b', nv]); },
      },
    });
    s.set({ a: 1 });
    expect(log).toEqual([['a', 1], ['b', 10]]);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- __tests__/store.spec.ts`
Expected: FAIL —— `Failed to resolve import "../src/store"`。

- [ ] **Step 3: 实现 `src/store.ts`（本任务范围）**

实现要点（按顺序）：

0. 先在 `src/types.ts` 追加（`store.ts` 从该文件导入）：
```ts
export type GetterHelper = {
  get(name: string): any;
  of(mod: string): { state(): any; get(name: string): any };
};
export type ActionCtx<S = any> = {
  state: S;
  getters: Record<string, any>;
  set(patch: Partial<S> | ((prev: S) => Partial<S>)): void;
  setPath(path: string, value: any): void;
  call(path: string, ...args: any[]): any;
};
export type StoreDef<S = any, G = any, A = any> = {
  name: string;
  state: () => S;
  getters?: Record<string, (state: S, helper: GetterHelper) => any>;
  actions?: Record<string, (ctx: ActionCtx<S>, ...args: any[]) => any>;
  watch?: Record<string, (nv: any, ov: any) => void>;
};
```
1. 模块级：`export const registry = new Map<string, Store>();`；`let batchDepth = 0; let flushing = false; const dirty = new Set<Store>();`
2. `export function maybeDrain()`：`batchDepth > 0 || flushing || dirty.size === 0` 直接返回；否则 `flushing = true`，`while (dirty.size)` 取一个 store 出队并 `s.flush()`，`finally { flushing = false }`。
3. `export function batch<T>(fn: () => T): T`：`batchDepth++`，`try { return fn() } finally { batchDepth--; if (batchDepth === 0) maybeDrain(); }`。
4. `class Store<S extends object = any>`：构造参数 `def: StoreDef`，在 `this.def = def` 后取 `this.name = def.name`；`this.state = def.state()`、`this.version = 0`、`this.watchers = Object.entries(def.watch ?? {}).map(([p, cb]) => ({ path: p.split('.'), cb }))`。
5. `getState = (): S => this.state;`
6. `set`：函数式 patch 在 commit 时求值；`const before = this.state; this.state = { ...this.state, ...p }; this.commit(before, Object.keys(p));`
7. `setPath`：`const keys = path.split('.'); const before = this.state; this.state = setImmutable(this.state, keys, value); this.commit(before, [keys[0]]);`
8. 私有 `commit(before, keys)`：`this.version++`；`pendingBefore === null` 时置为 `before`；keys 进 `pendingKeys`；`dirty.add(this)`；`maybeDrain()`。
9. `flush()`：先 `const before = pendingBefore ?? state; const keys = pendingKeys;`，再清 `pendingBefore = null`、`pendingKeys = new Set()`；然后 `try { for (const w of [...this.watchers]) { if (!keys.has(w.path[0])) continue; const ov = getIn(before, w.path); const nv = getIn(this.state, w.path); if (!deepEqual(ov, nv)) w.cb(nv, ov); } } finally { for (const l of [...this.listeners]) l(); }`。watcher 比对用 `deepEqual`（`fast-deep-equal`）。
10. `subscribe = (l) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; }`
11. `dispose()`：本任务先实现为 `this.listeners.clear(); this.watchers.length = 0; registry.delete(this.name);`（`reset` 留给 Task 6）。
12. watcher 循环用 `try { ... } finally` 包住，保证**先跑完所有 watcher，再通知 listener**；listener 循环写成 `for (const l of [...this.listeners]) { try { l(); } catch (e) { /* 单条抛错不阻断其余 */ } }`（测试 `listener throwing does not prevent the rest` 要求 seen === ['a','b']）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- __tests__/store.spec.ts`
Expected: PASS（8 条）。

- [ ] **Step 5: Commit**

```bash
git add src/store.ts __tests__/store.spec.ts
git commit -m "feat: add store core with immutable writes, per-store listeners and drain loop"
```

---

### Task 4: getter 缓存与跨模块依赖记账

**Files:**
- Modify: `src/store.ts`（追加 getter 相关成员）
- Test: `__tests__/getter-cache.spec.ts`

**Interfaces:**
- Consumes: Task 3 的 `Store`、`registry`
- Produces:
  - `Store.get(name: string): any` —— 读缓存 getter
  - `Store.readGetter(name: string, reader?: Store): any`
  - `Store.getterView(): Record<string, any>` —— 普通对象（非 Proxy），值走缓存
  - `Store.helper(): GetterHelper`
  - `GetterHelper.of(mod).state()` / `.get(name)` 会记录 `(targetStore, version)` 到当前计算中的条目

- [ ] **Step 1: 写失败测试**

```ts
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
    const s = mk('c1', { state: () => ({ list: [1, 2, 3] }), getters: { active: (st: any) => st.list.filter((x: number) => x > 1) } });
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
    const s = mk('c4', { state: () => ({ n: 1 }), getters: { loop: (st: any, h: any) => h.get('loop') } });
    expect(() => s.get('loop')).toThrow(/circular getter/);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- __tests__/getter-cache.spec.ts`
Expected: FAIL —— `s.get is not a function`。

- [ ] **Step 3: 实现**

在 `Store` 内追加：
- 字段 `private getterCache = new Map<string, { value: any; version: number; deps: Map<Store, number> }>();`、`private computing: GetterEntry | null = null;`、`private computingNames = new Set<string>();`、`private getterObj: Record<string, any> | null = null;`
- `readGetter(name, reader?)`：**先**判断 `this.computingNames.has(name)`，命中则抛 `circular getter: <name>`（顺序必须在缓存命中之前，否则递归会读到刚写入缓存里的 `undefined` 条目而静默返回）。随后命中条件 = `hit.version === this.version && depsValid(hit)`，命中时 `recordDep(reader, this)` 并返回 `hit.value`。未命中：建条目（`version = this.version`、空 deps）、`getterCache.set`、记入 `computingNames`、切换 `computing`、调 `def.getters[name](this.state, this.helper())`，`finally` 还原 `computing` 并删除 name。
- `helper()` 返回 `{ get: (n) => this.readGetter(n), of: (mod) => { const other = registry.get(mod); if (!other) throw new Error('unknown store: ' + mod); return { state: () => { recordDep(this, other); return other.state; }, get: (g) => other.readGetter(g, this) }; } }`
- `getterView()`：`Object.keys(def.getters ?? {})` 逐个 `Object.defineProperty(o, k, { enumerable: true, get: () => this.readGetter(k) })`，缓存到 `getterObj`。
- 模块级 `recordDep(reader: Store | undefined, target: Store)`：若 `reader?.computing` 存在，执行 `reader.computing.deps.set(target, target.version)`；模块级 `depsValid(e)` 遍历比较。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- __tests__/getter-cache.spec.ts`
Expected: PASS（4 条）。

- [ ] **Step 5: Commit**

```bash
git add src/store.ts __tests__/getter-cache.spec.ts
git commit -m "feat: cache getters per version with cross-store dependency tracking"
```

---

### Task 5: action ctx、`call` 与同步回滚、`dispatch`

**Files:**
- Modify: `src/store.ts`
- Test: `__tests__/action.spec.ts`

**Interfaces:**
- Consumes: Task 3 的 `batch` / `maybeDrain` / `dirty`；Task 4 的 `getterView`
- Produces:
  - `Store.call(actionName: string, args: any[]): any`
  - `export function dispatch(path: string, args: any[]): any` —— `'mod.action'`
  - `ActionCtx` 形状：`{ state: S; getters: Record<string, any>; set; setPath; call }`

- [ ] **Step 1: 写失败测试**

```ts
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
        add(ctx: any, by: number) { ctx.set({ n: ctx.state.n + by }); return ctx.getters.double; },
      },
    });
    expect(s.call('add', [3])).toBe(6);
    expect(s.getState().n).toBe(3);
  });

  test('multiple writes inside one action produce a single notification', () => {
    const s = mk('a2', {
      state: () => ({ n: 0, tag: '' }),
      actions: {
        run(ctx: any) { ctx.set({ n: 1 }); ctx.setPath('tag', 'x'); ctx.set({ n: 2 }); },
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
        boom(ctx: any) { ctx.set({ n: 5 }); throw new Error('boom'); },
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
          ctx.set({ phase: 'loading' });          // sync segment, batched with the call
          await Promise.resolve();
          ctx.set({ n: 1 });                       // separate commit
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
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- __tests__/action.spec.ts`
Expected: FAIL —— `s.call is not a function`。

- [ ] **Step 3: 实现**

- `private actionCtx()`：懒建缓存对象。`state` 用 getter（`get state() { return this.state; }`）；`getters` 用 `this.getterView()`；`set` / `setPath` 直接转发；`call: (path, ...args) => dispatch(path, args)`。旧式 action 不走这里，见 Task 8 的 `legacyCall`。
- `call(actionName, args)`：`fn = def.actions?.[actionName]`，缺失抛 `action not found: <name>.<actionName>`；记录 `before = this.state`；`batchDepth++`；`try { return fn(this.actionCtx(), ...args) } catch (e) { this.state = before; this.version++; this.getterCache.clear(); this.pendingBefore = null; this.pendingKeys.clear(); dirty.delete(this); throw e; } finally { batchDepth--; if (batchDepth === 0) maybeDrain(); }`
- `declare function` 语义：如果 action 返回 Promise，catch 不会等到 reject 之后再回滚，这是 spec §8.2 的「异步非事务」；**不需要**额外判 Promise 分支。
- `export function dispatch(path, args)`：按 `.` 拆成两段，`registry.get(mod)` 缺失抛 `store not found: <mod>`，返回 `s.call(action, args)`。
- 导出 `batchDepth` 的递增不能直接写：`batchDepth` 是模块级 `let`，在 class 方法里可访问，无需导出。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- __tests__/action.spec.ts`
Expected: PASS（7 条）。

- [ ] **Step 5: Commit**

```bash
git add src/store.ts __tests__/action.spec.ts
git commit -m "feat: add action ctx with batching, sync rollback and cross-store dispatch"
```

---

### Task 6: `reset` / `dispose` / `hasGetter`

**Files:**
- Modify: `src/store.ts`
- Test: `__tests__/lifecycle.spec.ts`

**Interfaces:**
- Consumes: Task 3–5 的 `Store`
- Produces:
  - `Store.reset(initial?: Partial<S>): void` —— 恢复 `def.state()` 并合并 initial；`version++`；清 getter 缓存与 pending；保留 watchers
  - `Store.dispose(): void` —— 清 listeners、清 watchers、从 registry 删除
  - `Store.hasGetter(name: string): boolean`

- [ ] **Step 1: 写失败测试**

```ts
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
    expect(cb).toHaveBeenCalledTimes(2);      // 不叠加：仍然只多 1 次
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
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- __tests__/lifecycle.spec.ts`
Expected: FAIL —— `s.reset is not a function`。

- [ ] **Step 3: 实现**

- `reset(initial?)`：`this.state = { ...def.state(), ...initial }`；`this.version++`；`this.getterCache.clear()`；`this.pendingBefore = null; this.pendingKeys.clear();`；`for (const l of [...this.listeners]) l()`（watcher 不动，来自 def）。
- `dispose()`：`this.listeners.clear(); this.watchers.length = 0; registry.delete(this.name);`（Task 3 里已有一版，这里确认与 reset 的分工；`name` 已在构造中保存）。
- `hasGetter(name)`：`Object.prototype.hasOwnProperty.call(def.getters ?? {}, name)`。为此在构造里保存 `this.def`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- __tests__/lifecycle.spec.ts`
Expected: PASS（6 条）。

- [ ] **Step 5: Commit**

```bash
git add src/store.ts __tests__/lifecycle.spec.ts
git commit -m "feat: add reset, dispose and hasGetter"
```

---

### Task 7: `defineStore` 工厂与 `useStore` hook

**Files:**
- Create: `src/define.ts`
- Create: `src/react.ts`
- Test: `__tests__/define.spec.ts`
- Test: `__tests__/use-store.spec.tsx`

**Interfaces:**
- Consumes: Task 3–6 的 `Store`、`registry`
- Produces:
  - `defineStore<S, G, A>(def: StoreDef<S, G, A>): Store<S>` —— `state` 非函数抛错；`name` 缺失抛错；同名先 `dispose` 再注册
  - `export type StoreHandle<S> = Store<S>`（spec 用 `StoreHandle` 命名，二者同一个类）
  - `useStore<S, T>(store, selector?, isEqual?): T`

- [ ] **Step 1: 写失败测试**

```ts
// __tests__/define.spec.ts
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
    expect(() => defineStore({ name: 'd2', state: { n: 0 } as any })).toThrow(/state must be a factory/);
  });

  test('rejects missing name', () => {
    expect(() => defineStore({ state: () => ({ n: 0 }) } as any)).toThrow(/requires name/);
  });

  test('same-name redefinition replaces the old instance', () => {
    const first = defineStore({ name: 'd3', state: () => ({ n: 1 }) });
    const second = defineStore({ name: 'd3', state: () => ({ n: 2 }) });
    expect(registry.get('d3')).toBe(second);
    expect(first.getState().n).toBe(1);           // 旧实例仍可用，但不在 registry
    expect(second.getState().n).toBe(2);
  });
});
```

```tsx
// __tests__/use-store.spec.tsx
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
      return useStore(s, (st) => st.list.filter((x) => x > 1));
    });
    expect(result.current).toEqual([2, 3]);
    expect(s.get('active')).toBe(s.get('active'));
    // 内容相同的写入也会产生新 state 引用 → 通知 → 重渲染一次；断言的是「不会无限循环」，不是「不重渲染」。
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
      actions: { run(ctx: any) { ctx.set({ n: 1 }); ctx.setPath('tag', 'x'); ctx.set({ n: 3 }); } },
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
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- __tests__/define.spec.ts __tests__/use-store.spec.tsx`
Expected: FAIL —— `Failed to resolve import "../src/define"`。

- [ ] **Step 3: 实现**

`src/define.ts`：校验 `typeof def.state === 'function'`（否则抛 `state must be a factory: state: () => ({ ... })`）；校验 `def.name`（否则抛 `defineStore requires name`）；`registry.get(name)?.dispose()` 后 `new Store(def)`、`registry.set(name, store)`、返回 store。

`src/react.ts`：
```ts
import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/shim/with-selector';
import type { Store } from './store';

const identity = <T,>(s: T) => s;

export function useStore<S extends object, T = S>(
  store: Pick<Store<S>, 'subscribe' | 'getState'>,
  selector?: (s: S) => T,
  isEqual?: (a: T, b: T) => boolean,
): T {
  return useSyncExternalStoreWithSelector(
    store.subscribe,
    store.getState,
    store.getState,
    selector ?? (identity as (s: S) => T),
    isEqual,
  );
}
```
注意 `store.getState` 必须是箭头函数字段（Task 3 已保证），否则 `this` 丢失。若 `verbatimModuleSyntax` 下 shim 路径报类型错误，改从 `use-sync-external-store/with-selector` 导入同名函数（ESM 构建，API 一致）。

第三个参数（server snapshot）传 `store.getState` 而不是 `() => undefined`：SSG 渲染时读真实初值，与水合后一致。本仓库不测 SSR（jsdom 环境无法覆盖 SSG），该行为由 spec §8.6 约束，不做额外断言。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- __tests__/define.spec.ts __tests__/use-store.spec.tsx`
Expected: PASS（8 条）。

- [ ] **Step 5: Commit**

```bash
git add src/define.ts src/react.ts __tests__/define.spec.ts __tests__/use-store.spec.tsx
git commit -m "feat: add defineStore factory and useStore hook with selector support"
```

---

### Task 8: `nx.$*` 兼容层

**Files:**
- Create: `src/compat.ts`
- Modify: `src/store.ts`（追加 legacy action view，供旧式 `state.profile = x` 写法）
- Test: `__tests__/compat.spec.ts`

**Interfaces:**
- Consumes: `Store` / `registry` / `dispatch` / `batch` / `defineStore` / `useStore` / `camelize` / `resolveModuleNameFromPath`
- Produces（挂到全局 `nx` 上）：`$defineStore`、`$registerStores`、`$get`、`$set`、`$call`、`$use`、`$resetStore`

**关键点：旧式 action 的 `this` 与首参必须是「可写的 live view」**。v2 里 `state.profile = profile` 直接改对象且立刻可读；v3 的 state 是不可变引用，若直接传 `this.state`，赋值会写到被丢弃的对象上。做法：给旧式 action 传一个浅拷贝 `view = { ...state }` 并 `fn.call(view, view, getters, ...args)`；调用结束后若 `view` 与 `state` 的 key 集合/值有差异，用 `this.set(view)` 提交。这样 `api.$call` 里三条测试（首参写入、`this.profile.login`、返回值）才能同时成立。

- [ ] **Step 1: 写失败测试**

```ts
import { beforeEach, describe, expect, test } from 'vitest';
import '@jswork/next';
import '../src';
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
  test('$set on module root is a shallow merge', () => {
    fn.$defineStore({ state: { a: 1, b: 2 } }, 'm');
    fn.$set('m', { a: 9 });
    expect(fn.$get('m')).toEqual({ a: 9, b: 2 });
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
        a: (nv: number) => { log.push('a' + nv); fn.$set('w.b', nv); },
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
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- __tests__/compat.spec.ts`
Expected: FAIL —— `compat.$defineStore` 用例里 `fn.$call('counter.inc')` 报 `action not found`（当前 `src/index.ts` 仍是 v2 实现，且 `$defineStore` 未适配旧签名）。

- [ ] **Step 3: 实现**

`src/store.ts` 追加 `legacyCall(actionName: string, args: any[]): any`：
1. 取 `fn`，缺失抛与 `call` 相同的错误。
2. `const view: any = { ...this.state };`
3. legacy getters **必须**读 view 而不是 `this.state`：`const getters = this.legacyGetterView(view)`，其中对每个 decl 的 getter 执行 `def.getters[k]({ ...this.state, ...view }, this.helperOf(this))`。若直接用 `getterView()`，`state.profile = x` 之后 `getters.isLogin` 会读到旧 state 返回 `false`（现有契约测试 `returns true` 会失败）。
4. 记录 `entry = { ...view }`（进入时的快照）。按**这次 action 实际改动的 key** 提交，且放在 `finally` 里（**action 抛错也要提交**，与 v2 的就地修改语义一致）：
   结构：`batchDepth++; try { return fn.call(view, view, getters, ...args); } finally { const patch: any = {}; for (const k of Object.keys(view)) if (!Object.is(view[k], entry[k])) patch[k] = view[k]; if (Object.keys(patch).length) this.set(patch); batchDepth--; if (batchDepth === 0) maybeDrain(); }`
   **不能**用「view 与 this.state 不同就提交 view」的写法：action 里若同时调了 `nx.$set('mod.x', v)`，state 已是新值而 view 仍是旧值，整份提交会把 `$set` 的结果回滚掉（`legacy action` 混合写法的测试会失败）。
5. `finally { batchDepth--; if (batchDepth === 0) maybeDrain(); }`；返回第 4 步的 `out`。

已知限制（写进 README 的兼容层段落）：legacy action **只能给顶层 key 赋值**（`state.profile = x`）。写 `state.child.a = 1` 会就地改到与初始字面量共享的嵌套对象，v3 不拦截也不克隆；这类改法请迁移到 `ctx.setPath`。

`src/compat.ts`：
```ts
import '@jswork/next';
import { dispatch, registry } from './store';
import { getIn } from './immutable';
import { defineStore } from './define';
import { useStore } from './react';
import { camelize, resolveModuleNameFromPath } from './utils';

// nx 由 @jswork/next 挂在 globalThis；类型增强见 NxStatic
declare const nx: any;
```
- `$defineStore(desc, autoName?)`：`name = desc.name ?? autoName`；`state` 非函数则包成工厂；调 `defineStore`（把 `actions` 原样作为 legacy 函数传入，Store 不直接执行它们）；若 `desc.actions` 存在，`legacyActions.set(name, new Set(Object.keys(desc.actions)))`；返回原 `desc`（无 name 时不注册，与 v2 一致）。模块级声明 `const legacyActions = new Map<string, Set<string>>();`。
- `$registerStores(modules)`：遍历路径，`rawName = resolveModuleNameFromPath(path)`，`desc = mod.default ?? mod`，`$defineStore(desc, desc.name ?? rawName)`，结果 key 用 `camelize(desc.name ?? rawName)`。
- `$get(path?, dv?)`：无 path → `Object.fromEntries([...registry].map(([k, s]) => [k, s.getState()]))`；两段路径且第二段 `hasGetter` → `store.get(second)`；否则 `getIn(store.getState(), rest)`，**只有 `undefined` 才回退到 `dv`**（`null` 原样返回，与 v2 的 `nx.get` 一致）：`return v === undefined ? dv : v`。
- `$set(path, value)`：一段 → `store.set(value)`（浅合并）；多段 → `store.setPath(rest.join('.'), value)`；store 不存在静默返回。
- `$call(path, ...args)`：`dispatch`，但需区分 legacy action：`legacyActions.get(mod)?.has(action) ? store.legacyCall(action, args) : store.call(action, args)`。
- `$use(path, dv?)`：`mod = path.split('.')[0]`、`store = registry.get(mod)`。快照函数 `snap = () => { if (!store) return undefined; const rest = path.split('.').slice(1); const v = rest.length === 1 && store.hasGetter(rest[0]) ? store.get(rest[0]) : getIn(store.getState(), rest); return v === undefined ? dv : v; }`。**回退条件只认 `undefined`**，与 `nx.get` 一致；用 `??` 会把 `null` 误判成缺失（现有 `use-hook` 契约测试里 `counter.nope` 用 `'fallback'` 不受影响，但 `profile: null` 的路径会坏）。`useStore({ subscribe: store ? store.subscribe : allSubscribe, getState: snap })`；`allSubscribe` 为模块级函数（订阅时对当前 registry 逐个 `subscribe`，返回的退订函数逐个调用）。
- `$resetStore()`：`for (const s of [...registry.values()]) s.dispose(); registry.clear(); legacyActions.clear();`

`src/types.ts` 已在 Task 3 Step 3 定义 `StoreDef` / `GetterHelper` / `ActionCtx`，本任务**不要**重复定义；仅在 v2 类型（`StoreModuleDef` / `ActionFn` / `GetterFn`）上标注 `@deprecated`，删除动作留给 Task 9。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- __tests__/compat.spec.ts`
Expected: PASS（9 条）。

- [ ] **Step 5: 跑全量测试（含两个存量契约文件）**

Run: `pnpm test`
Expected: PASS，包含 `__tests__/index.spec.ts` 与 `__tests__/use-hook.spec.tsx` 原样通过。若失败，修 `compat.ts` 而不是改这两个文件。

- [ ] **Step 6: Commit**

```bash
git add src/compat.ts src/types.ts src/store.ts __tests__/compat.spec.ts
git commit -m "feat: add nx.\$* compatibility layer with legacy action adaptation"
```

---

### Task 9: 入口重写（导出 + `declare global` + 删除 v2 实现）

**Files:**
- Modify: `src/index.ts`（整体重写）
- Modify: `src/store.ts`（导出上文未导出的类型）
- Test: `__tests__/v3.spec.tsx`（spec §12 的 6 条验收用例）

**Interfaces:**
- Consumes: 全部前序任务
- Produces: 包入口导出 `defineStore` / `useStore` / `batch` / `dispatch` / `registry` / `Store` 类型 / `StoreDef` 类型；`nx.$*` 由 `import './compat'` 副作用挂载

- [ ] **Step 1: 写验收用例**

```tsx
// __tests__/v3.spec.tsx —— 6 条用例对应 spec §12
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
    const { result } = renderHook(() => useStore(st, (s) => s.list.filter((x) => x > 1)));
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
    batch(() => { a.set({ x: 1 }); a.set({ x: 2 }); b.set({ y: 1 }); });
    expect(na).toHaveBeenCalledTimes(1);
    expect(nb).toHaveBeenCalledTimes(1);
    expect(a.getState()).toEqual({ x: 2 });
  });

  test('4. an action with three writes renders once', () => {
    const st = defineStore({
      name: 'v4',
      state: () => ({ count: 0, tag: '' }),
      actions: {
        bump(ctx: any, n: number) { ctx.set({ count: ctx.state.count + n }); ctx.setPath('tag', 'x'); ctx.set({ count: ctx.state.count + 1 }); },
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
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- __tests__/v3.spec.tsx`
Expected: FAIL —— `defineStore` 不是 `../src` 的导出。

- [ ] **Step 3: 重写 `src/index.ts`**

```ts
import './compat';                          // 副作用：挂载 nx.$*
import { registry, batch, dispatch } from './store';
import { defineStore } from './define';
import { useStore } from './react';

export { defineStore, useStore, batch, dispatch, registry };
export { Store } from './store';
export type { StoreDef, GetterHelper, ActionCtx } from './types';

declare global {
  interface NxStatic {
    $defineStore(inDescriptor: any, inAutoName?: string): any;
    $registerStores(inModules: Record<string, any>): Record<string, any>;
    $get(inPath?: string, inDefault?: any): any;
    $set(inPath: string, inValue: any): void;
    $call(inPath: string, ...inArgs: any[]): any;
    $use(inPath: string, inDefault?: any): any;
    $resetStore(): void;
  }
}
```

约束：`declare global { ... }` 必须保持这段字面（`rslib.config.ts` 正则 `declare global \{\n[\s\S]*?\n\}` 从本文件截取）。`import './compat'` 必须留在第一行，保证 `compat.ts` 的 `declare const nx: any` 在模块执行时已能从全局取到。

同时删除 v2 遗留代码：`src/index.ts` 里原 `globalState` / `listeners` / `moduleRegistry` / `registerModule` / `getModuleGetters` / `notify` / `subscribe` 全部删除；`import 'react'`、`import deepEqual` 一行不留。`src/types.ts` 里 v2 的 `StoreModuleDef` / `ActionFn` / `GetterFn` 删除（`Watcher` 保留给新 `StoreDef` 复用或直接内联，二者择一，不留重复定义）。

- [ ] **Step 4: 跑验收测试**

Run: `pnpm test -- __tests__/v3.spec.tsx`
Expected: PASS（6 条）。

- [ ] **Step 5: 全量测试 + 类型检查 + 构建**

Run:
```bash
pnpm test
pnpm typecheck
pnpm build
```
Expected: 三条全绿；`dist/` 生成 `index.mjs` / `index.cjs` / `index.d.ts`，且 `dist/index.d.ts` 尾部含 `declare global` 块。

再跑一条产物冒烟（确认 CJS 产物不是空对象，防止 `type: module` + 后缀问题复发）：
```bash
node -e "const m=require('./dist/index.cjs'); console.log(Object.keys(m))"
```
Expected: 输出包含 `defineStore`、`useStore`、`batch`、`dispatch`、`registry`。

- [ ] **Step 6: Commit**

```bash
git add src/index.ts src/store.ts src/types.ts __tests__/v3.spec.tsx
git commit -m "refactor: rewrite entry as v3 exports, drop v2 global store implementation"
```

---

### Task 10: 文档与示例同步（README / llms.txt / `__sites__`）

**Files:**
- Modify: `README.md`
- Modify: `llms.txt`
- Modify: `__sites__/_meta.json`（若新增页面）
- Create: `__sites__/v3.mdx`（迁移与新 API）
- Modify: `__sites__/*.mdx` 中旧写法示例

**Interfaces:** 无代码接口。约束：示例必须与真实导出一致；`__sites__/_demos/` 的新组件仍走 `Stage` 包裹，模块名用 `demoXxx`。

- [ ] **Step 1: README**

- features 段改为「不可变写 + store handle + `nx.$*` 兼容层」三条。
- usage 段给两条路径：主 API（`defineStore` / `useStore` / `store.call`）与兼容层（`nx.$*`）。
- 增加「从 v2 迁移」表，内容取自 spec §13。
- 保留 installation（新增无需用户安装 `use-sync-external-store`，它是库的直接依赖）。

- [ ] **Step 2: llms.txt**

- Source 段列出 `src/define.ts`、`src/store.ts`、`src/react.ts`、`src/compat.ts`、`src/immutable.ts`。
- Examples 段换成 v3 写法；旧写法统一标注「兼容层」。

- [ ] **Step 3: 文档站**

- 新增 `__sites__/v3.mdx`：v3 主 API 表 + 迁移映射表。
- `__sites__/api.mdx`、`store-modules.mdx`、`actions.mdx`、`getters.mdx`、`use-hook.mdx`：把所有示例切到 v3 写法；每个页面末尾保留一段「兼容层写法」折叠块。
- `__sites__/_demos/` 里读 store 的组件改成 `useStore(storeHandle, selector)`；新增 demo 模块名用 `demoV3Xxx`。
- `__sites__/_meta.json` 加 `v3` 条目。

- [ ] **Step 4: 验证文档构建**

Run: `pnpm docs:build`
Expected: 构建成功，无 SW/`stamp.mjs` 报错；产物里 `v3` 页面存在。

- [ ] **Step 5: Commit**

```bash
git add README.md llms.txt __sites__
git commit -m "docs: document v3 store handle API and v2 migration path"
```
