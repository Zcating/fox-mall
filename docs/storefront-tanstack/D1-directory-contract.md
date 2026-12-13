# D1 · 目录契约（adopt / adapt / reject）

判断基准：`erp-project` 只读观察（`packages/web`，dev @ `05fe105`）+ 本仓 `apps/storefront` 实测。
每条给 erp 侧 `file:line` 与 fox-mall 落点；末尾回答任务书要求的七个问题。

## 1. 逐条对照

| # | erp 形态（file:line） | 判定 | fox-mall 落点与理由 |
| --- | --- | --- | --- |
| 1 | route 文件只做接线：`createFileRoute` + `component`（`packages/web/src/routes/me.tsx:1-6`，全文件 7 行；同目录 27 个 route 多数 5–16 行） | **adopt** | `apps/storefront/src/routes/**`；上限 20 行，由 `scripts/check-route-thinness.mjs` 强制（见 D2） |
| 2 | route 的 `loader` 只做 `ensureQueryData`（`routes/me.tsx:4-6` 无 loader；带 loader 的 route 见 `routes/ledger.tsx:10-14`） | **adopt** | 本仓 spike：`src/routes/$locale/index.tsx:6` 只有 `ensureQueryData(productListQueryOptions())` |
| 3 | 每个 route 一个身份测试：`expect(Route.options.component).toBe(MyCenterPage)`（`routes/me.test.tsx:5-8`） | **adopt + 强制** | `src/routes/**/*.test.tsx` + `check-route-thinness.mjs` 校验「有 component 绑定必须有同名 `.test.tsx`」；实测 4 个 route 4 个测试通过 |
| 4 | feature 目录 `pages/ components/ lib/ stores/ index.ts`（`features/hr/index.ts:1-2` 只有两行导出；`features/documents/lib/queries.ts:14-17` 是 `queryKey` + `queryOptions` 工厂） | **adopt**（`stores/` 按需） | `src/features/<name>/{pages,components,lib,index.ts}`；spike 落了 `features/catalog`、`features/spike` |
| 5 | 跨 feature 只经桶（`import { MyCenterPage } from "@/features/hr"`，`routes/me.tsx:2`） | **adopt** | 由 `check-feature-boundary.mjs` 强制：深引即 exit 1（D2 已演示） |
| 6 | 唯一出网点 `src/server/<domain>.ts`，170 个 `createServerFn`（`server/hr.ts:1-6`、`:101-246`；`server/index.ts` 汇总导出） | **adopt** | `src/server/<domain>.ts`；SDK/凭证只放在 `*.server.ts`（`src/server/sdk.server.ts`）以触发 Start 的 `importProtection`，server fn 文件只 import 它 |
| 7 | 错误三层：`server/http.ts:1-13` 解信封 → `server/errors.ts:1-11` `UnauthenticatedError` → `router.tsx:38` 全局跳登录 | **adapt** | 保留三层；但 fox-mall 的 401 来自 Medusa Store API（`ClientError.status===401`），映射层放 `src/server/errors.ts`，跳转目标带 `$locale` 参数（`router.tsx` 的 QueryCache.onError） |
| 8 | `staleTime: Number.POSITIVE_INFINITY`（`router.tsx:25`、`features/documents/lib/queries.ts:17,53,65,77`） | **reject** | 见 §2.5：匿名 catalog 用 30s + 服务端 `Cache-Control`，不用 Infinity（会吃掉「后台改价/下架」的可见性） |
| 9 | `__root.tsx:12-15` 深引四个 feature 的 `stores` | **reject** | shell 只依赖 router context；UI 状态用 `jotai` Provider 时通过 `createRootRouteWithContext` 注入，不在 root 里 import feature 内部 |
| 10 | `getRouteApi("/documents/$documentId/edit")` 硬编码 routeId | **reject** | feature 页面只吃 `useSuspenseQuery(queryOptions)`（spike `features/catalog/pages/catalog-index.tsx`），不为拿数据写死 routeId |
| 11 | 页面 500–900 行 | **reject** | feature 页面 ≤ 200 行软上限（下一 lane 落 ESLint/oxlint 规则），超出拆 `components/` |
| 12 | 守卫：`package-boundaries.guard.test.ts:12,63-81`、`single-vite.guard.test.ts:27-56`、`native-control.guard.test.ts:53-86`、oxlint 命名插件（`vite.config.ts:22-27` + `scripts/oxlint/test-file-naming-plugin.mjs`，基线 `test-file-naming-baseline.json`） | **adopt 形态，reject 工具链** | fox-mall 用 4 个独立 node 脚本（D2），因为本仓没有 `vite-plus`/`vp`，且守卫要能在 CI 单跑；命名/基线机制下一 lane 再评估（本仓 oxlint 已是 root 级） |
| 13 | route 身份测试 + `routes/**` 只 import 桶 | **adopt** | 同 #3/#5 |
| 14 | feature 内 `stores/`（jotai，只放 UI 状态） | **adapt** | fox-mall storefront 现有状态在 hooks（`src/hooks/**`）；迁移时先 `features/<name>/stores/` 仅当确有跨页 UI 状态，禁止放服务端数据 |

