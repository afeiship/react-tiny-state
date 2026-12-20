# react-tiny-state v3 重构设计（草案）

> 日期：2026-12-19
> 状态：待确认（确认后才进入实现计划）
> 关联：`docs/superpowers/specs/2026-10-17-v2-refactor-design.md`

## 1. 背景与动机

v2 是 `useSyncExternalStore` + 模块级全局单例 store，无 Provider。实际接入（家庭 PWA：24 个模块 / 约 200 个 action / 整库快照持久化）暴露了 4 个有证据的缺陷：

| 编号 | 现象 | 根因 |
| --- | --- | --- |
| A | `$use('counter')` 订阅整模块，`$set('counter.count', 1)` 不重渲染 | `nx.set` 就地修改嵌套对象，快照引用不变，uSES 判定未变化 |
| B | 订阅返回新数组的 getter 触发 `Maximum update depth exceeded` | `getSnapshot` 每次调用都重新执行 getter 并返回新引用 |
| C | 每个 action 外包一层 `act(fn)` 屏蔽第 2 个 `getters` 参数 | action 签名硬编码为 `(state, getters, ...args)`，可选参数时静默错位 |
| D | 内部约定"getter 必须返回稳定引用" | 对 A/B 的规避，不是设计 |

三个共同根因：**写入不产生可比较的新版本**、**快照没有缓存**、**通知是全量广播**。v3 从这三点改起。

## 2. 目标

1. 状态不可变：任何写入产生新的 state 引用，未触及子树保持原引用（结构共享）。
2. store handle 成为主 API：`defineStore` 返回强类型句柄，组件用 `store.use(selector, isEqual)`。
3. action 拿 `ctx`：签名 `(ctx, ...args)`，业务参数从第 2 位开始、可在类型层推导；删除 `act()`。
4. 通知收敛：per-store listener；watcher 先按变更的顶层 key 过滤再深比较；同一批次写入合并为一次通知。
5. 保留 `nx.$get / $set / $call / $use / $resetStore` 作为兼容层与跨模块逃生舱。
6. 支持 HMR（同名原子替换）与测试隔离（`reset` / `dispose`）。

## 3. 非目标

- 不做中间件 / 插件系统 / devtools。
- 不做 Proxy 自动依赖追踪（常驻读开销 + 不可见失效路径，收益不抵）。
- 不做 SSR 多请求隔离（库定位 client-only PWA + SSG 文档站，见 §9）。
- 不做通用不可变引擎（不重造 immer）：Map/Set/类实例不支持路径写入，改用整体替换。
- 不做 selector 之外的细粒度订阅（兼容层仍为全量订阅）。

## 4. 反目标（即使技术上成立也算失败）

- 需要用户遵守"getter 必须返回稳定引用"才能不崩。
- 需要用户为每个 action 写参数适配器。
- 路径字符串 API 继续承担新功能（它只能是兼容层）。
- 跨模块 getter 失效靠"记得手动清理"。

## 5. 约束

- 代码按 React 19 + TS 5 严格模式书写；本次同时在本仓库 `tsconfig.json` 启用 `verbatimModuleSyntax` / `noUnusedParameters`（现只开了 `strict`），以 `pnpm typecheck` 通过为准。*（作者裁定）*
- `peerDependencies` 保持 `react >=18`：`use-sync-external-store` 的 with-selector shim 在 18 与 19 均可用，不必抬到 19。*（作者裁定）*
- 允许破坏性变更：取消"副作用导入即注册"，`state` 必须是工厂函数。
- 运行时依赖：`fast-deep-equal` + 新增 `use-sync-external-store`；禁止 zustand / mobx / valtio / immer。
- 保留 `nx.$*` 兼容层，语义尽量与 v2 一致（差异见 §13）；**现有 `__tests__/index.spec.ts`、`__tests__/use-hook.spec.tsx` 必须原样通过**，它们是兼容契约。*（作者裁定）*
- 构建链路不变：rslib（ESM + CJS + 单文件 d.ts），`declare global` 由 dts footer 从 `src/index.ts` 回填。

## 6. 方案取舍

**方案 A：最小修补。** 只做三件事：`$set` 改成不可变写、`$get` 结果按版本缓存、`$use` 换 `useSyncExternalStoreWithSelector`。动作签名与全局通知不动。
- 优点：改动最小，兼容层零风险。
- 缺点：C（act 包装、参数错位）原样保留；全局单一 listener 表意味着任一模块写入都会通知所有订阅者；getter 缓存无法表达跨模块依赖。**不能作为基线。**

