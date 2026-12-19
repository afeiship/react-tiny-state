# react-tiny-state 工程重构：rslib + Rspress v2 + PWA

> 日期：2026-12-16
> 状态：已实施

## 1. 背景

仓库还是 `generator-typescript` 时代的结构：gulp + esbuild + babel 产 `dist/index.js` / `dist/index.esm.js`，Jest + babel-jest 跑测试，`yarn dev` 进 `docs/` 起一个 Vite playground（该 playground 已不存在，只剩 `docs/superpowers/specs/`）。

姊妹库 `antd-form-schema` / `antd-form-schema-crud` 已经切到「单包 rslib + Rspress v2 文档站 + PWA + GitHub Pages」，本仓库对齐同一套骨架。

## 2. 目标

- 构建：gulp/esbuild/babel → **rslib**，产 `dist/index.{mjs,cjs,d.ts}`
- 测试：Jest → **vitest**（jsdom + Testing Library），迁移现有 29 条用例并补 `$use` 订阅用例
- 文档：新增 `__sites__/` Rspress v2 站（8 页）+ 6 个可交互 demo + PWA 更新提示
- 部署：GitHub Actions（官方 Pages artifact）发布到 `https://afeiship.github.io/react-tiny-state/`
- 运行时行为：**保持 API 不变**，只修 `$registerStores` 返回 key 未 camelize 的不一致

## 3. 非目标

- 不改 `nx` 全局挂载方式（仍然依赖 `@jswork/next` 提供宿主）
- 不加 selector / middleware / 并发控制
- 不动 `docs/superpowers/specs/2026-10-17-v2-refactor-design.md` 的历史结论

## 4. 仓库结构（改造后）

```
src/                 # index.ts / types.ts / utils.ts（不变）
__tests__/           # index.spec.ts（迁移）+ use-hook.spec.tsx（新增）
__sites__/            # Rspress 文档源：8 页 mdx + _demos/ + public/（PWA）+ _pwa-update.tsx
scripts/stamp.mjs    # 给 doc_build/sw.js 写构建指纹
.github/workflows/deploy-docs.yml
rslib.config.ts / rspress.config.ts / vitest.config.mts / vitest.setup.ts
tsconfig.json / tsconfig.build.json
```

## 5. 工程决策

| 决策 | 理由 |
| --- | --- |
| `main/module/types` → `dist/index.{cjs,mjs,d.ts}`，`"type": "module"` | CJS 在 `type: module` 下必须 `.cjs` 后缀，否则 `require()` 静默拿到空对象 |
| `dts.bundle` + `tsconfig.build.json` | 单文件声明，避免把测试与配置文件出成声明 |
| vitest alias `@jswork/next` → 它的 CJS 产物 | ESM 产物尾部有 `module.exports.default = ...` 兜底，Vite 转换后会抛 `Cannot set property default` |
| 测试文件显式 import vitest API | 用 globals 时 rslib 出 d.ts 会把 `__tests__` 纳入程序并报 `Cannot find name 'expect'` |
| Rspress alias 只指 `src/index.ts`，不给 `@jswork/next` 加别名 | 给 node_modules 里的 CJS 文件加 alias 会触发 rspack `should be ESMExportImportedSpecifierDependency` panic；浏览器里 `typeof module === 'undefined'` 会自动跳过那段兜底代码 |
| demo 统一 `moduleName = demoXxx`，读 store 的组件放 `Stage` 内 | store 是全局单例，避免撞名；SSG 阶段不能执行 `$use` |

## 6. 运行时修复

`$registerStores` 内部 `registerModule` 会 `camelize` 模块名，但返回值用的是未驼峰的 `finalName`，导致：

```ts
const stores = nx.$registerStores({ './modules/member/profile.ts': desc });
Object.keys(stores);        // 修复前：['member-profile']，$get('member-profile') === undefined
stores.memberProfile;       // 修复前：undefined
```

改为 `result[camelize(finalName)] = descriptor`，与 state 里的模块名保持一致，并补一条断言（返回值里每个 key 都能 `$get` 到）。

## 7. 验证

- `pnpm test`：36 passed（29 迁移 + 7 新增 `$use` 用例）
- `pnpm build`：`index.mjs` 6.2 kB / `index.cjs` 8.0 kB / `index.d.ts` 735 B；ESM 与 CJS 均冒烟通过（`$defineStore` → `$set` → `$get('demo.double')`）
- `pnpm docs:build`：8 页，web 796.8 kB（gzip 236.1 kB）
- 浏览器实测（`docs:preview`）：首页计数 +1/-1/重置与 getter 联动、`$registerStores` 注册 4 个模块并按驼峰名 `$get`、嵌套路径 `$set`、异步 action 的 loading→user、watch 三条日志（含深相等不触发）、`$use` 双读者 + 定时器外部写入，全部符合预期
- 已踩掉的坑：`Stage` 外的组件调用 `$use` 会让 SSG 崩（`Cannot read properties of undefined (reading 'join')`）；watch demo 的「深相等」按钮若用渲染闭包里的旧值会真的改值，必须 `$get` 现取

## 8. 后续

- 版本号未动（1.2.7）；`$registerStores` 返回值变化属于行为修正，发版时按 patch 处理
- 文档站首次上线需要仓库 Settings → Pages 选择 "GitHub Actions"
