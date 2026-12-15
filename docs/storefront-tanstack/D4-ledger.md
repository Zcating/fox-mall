# D4 · 对照台账 + 双跑 harness

> 现行端口已迁至 8000 号段，见 `docs/adr/0002-local-ports-8000-range.md`；本文为当时记录，旧端口保留不动。

生成方式：`node apps/storefront/scripts/parity/run.mjs`（harness）→ `parity/summary.{md,json}` + `parity/*.diff`；本文件的表格由 `routes.json` + `summary.json` 生成；`SSR 数据依赖` 由页面 import 的 `src/lib/data/*` 反推 `sdk.store.*` 得出。

基线：Next 版 = tag `storefront-next-frozen`（24 page / 7 layout；`sdk.store.*` 47 处、全部在 `src/lib/data/` server 侧）；迁移版 = 本分支 `apps/storefront`（TanStack Start）。两边同一 Medusa seed（5 sellers / 50 products / 1003 offers）。

## 1. 台账（24 page + 7 layout）

| route | 类型 | Next 文件 | 目标 feature | SSR 数据依赖（sdk 方法） | 客户端交互 | 状态 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `(layout:root)` | layout | `src/app/layout.tsx` | layout | — | — | shell | 由 __root / $locale 承接 |
| `/dk/forgot-password` | page | `src/app/[locale]/(auth)/forgot-password/page.tsx` | auth | — | 有（use client 子树） | 未开始 | 200/404 · page_forgot-password.diff |
| `(layout:auth)` | layout | `src/app/[locale]/(auth)/layout.tsx` | layout | — | — | shell | 由 __root / $locale 承接 |
| `/dk/login` | page | `src/app/[locale]/(auth)/login/page.tsx` | auth | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate | 有（use client 子树） | 未开始 | 200/404 · page_login.diff |
| `/dk/register` | page | `src/app/[locale]/(auth)/register/page.tsx` | auth | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate | 有（use client 子树） | 未开始 | 200/404 · page_register.diff |
| `/dk/checkout` | page | `src/app/[locale]/(checkout)/checkout/page.tsx` | cart | sdk.store.carts<br>sdk.store.carts.mutate<br>sdk.store.customers.me<br>sdk.store.customers.mutate<br>sdk.store.paymentCollections<br>sdk.store.paymentCollections.mutate<br>sdk.store.paymentProviders<br>sdk.store.shippingOptions<br>sdk.store.shippingOptions.query | 有（use client 子树） | 未开始 | 200/404 · page_checkout.diff |
| `(layout:checkout)` | layout | `src/app/[locale]/(checkout)/layout.tsx` | layout | — | — | shell | 由 __root / $locale 承接 |
| `/dk/cart` | page | `src/app/[locale]/(main)/cart/page.tsx` | cart | — | 有（use client 子树） | 未开始 | 200/404 · page_cart.diff |
| `/dk/categories` | page | `src/app/[locale]/(main)/categories/page.tsx` | catalog | sdk.store.productAttributes.query<br>sdk.store.products.query<br>sdk.store.regions | 有（use client 子树） | 未开始 | 200/404 · page_categories.diff |
| `/dk/categories/{category}` | page | `src/app/[locale]/(main)/categories/[category]/page.tsx` | catalog | sdk.store.productAttributes.query<br>sdk.store.productCategories<br>sdk.store.products.query<br>sdk.store.regions | 有（use client 子树） | 未开始 | 200/404 · page_categories_category_.diff |
| `/dk/collections/{handle}` | page | `src/app/[locale]/(main)/collections/[handle]/page.tsx` | catalog | sdk.store.collections<br>sdk.store.regions | 有（use client 子树） | 未开始 | 200/404 · page_collections_handle_.diff |
| `(layout:main)` | layout | `src/app/[locale]/(main)/layout.tsx` | layout | — | — | shell | 由 __root / $locale 承接 |
| `/dk/order/{id}/confirmed` | page | `src/app/[locale]/(main)/order/[id]/confirmed/page.tsx` | catalog | sdk.store.orderGroups<br>sdk.store.orders<br>sdk.store.orders.query<br>sdk.store.returnReasons.query | 无 | 未开始 | 200/404 · page_order_id_confirmed.diff |
| `/dk/order-group/{id}/confirmed` | page | `src/app/[locale]/(main)/order-group/[id]/confirmed/page.tsx` | catalog | sdk.store.orderGroups<br>sdk.store.orders<br>sdk.store.orders.query<br>sdk.store.returnReasons.query | 无 | 未开始 | 200/404 · page_order-group_id_confirmed.diff |
| `/dk` | page | `src/app/[locale]/(main)/page.tsx` | catalog | sdk.store.regions | 无 | spike 完成 | 200/200 · page_.diff |
| `/dk/products/cloudpeak-starlet-sandal` | page | `src/app/[locale]/(main)/products/[handle]/page.tsx` | catalog | sdk.store.productAttributes.query<br>sdk.store.products.query | 无 | spike 完成 | 200/200 · page_products_handle_.diff |
| `/dk/sellers/{handle}` | page | `src/app/[locale]/(main)/sellers/[handle]/page.tsx` | catalog | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate<br>sdk.store.regions<br>sdk.store.sellers.query | 无 | 未开始 | 200/404 · page_sellers_handle_.diff |
| `/dk/user/addresses` | page | `src/app/[locale]/(main)/user/addresses/page.tsx` | catalog | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate<br>sdk.store.regions | 有（use client 子树） | 未开始 | 307/404 · page_user_addresses.diff |
| `(layout:main)` | layout | `src/app/[locale]/(main)/user/layout.tsx` | layout | — | — | shell | 由 __root / $locale 承接 |
| `/dk/user/messages` | page | `src/app/[locale]/(main)/user/messages/page.tsx` | catalog | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate | 有（use client 子树） | 未开始 | 307/404 · page_user_messages.diff |
| `/dk/user/orders` | page | `src/app/[locale]/(main)/user/orders/page.tsx` | catalog | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate<br>sdk.store.orderGroups<br>sdk.store.orders<br>sdk.store.orders.query<br>sdk.store.returnReasons.query | 有（use client 子树） | 未开始 | 307/404 · page_user_orders.diff |
| `/dk/user/orders/{id}` | page | `src/app/[locale]/(main)/user/orders/[id]/page.tsx` | catalog | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate<br>sdk.store.orderGroups<br>sdk.store.orders<br>sdk.store.orders.query<br>sdk.store.returnReasons.query | 有（use client 子树） | 未开始 | 307/404 · page_user_orders_id_.diff |
| `/dk/user/orders/{id}/request-success` | page | `src/app/[locale]/(main)/user/orders/[id]/request-success/page.tsx` | catalog | — | 有（use client 子树） | 未开始 | 307/404 · page_user_orders_id_request-success.diff |
| `/dk/user/orders/{id}/return` | page | `src/app/[locale]/(main)/user/orders/[id]/return/page.tsx` | catalog | sdk.store.orderGroups<br>sdk.store.orders<br>sdk.store.orders.query<br>sdk.store.returnReasons.query | 有（use client 子树） | 未开始 | 307/404 · page_user_orders_id_return.diff |
| `/dk/user` | page | `src/app/[locale]/(main)/user/page.tsx` | catalog | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate | 有（use client 子树） | 未开始 | 307/404 · page_user.diff |
| `/dk/user/register` | page | `src/app/[locale]/(main)/user/register/page.tsx` | catalog | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate | 有（use client 子树） | 未开始 | 307/404 · page_user_register.diff |
| `/dk/user/returns` | page | `src/app/[locale]/(main)/user/returns/page.tsx` | catalog | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate<br>sdk.store.orderGroups<br>sdk.store.orders<br>sdk.store.orders.query<br>sdk.store.returnReasons.query | 有（use client 子树） | 未开始 | 307/404 · page_user_returns.diff |
| `/dk/user/settings` | page | `src/app/[locale]/(main)/user/settings/page.tsx` | catalog | sdk.store.carts<br>sdk.store.customers.me<br>sdk.store.customers.mutate | 有（use client 子树） | 未开始 | 307/404 · page_user_settings.diff |
| `(layout:reset-password)` | layout | `src/app/[locale]/(reset-password)/layout.tsx` | layout | — | — | shell | 由 __root / $locale 承接 |
| `/dk/reset-password` | page | `src/app/[locale]/(reset-password)/reset-password/page.tsx` | auth | — | 有（use client 子树） | 未开始 | 200/404 · page_reset-password.diff |
| `(layout:root)` | layout | `src/app/[locale]/layout.tsx` | layout | — | — | shell | 由 __root / $locale 承接 |