**方案 B（采用）：store handle 为主 API + v2 路径 API 降级为兼容层。** 不可变写 + 版本号 + per-store listener + 依赖记账的 getter 缓存 + `(ctx, ...args)` 动作签名。兼容层只做形状适配。
- 优点：A/B/C/D 全部在库内根治；性能从"每次写入全表深比较 + 全量通知"降为"该 store 变更 key 比对 + 该 store 订阅者"。
- 缺点：破坏性变更多（state 工厂、动作签名、注册方式），使用方需一次性迁移（§11 给出映射表）；实现从约 180 行增至约 550 行。

**方案 C：引入外部不可变库（immer / valtio）作为内核。** 被硬约束排除；且它会带来 Proxy 全量读拦截，与本库"极薄"的定位冲突。

选 B。理由：A 治不了 C 与通知放大，C 违反约束；B 是唯一能同时满足"根治 A~D"与"运行时依赖 ≤ 3 个"的方案。

## 7. API 表

### 7.1 主 API（新增，唯一推荐用法）

| API | 签名 | 说明 |
| --- | --- | --- |
| `defineStore` | `(def: StoreDef<S,G,A>) => StoreHandle<S,G,A>` | `def.state` 必须是工厂；`def.name` 必填；同名重复调用 = 原子替换（HMR 安全） |
| `store.getState` | `() => S` | 稳定引用（箭头函数字段），直接可作 `getSnapshot` |
| `store.get` | `(name: keyof G) => G[name]` | 读缓存 getter；自动记录跨模块依赖 |
| `store.set` | `(patch: Partial<S> \| ((prev: S) => Partial<S>)) => void` | 顶层浅合并；函数式 patch 在 commit 时求值 |
| `store.setPath` | `(path: Path<S>, value) => void` | 沿路径结构克隆，仅支持 plain object / Array；中间节点缺失自动补 `{}` |
| `store.call` | `(name: keyof A, args: Parameters<A[name]>) => ReturnType<A[name]>` | 参数与返回值完全推导；内部自动 batch；同步失败回滚 |
| `store.subscribe` | `(l: () => void) => () => void` | 返回退订函数 |
| `store.reset` | `(initial?: Partial<S>) => void` | 恢复初值（可带水合数据）；清 getter 缓存；watcher 继续生效 |
| `store.dispose` | `() => void` | 清 listeners、清 watchers、移出注册表 |
| `useStore` | `(store, selector?, isEqual?) => T` | `useSyncExternalStoreWithSelector`；无 selector = 整个 state |
| `batch` | `<T>(fn: () => T) => T` | 跨 store 合并通知；同步执行 |
| `dispatch` | `(path: 'mod.action', args: any[]) => any` | 跨模块逃生舱，供 ctx 与兼容层共用 |
| `registry` | `Map<string, StoreHandle>` | 只读用途（测试清理、持久化枚举） |

### 7.2 getter 签名

```ts
getters: {
  active: (state: S, helper: GetterHelper) => T;
}
// GetterHelper = {
//   get: (name) => 同模块 getter
//   of: (modName) => { state(): S; get(name): any }   // 读其他 store 时记录 (store, version)
// }
```

### 7.3 action ctx

```ts
ctx = {
  state: S;                         // live 读取，set 之后立刻是新值
  getters: Record<string, any>;
  set: (patch) => void;
  setPath: (path, v) => void;
  call: (path: 'mod.action', ...args) => any;
}
```

`dispatch` 从 ctx 中删除（与 `ctx.call` 重复）；`act()` 适配器删除。

### 7.4 兼容层（挂 `nx`，签名与 v2 完全一致）

| API | v3 行为 |
| --- | --- |
| `nx.$defineStore(def, autoName?)` | 内部转换：`state` 非函数时包一层工厂；旧签名 action `(state, getters, ...args)` 在注册时适配为 ctx 签名；返回原描述符 |
| `nx.$registerStores(modules)` | key 仍 camelize，与 v2 一致 |
| `nx.$get(path?, dv?)` | 无 path 返回全模块 state 的浅拷贝；第二段命中 getter 优先返回 getter；否则按路径读 state |
| `nx.$set(path, v)` | 拆成 `store.setPatch`（两段）或 `store.set`（一段）；模块不存在时静默 |
| `nx.$call(path, ...args)` | 走 `dispatch`，旧 action 已适配，参数从第 2 位透传到原第 3 位 |
| `nx.$use(path, dv?)` | 走 `useStore`；server snapshot 为真实 state |
| `nx.$resetStore()` | dispose 所有实例并清空注册表（需重新注册） |