## 2. 七个必答问题

### 2.1 route 最大行数与允许 import 集合

- **上限 20 行**（erp 实测 5–16 行，`me.tsx` 7 行；留 4 行余量）。
- 允许 import：`react*`、`@tanstack/*`、`@/features/<name>`（**只能桶**）。server route（`api.*.ts`）另允许 `@/server/<domain>`，上限 40 行。
- 禁止：相对路径、`@/features/<name>/...` 深引、`next/*`、任何 SDK。
- JSX：只有 `<Outlet />` 允许（locale shell）；业务 JSX 必须进 `features/<name>/pages/`。
- 重定向 route（只有 `beforeLoad` + `redirect`，无 component）合法，不需要身份测试 —— 与 erp `routes/index.tsx` 的写法一致。

### 2.2 页面是否必须在 `features/<name>/pages/` 及命名规则

必须。`pages/<kebab-case>.tsx`，导出 PascalCase 页面组件（`catalog-index.tsx` → `CatalogIndexPage`），由 `features/<name>/index.ts` 导出；route 只 import 桶。

### 2.3 跨 feature 是否允许经桶的有向依赖

允许，但必须是**有向无环**、且只经桶。`check-feature-boundary.mjs` 建图并做 DFS 环检测，实测 `a -> b -> a` 必红。

### 2.4 `src/server/<domain>.ts` + `lib/queries.ts` 是否照抄

照抄结构，两处改造：

1. `src/server/<domain>.ts` 里只放 `createServerFn`；SDK 实例、publishable key 放 `src/server/sdk.server.ts`（`*.server.ts` 被 Start 的 `importProtection` 从客户端图剔除，D3 已用 bundle grep 验证）。
2. `lib/queries.ts` 的 `queryFn` 调 server fn；`staleTime` 不再 Infinity（见 2.5）。

### 2.5 匿名 catalog 的 `staleTime` 取值与理由

**30s（`staleTime: 30_000`）**，理由是可观测的：

- erp 用 `Infinity` 是因为它是有鉴权的内部后台，数据变更走同一用户的写操作 + 显式 invalidate。
- fox-mall storefront 是匿名 catalog，变更是卖家在 admin/vendor 面板做的；`Infinity` 会让「后台改价/下架 → 前台可见」只依赖进程重启。
- 30s 是「浏览器内导航不重复请求」与「后台变更 30s 内可见」的折中；服务端再加 `Cache-Control: public, s-maxage=30, stale-while-revalidate=60` 供 CDN 用。
- D4 里给出实测的「改价可见秒数」，若 > 30s 则本值与 CDN 头要一起调（交给下一 lane 用 D4 的数字决定，不在此处拍板）。