说明：`SSR 数据依赖` 与 `客户端交互` 都是启发式（页面文件 + 它直接 import 的 `src/lib/data/*` / `@/components/*` 一层）。像 `cart/page.tsx` 这种把取数委托给 `@/components/sections/Cart/Cart` 的页面会显示 `—`/`有`，真实依赖以组件树为准，迁移时逐个补。

说明：`SSR 数据依赖` 与 `客户端交互` 都是启发式（页面文件 + 它直接 import 的 `src/lib/data/*` / `@/components/*` 一层）。像 `cart/page.tsx` 把取数委托给 `@/components/sections/Cart/Cart`，会显示 `—`/`有`；真实依赖以组件树为准，迁移时逐个补。

统计：24 个 page 中 **2 个已在 spike 落地**（`/dk`、`/dk/products/$handle`），22 个 `未开始`；7 个 layout 由 `__root.tsx` + `$locale.tsx` 两个 shell 承接（Next 的 `(auth)/(checkout)/(main)/(reset-password)` 路由组在 TanStack 下不再需要）。

## 2. 双跑结果（本轮实测）

| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| page:/forgot-password | /dk/forgot-password | /dk/forgot-password | 200 | 404 | 117/12 | 64568/5919 | 29/2 | no |
| page:/login | /dk/login | /dk/login | 200 | 404 | 89/10 | 65530/5919 | 30/2 | no |
| page:/register | /dk/register | /dk/register | 200 | 404 | 103/13 | 69290/5919 | 37/2 | no |
| page:/checkout | /dk/checkout | /dk/checkout | 200 | 404 | 108/11 | 45062/5919 | 3/2 | no |
| page:/cart | /dk/cart | /dk/cart | 200 | 404 | 97/12 | 60990/5919 | 28/2 | no |
| page:/categories | /dk/categories | /dk/categories | 200 | 404 | 115/13 | 377705/5919 | 77/2 | no |
| page:/categories/[category] | /dk/categories/{category} | /dk/categories/{category} | 200 | 404 | 127/9 | 90457/5919 | 24/2 | no |
| page:/collections/[handle] | /dk/collections/{handle} | /dk/collections/{handle} | 200 | 404 | 121/9 | 90471/5919 | 24/2 | no |
| page:/order/[id]/confirmed | /dk/order/{id}/confirmed | /dk/order/{id}/confirmed | 200 | 404 | 118/10 | 85929/5919 | 24/2 | no |
| page:/order-group/[id]/confirmed | /dk/order-group/{id}/confirmed | /dk/order-group/{id}/confirmed | 200 | 404 | 141/9 | 86390/5919 | 24/2 | no |
| page:/ | /dk | /dk | 200 | 200 | 173/16 | 262886/10333 | 54/11 | no |
| page:/products/[handle] | /dk/products/cloudpeak-starlet-sandal | /dk/products/cloudpeak-starlet-sandal | 200 | 200 | 93/16 | 632898/7030 | 92/3 | no |
| page:/sellers/[handle] | /dk/sellers/{handle} | /dk/sellers/{handle} | 200 | 404 | 205/10 | 86569/5919 | 24/2 | no |
| page:/user/addresses | /dk/user/addresses | /dk/user/addresses | 307 | 404 | 33/10 | 30/5919 | 1/2 | no |
| page:/user/messages | /dk/user/messages | /dk/user/messages | 307 | 404 | 8/11 | 30/5919 | 1/2 | no |
| page:/user/orders | /dk/user/orders | /dk/user/orders | 307 | 404 | 11/12 | 30/5919 | 1/2 | no |
| page:/user/orders/[id] | /dk/user/orders/{id} | /dk/user/orders/{id} | 307 | 404 | 7/11 | 30/5919 | 1/2 | no |
| page:/user/orders/[id]/request-success | /dk/user/orders/{id}/request-success | /dk/user/orders/{id}/request-success | 307 | 404 | 7/10 | 30/5919 | 1/2 | no |
| page:/user/orders/[id]/return | /dk/user/orders/{id}/return | /dk/user/orders/{id}/return | 307 | 404 | 7/10 | 30/5919 | 1/2 | no |
| page:/user | /dk/user | /dk/user | 307 | 404 | 6/8 | 30/5919 | 1/2 | no |
| page:/user/register | /dk/user/register | /dk/user/register | 307 | 404 | 6/8 | 30/5919 | 1/2 | no |
| page:/user/returns | /dk/user/returns | /dk/user/returns | 307 | 404 | 5/8 | 30/5919 | 1/2 | no |
| page:/user/settings | /dk/user/settings | /dk/user/settings | 307 | 404 | 6/8 | 30/5919 | 1/2 | no |
| page:/reset-password | /dk/reset-password | /dk/reset-password | 200 | 404 | 77/9 | 68594/5919 | 33/2 | no |