## 8. 关键语义裁定

1. **batch 与异步 action**：`batch(fn)` 只在同步段内合并，`fn` 返回 Promise 时第一次 `await` 之前的写入属于本批次，之后每次 `ctx.set` 各自提交。不承诺"整个 async action 一次通知"。不用微任务队列去跨 tick 合并——那会让"getter 已读新值、组件尚未通知"的时间窗变长且难以推理。
2. **action 抛错**：同步段回滚（`state` 指回进入前引用、`version++`、清 getter 缓存、作废本 store 的 pending）。异步 action 的 await 段**非事务**，回滚不可能，文档明确声明。
3. **并发写入 / lost update**：JS 单线程，真实风险是"await 前读、await 后写"。函数式 patch 在 commit 时求值可消除多数场景；剩余读-改-写竞态不解决（不引入版本检查/乐观锁）。
4. **`$set('mod', obj)` 语义**：改为浅合并（旧版为整模块替换）。理由：不可变体系下"删除 key"无法用合并表达，但替换语义会让局部更新调用方静默丢 key；使用方 24 个模块里 `$set('mod', obj)` 属于少数（主要是持久化水合，该场景应改走 `reset(initial)`）。**此条需使用方确认**（见 §14）。
5. **reset 与 dispose 的分工**：`reset` 恢复数据、保留 watcher（watcher 属于 def，不属于数据）；`dispose` 连同 watcher 与 listener 一起清。HMR 同名替换 = 先 dispose 旧的再建新的，watcher 不叠加。
6. **SSR / hydration**：`getServerSnapshot` 返回真实 state（SSG 渲染初值，确定性成立）。模块级单例在真 SSR 下跨请求污染，明确为非目标；需要隔离的调用方应自行 `dispose` + 重建。
7. **持久化**：快照只能是 `getState()`，getter 是派生物、永不进快照；水合走 `reset(initial)`。节流/串行化属应用层。

## 9. 边界逐条回应（评审要求覆盖的项）

| 边界 | 结论 | 依据 / 修复 |
| --- | --- | --- |
| batch 与异步 action | 同步段合并，await 后逐次提交 | §8.1；测试 4 只覆盖同步段 |
| action 抛错后状态不一致 | 同步回滚；异步非事务 | `call` 的 catch + `finally` 保证 flags 清理 |
| 并发写入 / lost update | 函数式 patch 缓解，不做乐观锁 | §8.3 |
| SSR / hydration | 支持 SSG，不支持多请求隔离 | §8.6 |
| 模块循环依赖 | store 之间不 import 彼此模块文件即可；getter 层循环由 `computingNames` 抛错 | `readGetter` 重入检测 |
| subscribe 泄漏 | listener 用 Set + 返回退订；`dispose` 清空；flush 迭代用快照 | `flush` 内 `[...listeners]` |
| React StrictMode 双调用 | 订阅幂等（Set）；getter 可能算两次（要求纯函数） | 无额外代码 |
| getter 跨模块依赖失效 | 读时记账 `deps: Map<Store, version>`，命中校验逐个比较 | **不做 Proxy 追踪**（硬约束 + 收益不足） |
| watcher 默认 deepEqual 成本 | 顶层 key 预过滤 + 结构共享下引用短路 | `flush` 中 `keys.has(path[0])`，`fast-deep-equal` 自带 `===` 快路径 |
| 数组 / Map 等非普通对象结构共享 | Array 逐层克隆；Map/Set/类实例拒绝路径写入，整体替换 | `setImmutable` 的 plain 检查并抛错 |
| 持久化快照与 getter 隔离 | 快照 = `getState()`，getter 不进快照 | §8.7 |
| flush 重入 | drain 循环排空 dirty，写入只入队不递归 flush | `maybeDrain` + `flushing` 标志 |
| listener 抛错 | 单条抛错不阻断其余 listener | 逐个调用（不用 forEach 批处理逻辑） |
| reset 撞旧缓存 | `version` 单调递增、不归零；reset 清 cache | `reset` 内 `version++` + `cache.clear()` |

## 10. 文件划分与行数预算