### 2.6 `routeTree.gen.ts` 是否入库

**入库**（当前已提交）。理由：erp 与本机样板 `zcat-blog-cms/apps/frontend` 都入库；`bun test src/routes`、`tsc --noEmit` 与守卫脚本都需要它在磁盘上，不入库就得先跑一次 vite。为防止漂移，建议 CI 加一步 `bun run build:tanstack && git diff --exit-code src/routeTree.gen.ts`（命令见 D2 末尾）。

### 2.7 `[locale]` 用真参数 `$locale` 还是 pathless `_locale` + 重定向

**真参数 `$locale`**，已在本分支做了最小原型（不是纸面判断）：

| 观测 | 结果 |
| --- | --- |
| `GET /` | `307` → `/us`（`src/routes/index.tsx` 的 `beforeLoad` + `redirect({ to: '/$locale', params: { locale: 'us' } })`） |
| `GET /us` | `200`，渲染 50 个商品 |
| `GET /xx`（未支持语种） | `404`（`src/routes/$locale.tsx` 的 `notFound()`） |
| `useParams({ from: '/$locale/products/$handle' })` | 类型安全取到 `{ locale, handle }`，`/us/products/<handle>` 200 |

对比：

- 真参数：URL 与 Next 版一致（`/{country}/...`），无「先用错 URL 渲染再跳」的闪烁；type-safe `params.locale`；缺点是每个 route 名都要带 `$locale` 前缀。
- pathless `_locale` + 重定向：route 名短（`/products/$handle`），但公开 URL 与 Next 不同（要么少了语种段，要么靠中间件重写），且 `params.locale` 不存在，得从 context 里取——与「URL 保留 `[locale]` 段」的约束冲突。

推荐真参数；风险是 route 树里 `$locale` 前缀冗余，由代码生成与守卫兜住。

## 3. 目录骨架（迁移目标态）

```
apps/storefront/
  vite.config.mts
  src/
    routes/                     # 只接线：≤20 行，只 import 桶
      __root.tsx
      index.tsx                 # 301/307 → /$locale
      $locale.tsx               # locale 校验 + <Outlet/>
      $locale/
        index.tsx
        products.$handle.tsx
      api.health.ts             # server route（≤40 行）
    features/<name>/
      pages/<kebab>.tsx
      components/
      lib/queries.ts
      index.ts                  # 唯一公开面
    server/<domain>.ts          # createServerFn
    server/sdk.server.ts        # SDK + 密钥（客户端不可见）
    components/ hooks/ lib/ types/ styles/   # 共享层
    router.tsx  start.ts  routeTree.gen.ts
  scripts/                      # 四个守卫 + parity harness
  parity/                       # 台账产物（summary.md + *.diff）
```

## 4. 与 Next 版的映射约定

| Next（现状） | TanStack Start（目标） |
| --- | --- |
| `src/app/[locale]/(main)/products/[handle]/page.tsx` | `src/routes/$locale/products.$handle.tsx` + `features/catalog/pages/product-detail.tsx` |
| `(auth)`/`(checkout)`/`(reset-password)` 路由组 | 不再需要：组只是 URL 组织，route 树直接平铺在 `$locale` 下 |
| `src/proxy.ts`（JWT 校验/国家码重定向/cache id） | 国家码 → `index.tsx` redirect + `$locale` 校验；JWT 校验 → `beforeLoad`（或 server fn 401 → 全局跳转）；cache id → 下一 lane 用 Query 的 `staleTime` + `Cache-Control` 取代 |
| `src/lib/data/*` 的 `'use server'` + `next/cache` | `src/server/<domain>.ts` 的 `createServerFn`；缓存改用 Query + 响应头 |
| `src/app/api/revalidate/route.ts` | `src/routes/api.revalidate.ts`（server route，需鉴权 header） |