读法：`200/200` = 已迁移且可对照；`200/404` = 旧版有、新版未开始；`307/404` = 旧版受保护路由（未登录跳登录）而新版尚未实现。

## 3. 三条度量（实测数字）

### 3.1 首屏 TTFB / LCP

工具：真实浏览器（Edge via browse MCP，CDP），warm cache，每页 n=1。旧版跑 `next dev`（未压缩、按需编译），新版跑 `vite build` 产物 —— 这组是「旧 dev vs 新 prod」，**不是公平基准**，只给量级。

| 页面 | 旧 TTFB | 新 TTFB | 旧 LCP | 新 LCP | 旧 load | 新 load |
| --- | --- | --- | --- | --- | --- | --- |
| `/dk` 首页 | 108 ms | 6 ms | 432 ms | 128 ms | 965 ms | 103 ms |
| `/dk/products/cloudpeak-starlet-sandal` | 58 ms | 6 ms | 1000 ms | 124 ms | 685 ms | 104 ms |

新版目前只有商品列表/标题，DOM 远小于旧版（旧首页 HTML 262,886 bytes vs 新 10,333 bytes），**LCP 差异不能当作迁移收益**，等 24 页落完再复测。

### 3.2 商品图片字节（同一张图）

图源：`https://cdn.jsdelivr.net/gh/mercurjs/mercur@main/static/cloudpeak-starlet-sandal-1.png`（seed 商品 thumbnail）。