| 文件 | 职责 | 预算 |
| --- | --- | --- |
| `src/utils.ts` | `camelize` / `resolveModuleNameFromPath`（兼容层依赖，保留） | ~20 |
| `src/types.ts` | `StoreDef` / `StoreHandle` / `GetterHelper` / `ActionCtx` | ~80 |
| `src/store.ts` | `Store` 类、`batch`、`dispatch`、`registry`、`setImmutable`、`getIn` | ~230 |
| `src/define.ts` | `defineStore`：校验 + 同名替换 | ~55 |
| `src/react.ts` | `useStore`（uSES shim）+ `getServerSnapshot` | ~25 |
| `src/compat.ts` | `nx.$*` 兼容层 + 旧 action 签名适配 | ~120 |
| `src/index.ts` | 导出 + `declare global`（footer 依赖此文件正则） | ~40 |
| 合计 | | ~570 |

依赖变更：`pnpm add use-sync-external-store`、`pnpm add -D @types/use-sync-external-store`（已确认本机 `node_modules` 中两者均不存在）。`@jswork/next` 在运行时仅剩 `NxStatic` 类型增强作用。

## 11. 核心实现要点

（完整代码随实现在计划阶段落盘，以下为不可变写、getter 缓存、drain 循环三段关键实现。）

### 11.1 `setImmutable`（结构共享的唯一实现点）

```ts
function isPlain(o: any): boolean {
  if (o == null || typeof o !== 'object') return false;
  const p = Object.getPrototypeOf(o);
  return p === Object.prototype || p === null;
}

/** 沿路径结构克隆：只复制经过的每一层；未触及子树保持原引用 */
function setImmutable(node: any, path: string[], value: any): any {
  const key = path[0];
  const isIdx = Array.isArray(node);
  if (node != null && !isPlain(node) && !isIdx)
    throw new Error(`setPath: cannot descend into non-plain value at "${key}"`);
  if (path.length === 1) {
    if (isIdx) { const next = [...node]; next[+key] = value; return next; }
    return { ...(node ?? {}), [key]: value };
  }
  const child = setImmutable((node ?? {})[key] ?? {}, path.slice(1), value);
  if (isIdx) { const next = [...node]; next[+key] = child; return next; }
  return { ...(node ?? {}), [key]: child };
}
```

### 11.2 getter 缓存与跨模块依赖记账

```ts
type GetterEntry = { value: any; version: number; deps: Map<Store, number> };

readGetter(name: string, reader?: Store): any {
  const hit = this.getterCache.get(name);
  if (hit && hit.version === this.version && depsValid(hit)) {
    recordDep(reader, this);
    return hit.value;
  }
  if (this.computingNames.has(name)) throw new Error(`circular getter: ${this.def.name}.${name}`);
  const entry: GetterEntry = { value: undefined, version: this.version, deps: new Map() };
  this.getterCache.set(name, entry);
  this.computingNames.add(name);
  const prev = this.computing;
  this.computing = entry;
  try { entry.value = this.def.getters?.[name]?.(this.state, this.helper()); }
  finally { this.computing = prev; this.computingNames.delete(name); }
  recordDep(reader, this);
  return entry.value;
}

// helper.of('mod').get('x') / .state() 内均调用 recordDep(this, other)，
// 记录 { other, other.version }；下次命中校验时逐个比对 → 跨模块失效不靠手动清缓存。
```

### 11.3 通知：drain 循环 + 顶层 key 预过滤

```ts
let batchDepth = 0, flushing = false;
const dirty = new Set<Store>();

function maybeDrain() {
  if (batchDepth > 0 || flushing || dirty.size === 0) return;
  flushing = true;
  try {
    while (dirty.size) {
      const s = dirty.values().next().value as Store;
      dirty.delete(s);
      s.flush();                       // watcher 内再 set → 只入队，由本循环排空（防重入）
    }
  } finally { flushing = false; }
}

flush() {
  const before = this.pendingBefore ?? this.state;
  this.pendingBefore = null;
  const keys = this.pendingKeys; this.pendingKeys = new Set();
  try {
    for (const w of [...this.watchers]) {           // 快照迭代：cb 中退订安全
      if (!keys.has(w.path[0])) continue;           // 顶层 key 预过滤
      const ov = getIn(before, w.path), nv = getIn(this.state, w.path);
      if (!deepEqual(ov, nv)) w.cb(nv, ov);
    }
  } finally { for (const l of [...this.listeners]) l(); }
}
```

## 12. 测试覆盖（6 条，`__tests__/v3.spec.tsx`）

每个用例前后都执行 `for (const s of [...registry.values()]) s.dispose(); registry.clear()`，保证全局单例隔离。

