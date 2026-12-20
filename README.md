# react-tiny-state
> Super simple state management for React apps.

[![version][version-image]][version-url]
[![license][license-image]][license-url]
[![size][size-image]][size-url]
[![download][download-image]][download-url]

全局单例 store + `useSyncExternalStore`：没有 Provider，没有 Context，没有 reducer 模板。组件里用 `nx.$use(path)` 订阅，React 之外用 `nx.$get / $set / $call` 读写。

在线文档与可交互示例：<https://afeiship.github.io/react-tiny-state/>

## features
- 全局单例 store + `useSyncExternalStore`，不需要 `Provider` / `Context`。
- 模块化：每个模块 = `state` / `getters` / `actions` / `watch`。
- 路径式读写：`nx.$get('user.profile.login')` / `nx.$set('theme.primary', 'red')`。
- 全局注册：`nx.$registerStores(import.meta.glob(...))` 按文件路径自动命名（`member/profile.ts` → `memberProfile`）。
- 全局 API：能力挂在全局 `nx`（来自 `@jswork/next`）上；包另外导出一个可选的 `useStore` hook（带 selector），不需要它时按旧写法用 `nx.$use` 即可。

## installation
```shell
pnpm add @jswork/react-tiny-state @jswork/next
```

`react` / `react-dom`（v18+）为 peer dependencies。

## usage

### 1. 定义模块

```ts
// stores/modules/theme.ts
import '@jswork/react-tiny-state';

export default nx.$defineStore({
  state: {
    primary: 'green',
    child: { n1: { a: 123 } },
  },
  watch: {
    primary: (newValue, oldValue) => console.log('theme primary:', oldValue, '→', newValue),
    'child.n1.a': (newValue, oldValue) => console.log('nested a:', oldValue, '→', newValue),
  },
});
```

```ts
// stores/modules/user.ts
import '@jswork/react-tiny-state';

export default nx.$defineStore({
  name: 'user',
  state: { profile: null, session: null },
  getters: {
    isLogin: (state) => !!state.profile?.login,
  },
  actions: {
    async profile(state, getters, { username }) {
      const res = await fetch(`https://api.github.com/users/${username}`).then((r) => r.json());
      nx.$set('user.profile', res);
    },
  },
});
```

签名是 `nx.$defineStore(descriptor, autoName?)`：`descriptor.name` 优先，其次 `autoName`，都没有则只返回描述符（交给 `$registerStores` 推断）。

### 2. 汇总注册

```ts
// stores/index.ts
import '@jswork/next';
import '@jswork/react-tiny-state';

export const stores = nx.$registerStores(
  import.meta.glob('./modules/**/*.ts', { eager: true, import: 'default' })
);

export default stores;
```

命名规则：剥后缀与末尾 `/index` → 去掉第一段目录 → 多级目录用 `-` 连接 → `camelize`。返回值 key 与 state 里的模块名一致（都是驼峰）。

### 3. 在入口加载

```tsx
import '@jswork/next';
import './stores'; // 副作用导入，完成注册

export default function App() {
  return <Comp />;
}
```

### 4. 组件里读写

```tsx
function UserCard() {
  const isLogin = nx.$use('user.isLogin');       // 订阅 getter
  const profile = nx.$use('user.profile');       // 订阅普通字段

  return (
    <div onClick={() => nx.$call('user.profile', { username: 'afeiship' })}>
      {isLogin ? profile.login : '未登录'}
    </div>
  );
}
```

在事件回调、构建脚本、定时器等 React 之外的位置，直接用 `nx.$get` / `nx.$set`。

### 5. 可选：Vite 零配置注册

上面第 2 步（汇总注册）和第 3 步（入口副作用导入）可以整套交给 [`@jswork/vite-plugin-tiny-state`](https://github.com/afeiship/vite-plugin-tiny-state)：

```shell
pnpm add -D @jswork/vite-plugin-tiny-state
```

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import vitePluginTinyState from '@jswork/vite-plugin-tiny-state';

export default defineConfig({
  plugins: [react(), vitePluginTinyState()],
});
```

插件会扫 `src/stores/**/*.ts`、按文件路径自动命名注册，并往 `src/main.tsx` 注入导入——`src/stores/` 下新建文件即可用，不用再写 `stores/index.ts`。选项 `pattern` / `autoInject` / `entry` 与常见坑见[文档页](https://afeiship.github.io/react-tiny-state/vite-plugin)。

## api

导入本包会把 `$` 前缀方法挂到全局 `nx` 上（副作用导入），同时导出类型（`StoreModuleDef`、`Watcher`、`ActionFn`、`GetterFn`）与一个可选的 `useStore` hook。主用法仍是 `nx.*`。

```ts
import '@jswork/next';
import '@jswork/react-tiny-state';
```

| 方法 | 说明 |
| --- | --- |
| `nx.$defineStore(descriptor, autoName?)` | 定义模块；有名字时立即注册 |
| `nx.$registerStores(modules)` | 批量注册 glob 映射，返回 `{ 驼峰模块名: descriptor }` |
| `nx.$get(path?, default?)` | 读值；第二段命中 getter 时返回计算值；不传 path 返回整个 store |
| `nx.$set(path, value)` | 写值，触发 watch 与订阅通知 |
| `nx.$call(path, ...args)` | 调 action：`fn.call(state, state, getters, ...args)` |
| `nx.$use(path, default?)` | React hook，订阅路径值（SSR 时回退到 `default`） |
| `nx.$resetStore()` | 清空全部模块与 watch 表；需要重新 `nx.$defineStore` 注册 |

```ts
// define + register
nx.$defineStore({ name: 'counter', state: { count: 0 } });
nx.$registerStores(import.meta.glob('./modules/**/*.ts', { eager: true, import: 'default' }));

// read / write
nx.$get('theme.primary');
nx.$get('user.profile.login', null);
nx.$set('theme.primary', 'red');

// action / hook
await nx.$call('user.profile', { username: 'afeiship' });
const count = nx.$use('counter.count');
```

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
