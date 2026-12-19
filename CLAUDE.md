# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目定位

`@jswork/react-tiny-state` 是一个已发布的 NPM 库：全局单例 store + `useSyncExternalStore`，没有 Provider / Context。仓库根即库本体，**没有 workspace 子包**；构建用 rslib，文档站用 Rspress v2，测试用 vitest。

核心边界：库只提供「store + 订阅 + 路径读写」，不做中间件、不做插件、不做 selector 比较、不管并发。

## 常用命令

- `pnpm typecheck` — TypeScript 类型检查（`src` + `__tests__`）
- `pnpm test` — vitest（jsdom + Testing Library），不是 Jest
- `pnpm test:watch` — vitest watch
- `pnpm build` — rslib 构建（ESM + CJS + 单文件 d.ts）
- `pnpm dev` — rslib watch
- `pnpm docs:dev` — Rspress v2 文档站
- `pnpm docs:build` — 构建到 `doc_build/`，再由 `scripts/stamp.mjs` 写入 SW 构建指纹
- `pnpm release` — release-it（测试 → 版本 → 构建 → GitHub Release）

## 架构

- `src/index.ts` — 唯一入口：全局单例 `globalState`、模块注册表（getters / actions / watchEntries）、`$defineStore` / `$registerStores` / `$get` / `$set` / `$call` / `$use` / `$resetStore`，以及 `declare global { interface NxStatic }` 的类型增强。**没有运行时导出、没有 default export**
- `src/types.ts` — `StoreModuleDef` 与 `Watcher` / `ActionFn` / `GetterFn`
- `src/utils.ts` — `camelize`、`resolveModuleNameFromPath`（仅内部使用，不导出）

## 运行时要点（改代码前必读）

- `$defineStore(descriptor, autoName?)`：`descriptor.name` 优先，其次 `autoName`；有名字才注册，否则只返回描述符
- `registerModule` 对 `name` 做 `camelize`，并对 `state` 做一次 `structuredClone`；重复注册同名模块 = 用初始值覆盖
- `$registerStores` 返回的 key **必须 camelize**，与 state 里的模块名保持一致（否则 `stores.memberProfile` 拿不到数据）
- `$get(path)`：路径第二段命中 getter 时优先返回 getter 结果；无 path 返回整个 store
- `$set(path, value)`：先取所有 watch 的旧值 → 写 state → 按 `fast-deep-equal` 比对逐条回调 → `notify()` 通知订阅者
- `$call(path, ...args)`：`fn.call(modState, modState, getters, ...args)`，找不到 action 直接抛错
- `$use(path, dv)`：`useSyncExternalStore(subscribe, () => nx.$get(path, dv), () => dv)`，没有 selector，任何 `$set` 都会通知所有订阅者
- `$resetStore()`：清空 state 与 watch 表，**不清** getters / actions 注册表

## 构建配置（rslib.config.ts）

- 产物：`index.mjs` / `index.cjs` / `index.d.ts`（api-extractor 压成单文件，`tsconfig.build.json` 限定范围）
- 包是 `"type": "module"`，**CJS 必须用 `.cjs` 后缀**
- `dts` 只开在 esm 项（两个 format 并发写同一批声明会打架）
- **`declare global` 必须用 dts footer 回填**：api-extractor 打包单文件时会丢掉 `src/index.ts` 里的 `interface NxStatic` 增强，`footer.dts` 从源码正则截取该块追加到产物尾部；改 `src/index.ts` 里的全局声明时 footer 会自动跟随，不要另写一份
- banner 由 `package.json` 生成
- `@jswork/next` / `fast-deep-equal` / `react*` 一律 external，不打进产物

## 测试约定

- 两个文件：`__tests__/index.spec.ts`（API）、`__tests__/use-hook.spec.tsx`（`$use` 订阅）
- 用例**显式** `import { describe, expect, test, vi } from 'vitest'`；不要依赖 globals，否则 rslib 出 d.ts 时会把 `__tests__` 纳进程序并报 `Cannot find name 'expect'`
- `@jswork/next` 的 ESM 产物尾部有一段 CJS interop 兜底代码，在 Vite 里会抛 `Cannot set property default`；`vitest.config.mts` 用 alias 指到它的 CJS 产物
- 每个 `describe` 前先 `fn.$resetStore()`，store 是全局单例，用例之间必须隔离

## 文档站与 PWA

- `rspress.config.ts` 在仓库根，`root` 指向 `__sites__/`；`alias['@jswork/react-tiny-state']` 精确指向 `src/index.ts`
- 页面顺序由 `__sites__/_meta.json` 控制；`README.md`、`llms.txt` 与 `__sites__/*.mdx` 必须与真实导出一致
- demo 放在 `__sites__/_demos/`，全部经 `Stage` 包裹：Rspress 走 SSG，`$use` 在服务端不能执行，**读 store 的组件必须放在 `Stage` 的 children 里**
- demo 模块名统一 `demoXxx`，避免和文档示例里的模块名冲突；不要用 `$resetStore()` 做「重置」按钮（会把整站其他 demo 一起清掉）
- `__sites__/public/sw.js` + `_pwa-update.tsx` 提供 PWA 更新提示；SW 不调 `skipWaiting()`
- GitHub Actions 用官方 Pages artifact 部署（`DOC_BASE=/react-tiny-state/`，触发分支是 `master`）

## 约定

- 包管理器：**pnpm**，锁文件入库，CI 使用 `--frozen-lockfile`
- `docs/superpowers/**` 是内部需求与设计记录，不进文档站
- 发版由用户自己执行；代码改动本地 commit（英文 message），不 push