| # | 用例 | 断言要点 |
| --- | --- | --- |
| 1 | 订阅整个 state，`setPath('count', 1)` | 顶层引用变化、重渲染次数 +1、未触及子树引用不变（结构共享） |
| 2 | selector 返回新数组（`s.list.filter`）+ 同模块 getter | 不出现 `Maximum update depth`；同版本内 `st.get('active') === st.get('active')` |
| 3 | `batch()` 内单 store 两次 + 另一 store 一次 | 两个 store 各只通知 1 次；最终 state 为最后写入值 |
| 4 | action 内 3 次 `set` / `setPath` | 渲染次数 = 挂载 1 + 提交 1；最终值正确 |
| 5 | `dispose` 后同名重建，再 `reset` | 旧 watcher 不触发；新 watcher 触发 1 次；`reset` 后不叠加 |
| 6 | `useStore(st, sel, isEqual)`，写入使 `sum` 不变 | 不重渲染；写入使 `sum` 变化时重渲染 1 次 |

## 13. 迁移映射表

| 旧写法 | 新写法 | 说明 |
| --- | --- | --- |
| `state: { count: 0 }` | `state: () => ({ count: 0 })` | 必须工厂；`structuredClone` 移除 |
| `actions: { inc(state, getters, n) {} }` | `actions: { inc(ctx, n) { ctx.set(...) } }` | 兼容层仍接受旧签名，但第 2 位不再是 getters；`act()` 必须删，否则可选参数静默错位 |
| `import './modules/x'` 即注册 | 显式 `defineStore`（Vite 插件改为调用 `nx.$defineStore`） | 取消副作用注册 |
| `nx.$use('user.profile')` | `useStore(userStore, s => s.profile)` | 主 API |
| `nx.$use('user.isLogin')` | `useStore(userStore, () => userStore.get('isLogin'))` | getter 有缓存与依赖校验 |
| `nx.$get('user.isLogin')` | `userStore.get('isLogin')` | 兼容层等价 |
| `nx.$set('user.profile.name', v)` | `userStore.setPath('profile.name', v)` | 路径 API 仅兼容层 |
| `nx.$set('user', obj)` | `userStore.set(obj)` | ⚠ 语义从"替换"变"浅合并"，见 §8.4 |
| `nx.$call('user.login', a, b)` | `userStore.call('login', [a, b])` | 无 `act()`，参数强类型 |
| `watch: { 'profile.name': cb }` | 同左 | 行为不变；改为 per-store + 顶层 key 预过滤 |
| 整库 `structuredClone` 快照 | `store.getState()` | getter 不进快照 |
| — | `store.reset(initial)` | 水合入口（建议替代 `$set('mod', snapshot)`） |
| `$resetStore()` 保留 getters/actions | `$resetStore()` 销毁所有实例并清注册表 | 需重新注册；HMR 走同名替换 |

## 14. 待确认事项（阻塞实现计划）

1. **`$set('mod', obj)` 语义**：改为浅合并，还是新增 `replace()` 只给兼容层用？前者会让"整模块覆盖"的调用方静默丢 key，后者多一个 API。
2. **异步 action 非事务**：接受"await 之后每次写入各自通知、不回滚"作为正式语义？
3. **兼容层 `$use` 的订阅粒度**：单模块路径走该 store 的 listener，无模块路径走全注册表订阅——是否接受这一非严格等价的实现？
4. **版本号**：作为 `3.0.0` 发布（破坏了 action 签名与注册方式），还是 `2.x` 带着兼容层发？本文档按 `3.0.0` 写，若走 2.x 路径 §13 的迁移表降级为建议而非必需。
5. **Vite 自动注册插件**（库外仓库）：本次只保证 `nx.$defineStore` 的调用契约不变，插件改动由使用方自行执行；若要一并改，需把插件源码纳入本次交付范围。

## 14.1 作者已自行裁定的项

- 本仓库 `tsconfig.json` 启用 `verbatimModuleSyntax` / `noUnusedParameters`（现只有 `strict`）。
- `peerDependencies` 保持 `react >=18`。
- 现有两个测试文件必须原样通过（作为兼容契约），新增 `__tests__/v3.spec.tsx`。
- `src/utils.ts` 保留（兼容层用 `camelize` / `resolveModuleNameFromPath`）。

## 15. 交付范围

本次只做库本体（`src/`、`__tests__/`、`package.json` 依赖、构建配置微调）+ 新增下文所需文档。`README.md` / `llms.txt` / `__sites__/*.mdx` 的同步更新属于同一变更，随实现一起做；`docs/superpowers/**` 不进文档站。



