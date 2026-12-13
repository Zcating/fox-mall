# storefront → TanStack Start：一页结论与施工顺序

分支：`feat/storefront-tanstack`（基点 `7090dca`，即改名 lane 的 HEAD；tag `storefront-next-frozen` 指同一提交，**未 push**）。
状态：**可行**（有 2 个前置条件，见 §3）。本轮交付蓝图 + 四个守卫 + spike + 双跑 harness，不含 24 页实现。

## 1 一页结论

| 判断 | 依据（一句话） |
| --- | --- |
| **可行** | 目标版本组合（start 1.170.1 / router 1.171.0 / query 5.108.7 / vite 8.4.2 / nitro 3.0.261211-rc）在本仓原地跑通：`vite build` → `node .output/server/index.mjs` → `/dk` 与 `/dk/products/$handle` 返回带真实商品名的 SSR HTML；`@fox-mall/client` 与 `@medusajs/js-sdk` 在 Nitro ESM 产物里都开箱可用。 |
| 有条件可行 · 条件 1 | **CSRF 必须显式建 `src/start.ts`**：不建时（dev/prod 实测）cross-site POST 200 放行；默认选项又会把顶部导航和无 header 的 curl/健康检查 403。必须用 `{secFetchSite:['same-origin','none'], allowRequestsWithoutOriginCheck:true}`（D3 §4.2）。 |
| 有条件可行 · 条件 2 | **图片管线必须一起迁**：不做 loader 时单张商品图 1,037,376 bytes vs 旧版 5,612 bytes（≈185×），这条降级不可接受（D4 §3.2）。 |
| 不可行项 | 无。缓存不构成阻塞：走 Admin API 的正常路径两版都是 0 s 可见；分钟级延迟只出现在绕过事件直改 DB 时，属 Medusa API 的 Redis 缓存行为（D4 §3.3）。 |

## 2 交付物地图

| 交付 | 文件 |
| --- | --- |
| D1 目录契约（adopt/adapt/reject + 七个必答） | `docs/storefront-tanstack/D1-directory-contract.md` |
| D2 四个守卫 + 违反演示 | `docs/storefront-tanstack/D2-guards.md`、`apps/storefront/scripts/check-*.mjs`、`apps/storefront/src/routes/**/*.test.tsx` |
| D3 spike（含失败原文与踩坑） | `docs/storefront-tanstack/D3-spike.md` |
| D4 台账（24+7）+ 双跑 harness + 三条度量 | `docs/storefront-tanstack/D4-ledger.md`、`apps/storefront/scripts/parity/{routes.json,run.mjs}`、`apps/storefront/parity/*` |
| 机器可读的路由表 | `apps/storefront/scripts/parity/routes.json`（31 条：24 page + 7 layout） |

代码落点：`apps/storefront/{vite.config.mts, src/{router.tsx,start.ts,routes/**,server/**,features/**}}`（见 D3 §2）。

## 3 基线对账（磁盘重算，覆盖任务书的旧数字）

命令：`node <recon>`（`git ls-files` + 读文件统计，见下）；结果：

| 指标 | 任务书 §2 | 磁盘实测（tag `storefront-next-frozen`） | 说明 |
| --- | --- | --- | --- |
| ts/tsx 文件（`src/**`） | 321 | **321** ✅ | 全 `apps/storefront` 口径是 326（多出 5 个根级配置/故事文件） |
| 代码行（`src/**`） | 17,939 | **21,552**（含空行/注释的总行数） | 任务书应是「非空/代码行」口径；本报告一律用「总行数」并标注 |
| page / layout | 24 / 7 | **24 / 7** ✅ | — |
| `'use server'` | 5（`src/lib/data/`） | **5** ✅ | — |
| `sdk.store.*` | 47 处 / 11 文件 | **47 处 / 11 文件** ✅ | — |
| 客户端 SDK 调用 | 0 | **0** ✅ | 全在 `src/lib/data/*`（server） |
| `'use client'` 文件 | 未给 | **102** | 新增口径，供组件层迁移评估 |

改名 lane 没有改变这些结构数字（`@mercurjs/*`→`@fox-mall/*` 只是路径字符串）。**以磁盘为准**。

## 4 下一步施工顺序（每步写清前置与验收命令）