| 取法 | 字节 | Content-Type | 说明 |
| --- | --- | --- | --- |
| 旧版 `/_next/image?url=…&w=640&q=75`，`Accept: image/webp` | **5,612** | `image/webp` | Next 自带优化器 |
| 旧版同 URL，`Accept: */*` | 47,720 | `image/png` | 未协商 webp |
| 新版 `<img src=thumbnail>`（当前 spike） | **1,037,376** | `image/png` | 原图直出 |

结论（量化降级）：不做图片管线，单张图 **1,037,376 vs 5,612 bytes ≈ 185×**。迁移必须自带 loader（`@unpic/react` + CDN transform、sharp、或 Medusa 侧 transform），否则「图片」这条降级不可接受。

### 3.3 「后台改价/下架 → 前台可见」秒数

做法：Admin API 登录（`admin@fox-mall.dev`）→ `POST /admin/products/:id` 改 title → 同时轮询两版 PDP 记录新标题出现秒数 → 改回原值。

| 变更方式 | 旧版可见 | 新版可见 |
| --- | --- | --- |
| Admin API 改 title（触发事件、清缓存） | **0 s** | **0 s** |
| 直接 `psql UPDATE product SET title=…`（绕过事件） | 0 s（当时 Redis 未命中） | 105 s |
| 直接 SQL 后测 Store API | **> 240 s**（`MEDUSA_FF_CACHING` 的 Redis 缓存未失效） | 同左 |

结论：**真正的缓存层是 Medusa API 的 Redis（caching 模块），不是前端**。走 Admin API 的正常业务路径两版都是 0 s；绕过事件直改数据库才会出现分钟级延迟。前端 `staleTime` 只影响客户端导航后的重取，不影响 SSR 新鲜度 —— D1 的 30s 建议成立，且不依赖 CDN 失效策略。

## 4. harness 用法

```bash
# 1) 冻结 tag 的 worktree（首次；harness 的 --start 会自动建）
git worktree add <临时目录> storefront-next-frozen
cd <临时目录> && bun install && (cd packages/client && bun run build)

# 2) 旧版 :3000（Next dev），新版 :3001（Nitro 产物）
cd <临时目录>/apps/storefront && bun run dev
cd apps/storefront && PORT=3001 node .output/server/index.mjs

# 3) 对比（默认读 scripts/parity/routes.json，输出 parity/）
node apps/storefront/scripts/parity/run.mjs
node apps/storefront/scripts/parity/run.mjs --only "page:/,page:/products/[handle]"
node apps/storefront/scripts/parity/run.mjs --start     # 让 harness 自己拉起两个服务
```

产物：`parity/summary.md`（表）、`parity/summary.json`（机读）、`parity/<route>.diff`（去掉 `<script>/<style>/标签` 后的可见文本行级差异）。

已知限制（下一 lane 要补）：

1. 只比文本，不比 DOM 结构/属性/样式（图片、按钮态、ARIA 不在 diff 里）。
2. 旧版是 `next dev`；收尾验收必须 `next build && next start` 再跑一遍，否则 TTFB 不可比。
3. 受保护路由（`/dk/user/**` 9 条）需要登录态；harness 暂不带 JWT，旧版 307、新版 404，需加 `--cookie`。
4. 动态路由只取 1 个样本（`cloudpeak-starlet-sandal`）；`categories/{category}`、`collections/{handle}`、`sellers/{handle}` 还要各取 2–3 个真实 slug。
5. 图片/LCP 对比要等页面 1:1，当前数字只代表 spike。
