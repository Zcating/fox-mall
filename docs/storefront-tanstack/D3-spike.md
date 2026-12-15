# D3 · 主链路 spike（可行性 gate）

> 现行端口已迁至 8000 号段，见 `docs/adr/0002-local-ports-8000-range.md`；本文为当时记录，旧端口保留不动。

结论：**可行**。`createServerFn` → `@fox-mall/client` / `@medusajs/js-sdk` → Store API 的主链路在 vite build 后的 Nitro 产物里跑通，SSR HTML 带真实商品名；CSRF、客户端 bundle 两项也都实测。

## 1. 目标版本组合（实测可用）

| 包 | 版本 | 备注 |
| --- | --- | --- |
| `@tanstack/react-start` | 1.170.1 | 拉入 `react-start-server@1.167.53`、`start-plugin-core@1.173.1`、`start-server-core@1.169.46` |
| `@tanstack/react-router` | 1.171.0 | |
| `@tanstack/react-router-ssr-query` | 1.167.3 | `setupRouterSsrQueryIntegration` |
| `@tanstack/react-query` | 5.108.7 | |
| `vite` | 8.4.2 | peer 要求 `>=8` |
| `@vitejs/plugin-react` | 6.3.1 | |
| `nitro` | 3.0.261211-rc | 产出 `.output/server/index.mjs` |
| `@medusajs/js-sdk` | 2.23.2 | 仅用于本 spike 对照（仓库 overrides 钉的同版本） |
| `@fox-mall/client` | 2.5.0（workspace） | 走 `sdk.store.products.query(...)` / `sdk.store.regions.query(...)` |

> 任务书写的 `sdk.store.product.list()` 是上游 `@medusajs/js-sdk` 的形态；本 fork 的 `@fox-mall/client` 是递归代理，实际方法是 **`sdk.store.products.query({...})`**（`apps/storefront/src/lib/data/products.ts:42`、`regions.ts:14` 为证）。spike 两条都验了。

## 2. 代码落点

```
apps/storefront/vite.config.mts                 tanstackStart({srcDirectory:'src'}) → viteReact() → nitro()
apps/storefront/src/router.tsx                  getRouter() 每次新 QueryClient + setupRouterSsrQueryIntegration
apps/storefront/src/start.ts                    createStart({requestMiddleware:[createCsrfMiddleware({...})]})
apps/storefront/src/routes/__root.tsx           createRootRouteWithContext + HeadContent/Scripts
apps/storefront/src/routes/index.tsx            / → 307 → /$locale（region 首个 country code，实测 /de）
apps/storefront/src/routes/$locale.tsx          beforeLoad: ensureQueryData(regions) → 非法语种 notFound()
apps/storefront/src/routes/$locale/index.tsx    loader: ensureQueryData(productListQueryOptions())
apps/storefront/src/routes/$locale/products.$handle.tsx
apps/storefront/src/routes/api.spike-post.ts    server route（CSRF 实测用）
apps/storefront/src/server/sdk.server.ts        @fox-mall/client 实例 + publishable key（*.server.ts）
apps/storefront/src/server/products.ts          createServerFn：读 _medusa_jwt → Authorization
apps/storefront/src/server/regions.ts           createServerFn：regions → country codes
apps/storefront/src/server/sdk-probe.ts         createServerFn：走 @medusajs/js-sdk
apps/storefront/src/features/{catalog,regions,spike}/…
```

## 3. 构建与运行（真实输出）

```
$ cd apps/storefront && bun run build:tanstack
vite v8.4.2 building for production...
✓ built in 248ms
[nitro] ✓ Generated .output/nitro.json
.output/server/index.mjs                30.83 kB │ gzip: 9.91 kB
.output/server/_ssr/ssr.mjs            280.00 kB │ gzip: 69.65 kB
.output/server/_libs/@medusajs/js-sdk+[...].mjs  631.15 kB │ gzip: 72.98 kB
```

```
$ PORT=3001 MEDUSA_BACKEND_URL=http://localhost:9000 node .output/server/index.mjs
Listening on: http://localhost:3001/

$ curl -s http://localhost:3001/dk | grep -o 'Cloudpeak[^<]*'
Cloudpeak Starlet Sandal
```

页面实测：

| 请求 | 结果 |
| --- | --- |
| `GET /` | `307` → `/de`（regions 的第一个 country code；设 `DEFAULT_REGION=dk` 则 → `/dk`） |
| `GET /dk` | `200`，含 50 个商品，10,333 bytes |
| `GET /dk/products/cloudpeak-starlet-sandal` | `200`，7,030 bytes，标题来自真实数据 |
| `GET /us`（非 region 国家） | `404`（`notFound()`） |
| `GET /sdk-probe` | `200`，`{"ok":true,"count":50,"firstTitle":"Cloudpeak Starlet Sandal","error":null}` |

