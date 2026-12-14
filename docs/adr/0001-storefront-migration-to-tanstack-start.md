---
status: accepted
---

# storefront 迁移到 TanStack Start（并存灰度替换，不原地换包）

Mercur 的买家前台 `apps/storefront` 现在跑在 Next.js 16.4.5 的 RSC + server actions 之上；我们决定把它迁到 TanStack Start（SSR + server functions 直连 Medusa Store API），动机是 TanStack Router/Query 的端到端类型安全与生态，而不是 SSR 本身。落地方式是**在 fork 内新增一个 TanStack Start 应用、Next 版原样保留**的并存灰度替换；UI 层保持 `@medusajs/ui` 不动，locale 仍走现有 `[locale]` URL 段，缓存 tag 失效改为 server fn + Query `staleTime` 的近似方案。

落点：只改本 fork（`Zcating/fox-mall`，本 fork 已由 `mercur` 改名），**不推上游 `mercurjs/mercur`**；部署维持自托管 Node/Docker。可行性调研已完成，报告维护在业主侧、不随本仓库入库；报告结论为「可行，但性质是重写数据流 + 逐页对照回归」。实施刚起头：TanStack 脚手架、四个守卫与迁移蓝图已入库 `main`，**逐页 1:1 移植尚未开始**（`apps/storefront/scripts/parity/routes.json` 里 24 page + 7 layout 全为 `not_started`，`guard:next` 必红是文档声明的预期态）。

## Considered Options

- **保留 Next.js，只把路由与数据层换成 TanStack Router/Query**：迁移面最小，但两套框架长期共存，类型贯通只能到前端层，拿不到 server function 形态 —— 否决。
- **纯客户端 SPA（TanStack Router 当 SPA 路由器）**：成本最低，但丢掉 SSR 与 SEO，商城首页与商品页不可接受 —— 否决。
- **原地替换 `apps/storefront`**：不留退路，无法做「旧版 vs 新版」逐页对照，也失去回滚路径 —— 否决，改为并存。
- **推给上游 `mercurjs/mercur`**：价值最大（上游拿到完整 storefront），但受上游节奏与商业路线约束；本仓库是自用 fork，暂不推 —— 否决（可后续重议）。
- **同时改造 admin / vendor 面板的路由（react-router-dom → TanStack Router）**：面板侧 304/186 条路由、273+372 处 react-router-dom 引用，且自带 `virtual:mercur/*` 的 Vite 专属扩展体系 —— 本次明确不做，面板不在范围内。

## Consequences

- **缓存语义降级**：`next/cache` 的 `cacheLife`/`cacheTag`/`revalidateTag`/`revalidatePath` 在 TanStack Start 侧无等价物，改用 server fn + Query `staleTime` 近似。首屏 TTFB 会变化，「后台改价/下架 → 前台可见」的延迟会变差，需要把实测延迟写进运营口径。
- **`next/image` 无等价物**：图片优化缺失，图片体积与 LCP 需单独回归并单列验收，不能混进「零回归」口径。
- **RSC 语义损失**：流式渲染、组件级缓存、服务端数据依赖都没有对应物，感知性能会退；缓解办法是关键页用 server fn 直出、其余页走 Query。
- **「零回归」当前没有自动化护栏**：storefront 内 0 单测、`turbo.json` 无 `test` 任务，只有打 live stack 的 Playwright e2e。因此开做前必须先冻结旧版 24 个 page + 7 个 layout 的行为基线，否则「零回归」只是主观判断。
- **fork 分叉成本由本仓库承担**：上游升级时 `apps/storefront`（约 1.8 万行 ts/tsx）的冲突面要自己解；新应用与旧应用目录隔离以减少交叉冲突。
- **有现成资产可复用**：已有同栈的 TanStack Start 样板应用（server function + Query + SSR 集成 + 鉴权 middleware）可直接参照；也有现成的 `createServerFn` lint 守卫先例，可改造成「Medusa SDK 只能在 server 侧调用」的规则。