| # | 工作 | 前置 | 验收命令（必须绿） |
| --- | --- | --- | --- |
| 1 | **图片管线**：`features/media` + `<ProductImage>`（CDN transform 或 sharp），替换 `next/image` | D3 已完成 | `node apps/storefront/scripts/check-next-residue.mjs --root <porting-tree>` 中对 `next/image` 的计数逐轮下降；单图字节 ≤ 旧版 webp 的 1.2× |
| 2 | **catalog 三页**：`/dk`、`/dk/categories`、`/dk/categories/$category`、`/dk/collections/$handle`、`/dk/products/$handle`、`/dk/sellers/$handle` | #1 | `bun run guard:routes && bun run guard:boundaries && bun run test:routes`；`node scripts/parity/run.mjs --only "page:/,page:/products/[handle]"` 输出 `parity: yes` |
| 3 | **auth 三页 + 受保护路由的 JWT 校验**：login/register/forgot-password/reset-password + `beforeLoad` 读 `_medusa_jwt` | #2 | harness 加 `--cookie` 后 `/dk/user/**` 由 307/404 变 200/200；401 时 `router.tsx` 全局跳 `/$locale/login` |
| 4 | **cart/checkout**：`src/server/cart.ts` 的 `createServerFn` + `features/cart` | #3 | cart 加入/改数量/删除的 3 个 e2e（现有 `e2e-tests` 2 个 spec 打 live stack，可延用） |
| 5 | **order 四页 + account 五页** | #3 | 台账 24 行 status 全 `完成`；`parity/summary.md` 无 `200/404` |
| 6 | **删除 Next**：`src/app/**`、`next.config.ts`、`src/proxy.ts`、`next-env.d.ts`、`next`/`eslint-config-next`/storybook-next 依赖与 4 个 next 脚本 | #1–#5 | `bun run guard:next` exit 0；`grep -c '"next"' bun.lock` 归零；`bun run build` 13/13 |
| 7 | **收尾度量**：用 `next build && next start` 对旧版重跑 harness，LCP/TTFB/图片字节三张表重填 | #6 | `parity/summary.md` 全 yes；三条度量与「回归」分列（本轮已建表） |

## 5 需要业主拍板（给选项 + 基于观测的推荐，不替业主决定）

1. **是否本轮就删 Next 版？**
   - A（推荐）：先按 §4 #1–#5 移植，最后一步 #6 删。理由：现在删会把 24 页唯一实现从工作分支移走，只剩 tag 可查；守卫 `guard:next` 现在就要红着，等 #6 才转绿（已在无 Next 的 fixture 上验证过它确实会转绿）。
   - B：立刻删、只留 tag。理由：彻底杜绝双运行时；代价是接下来所有页面工作都只能对着 tag 读代码。
2. **`[locale]` 形态**：推荐 `$locale` 真参数（已原型验证：`/`→307→`/de`、`/dk` 200、`/us` 404、`useParams` 类型安全）。备选 pathless `_locale` + 中间件重写，会把公开 URL 从 `/{country}/...` 改掉。
3. **图片管线选型**：A（推荐）CDN 侧 transform（jsDelivr/Cloudflare Images/Medusa 插件），B `sharp` 自托管。观测依据：同一图 webp 5.6 KB vs 原图 1.0 MB，任何方案都必须压缩，瓶颈是「谁来压」。需要知道生产图片域名才能定。
4. **CSRF 策略**：推荐 `secFetchSite:['same-origin','none']` + `allowRequestsWithoutOriginCheck:true`（保留浏览器侧 CSRF 防护，同时不误伤健康检查/curl）。若要求「无 header 的 POST 也拒绝」，需给 harness/探活加 header。
5. **`staleTime`**：推荐 30 s（SSR 恒新鲜，30 s 只影响客户端导航重取）。若业主希望「后台改价在客户端也秒级」，改 0 + `refetchOnMount`，代价是导航抖动。
6. **`routeTree.gen.ts` 入库**：推荐入库 + CI 漂移检查（`bun run build:tanstack && git diff --exit-code`）。

## 6 本轮没做（明确边界）

- 24 页实现、图片管线、JWT 校验、cart/checkout 逻辑、order/account 页面；
- 删除 Next 版与依赖；
- `next build`/`next start` 作为旧版基准（本轮旧版用 `next dev`，已在 D4 标注为不公平基准）；
- 推 tag、开 PR、推送任何远端。