## 4. 三项附加验证

### 4.1 `@medusajs/*` 在 ESM + Nitro 产物里是否开箱可用

**可用**。`@medusajs/js-sdk@2.23.2` 被 rolldown 打成 `.output/server/_libs/@medusajs/js-sdk+[...].mjs`（631 kB），运行期 `sdk-probe` 返回 `ok:true, count:50`，无 CJS/ESM 互操作错误。
（`@fox-mall/client` 同样可用；它是 workspace 包，vite 直接打进 `_ssr/products-*.mjs`。）

### 4.2 CSRF 对 POST 的拦截（建/不建 `src/start.ts` 各一次）

实测矩阵（`POST /api/spike-post`；`Origin` 与 `Sec-Fetch-Site` 同时给）：

| 场景 | 不建 `src/start.ts`（prod 与 dev 都测） | 建 `src/start.ts`，默认选项 | 建 `src/start.ts`，`{secFetchSite:['same-origin','none'], allowRequestsWithoutOriginCheck:true}` |
| --- | --- | --- | --- |
| cross-site POST | **200（未拦截）** | **403** | **403** |
| same-origin POST | 200 | 200 | 200 |
| 无 header 的 GET（curl/健康检查） | 200 | **403** | **200** |
| `Sec-Fetch-Site: none`（顶部导航） | 200 | **403** | **200** |
| 无 header 的 POST | 200 | 403 | 200 |

要点：

1. **任务书里「不建 `src/start.ts` 时自动装 CSRF 中间件」在 1.170.1 上不成立** —— dev 与 prod 实测 cross-site POST 都是 200。必须显式建 `src/start.ts`。
2. 默认 `createCsrfMiddleware()` 只接受 `Sec-Fetch-Site: same-origin`，会把**顶部导航**（`none`）和**无 header 的 curl/健康检查**一起 403；对 storefront 是硬伤（D4 的 harness 用 curl 取 SSR HTML 会全红）。
3. 生产建议用上表第三列配置；代价是无 header 的非浏览器 POST 也放行（浏览器侧 CSRF 仍然被拦，因为浏览器一定会带 `Sec-Fetch-Site`/`Origin`）。
4. dev 下改 `src/start.ts` 需要**重启** dev server 才生效（热更新不会重装 request middleware）。

### 4.3 客户端 bundle 无 SDK 与秘密

```
$ ls .output/public/assets/*.js | wc -l          → 4 个文件，合计 388,908 bytes
$ grep -l 'pk_0879'            .output/public/assets/*.js → 0
$ grep -l 'x-publishable-api-key' ...                    → 0
$ grep -l 'createRecursiveProxy'  ...                    → 0
$ grep -l 'x-medusa-access-token' ...                    → 0
$ grep -l 'createMedusaClient'    ...                    → 0
```

唯一命中的 `@medusajs/js-sdk` / `medusa` 字串是页面上我自己写的 `<h1>@medusajs/js-sdk probe</h1>` 文案，不是库代码（已逐字节确认上下文）。
结论：`*.server.ts` + `importProtection` 的隔离有效，SDK 与 publishable key 只存在于 `.output/server/**`。

## 5. 踩到的坑（按出现顺序）

1. `vite.config.ts` 在 `"type": "module"` 缺省的 Next 包里会被当成 CJS 加载 → `Failed to resolve "@tanstack/react-start/plugin/vite". This package is ESM only but it was tried to load by require`。**改成 `vite.config.mts`** 解决（不引入 `"type":"module"`，避免影响未迁移的 Next 代码）。
2. `apps/storefront` 原来没有 vitest/vite-plus：route 身份测试用 **`bun test`**（`bun:test`），零新增依赖，`@/` 别名按 `tsconfig.json` 解析，4/4 通过。
3. `$locale` 校验不能硬编码国家码：seed 的 region 是 `dk,fr,de,it,es,se,gb`（没有 `us`），硬编码会让 `/us` 通过而 `/dk` 404。已改成 `beforeLoad` 里 `ensureQueryData(regionsQueryOptions())` 取 country codes。
4. 首屏 `<title>` 只有根级静态值（`fox-mall`），页面级 meta 还没做 —— 与旧版「Home | fox-mall B2C Demo …」不一致，列进 D4 台账的 SEO 项。
5. `bun install` 在 `apps/storefront` 新增依赖后，根 `bun.lock` 有 ~88 包的增量（`@tanstack/*`、`nitro`、`vite`、`js-sdk`）；没有升级任何既有依赖，`@medusajs/*` 仍钉 2.23.2。
