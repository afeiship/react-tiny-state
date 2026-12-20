# react-tiny-state
> Super simple state management for React apps.

[![version][version-image]][version-url]
[![license][license-image]][license-url]
[![size][size-image]][size-url]
[![download][download-image]][download-url]

不可变写 + store handle + `useSyncExternalStore`：没有 Provider，没有 Context，没有 reducer 模板。组件里用 `useStore(store, selector)` 订阅，React 之外用 `store.getState / set / setPath / call` 读写。旧的 `nx.$*` 路径 API 保留为兼容层。

在线文档与可交互示例：<https://afeiship.github.io/react-tiny-state/>

## features
- 模块作用域的单例 store，`useSyncExternalStore` 订阅，不需要 `Provider` / `Context`。
- 不可变写：`set` / `setPath` 产生新的 state 引用，未触及子树保持原引用（结构共享）。
- 带 selector 的 `useStore`，按切片重渲染；通知按 store 分发，不再全量广播。
- getter 按模块版本缓存，跨模块依赖用 `helper.of` 记账后自动失效。
- per-store watcher，先按变更的顶层 key 过滤再深比较。
- `nx.$defineStore / $get / $set / $call / $use / $resetStore` 全部保留为兼容层。

## installation
```shell
pnpm add @jswork/react-tiny-state @jswork/next
```

`react` / `react-dom`（v18+）为 peer dependencies。`use-sync-external-store` 随本包安装。

## usage

### 1. 定义模块

```ts
// stores/counter.ts
import { defineStore } from '@jswork/react-tiny-state';

export const counter = defineStore({
  name: 'counter',
  state: () => ({ count: 0 }),
  getters: { double: (state) => state.count * 2 },
  actions: {
    inc(ctx, by = 1) {
      ctx.set({ count: ctx.state.count + by });
    },
  },
});
```

`state` 必须是工厂函数；`name` 必填。同名重复 `defineStore` 会替换旧实例（HMR 安全）。

### 2. 组件里订阅

```tsx
import { useStore } from '@jswork/react-tiny-state';
import { counter } from './stores/counter';

function Counter() {
  const count = useStore(counter, (state) => state.count);
  const double = useStore(counter, () => counter.get('double'));

  return <button onClick={() => counter.call('inc', [1])}>{count} / {double}</button>;
}
```

`useStore(store, selector?, isEqual?)` 内部是 `useSyncExternalStoreWithSelector`；不传 selector 时订阅整个 state。

### 3. React 之外读写

```ts
counter.getState().count;
counter.set({ count: 10 });
counter.setPath('nested.value', 1);
await counter.call('someAction', [arg1, arg2]);
```

### 4. 兼容层（v2 写法）

```ts
import '@jswork/next';
import '@jswork/react-tiny-state';

nx.$defineStore({ name: 'theme', state: { primary: 'green' } });
nx.$set('theme.primary', 'red');
nx.$get('theme.primary');
```

`nx.$registerStores(import.meta.glob('./modules/**/*.ts', { eager: true, import: 'default' }))` 仍然可用，按文件路径推断模块名（`member/profile.ts` → `memberProfile`）。兼容层会自动把对象 `state` 包成工厂，并适配旧式 action 签名 `(state, getters, ...args)`。

## api

### 运行时导出

`defineStore` / `useStore` / `batch` / `dispatch` / `registry` / `Store`，以及类型 `StoreDef` / `GetterHelper` / `ActionCtx` / `StoreHandle` / `Watcher`。

```ts
import { batch, defineStore, registry, useStore } from '@jswork/react-tiny-state';
```

### store handle

| 成员 | 说明 |
| --- | --- |
| `getState()` | 当前 state 引用（稳定，可直接作 `getSnapshot`） |
| `get(name)` | 读缓存 getter |
| `set(patch \| (prev) => patch)` | 顶层浅合并 |
| `setPath('a.b.c', v)` | 沿路径结构克隆，仅支持 plain object / Array |
| `call(name, args[])` | 调 action；内部自动 batch，同步失败回滚 |
| `subscribe(l)` | 返回退订函数 |
| `reset(initial?)` | 恢复初值（可带水合数据），保留 watcher |
| `dispose()` | 清 listener / watcher 并移出注册表 |

### action ctx

`actions: { fn(ctx, ...args) }`，`ctx = { state, getters, set, setPath, call }`。同步段多次写入合并为一次通知；`await` 之后每次写入各自提交；同步抛错回滚本 store。

### 兼容层（全局 nx）

| 方法 | 语义 |
| --- | --- |
| `nx.$defineStore(descriptor, autoName?)` | 注册；名字统一 `camelize`；支持对象 state 与旧式 action 签名 |
| `nx.$registerStores(modules)` | 批量注册 glob 映射，返回 `{ 驼峰模块名: descriptor }` |
| `nx.$get(path?, default?)` | 不传 path 返回各模块 state 的快照对象；第二段命中 getter 优先 |
| `nx.$set(path, value)` | 两段以上走 `setPath`；一段走 `set`（浅合并，v2 是替换） |
| `nx.$call(path, ...args)` | 调 action |
| `nx.$use(path, default?)` | React hook，订阅路径值 |
| `nx.$resetStore()` | dispose 所有实例并清空注册表 |

### 从 v2 迁移

见 [docs/superpowers/specs/2026-12-19-tiny-state-v3-design.md](docs/superpowers/specs/2026-12-19-tiny-state-v3-design.md) 的迁移表，或在线文档的「从 v2 迁移」页。要点：

| 旧 | 新 |
| --- | --- |
| `state: { count: 0 }` | `state: () => ({ count: 0 })` |
| `actions: { inc(state, getters, n) {} }` | `actions: { inc(ctx, n) {} }`（删掉 `act()` 适配器） |
| `nx.$use('counter.count')` | `useStore(counter, (s) => s.count)` |
| `nx.$set('mod', obj)` | ⚠ 现在是浅合并；整模块覆盖用 `reset(initial)` |

## 产物

| 文件 | 说明 |
| --- | --- |
| `dist/index.mjs` | ESM |
| `dist/index.cjs` | CJS |
| `dist/index.d.ts` | 单文件声明 |

`react` / `react-dom` / `@jswork/next` 不打进产物。

## license
Code released under [the MIT license](https://github.com/afeiship/react-tiny-state/blob/master/LICENSE.txt).

[version-image]: https://img.shields.io/npm/v/@jswork/react-tiny-state
[version-url]: https://npmjs.org/package/@jswork/react-tiny-state

[license-image]: https://img.shields.io/npm/l/@jswork/react-tiny-state
[license-url]: https://github.com/afeiship/react-tiny-state/blob/master/LICENSE.txt

[size-image]: https://img.shields.io/bundlephobia/minzip/@jswork/react-tiny-state
[size-url]: https://github.com/afeiship/react-tiny-state

[download-image]: https://img.shields.io/npm/dm/@jswork/react-tiny-state
[download-url]: https://www.npmjs.com/package/@jswork/react-tiny-state
