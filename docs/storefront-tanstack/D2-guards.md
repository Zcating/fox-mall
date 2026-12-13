# D2 · 四个会红的守卫（代码 + 违反演示）

位置：`apps/storefront/scripts/`；全部零依赖、`node` 直跑、exit code 即结果。
共同参数：`--root <dir>`（默认 `apps/storefront`），用于对任意树（fixture / 冻结 tag）跑同一套规则。

| 守卫 | 命令 | 当前树 | 作用 |
| --- | --- | --- | --- |
| route 薄度 + 身份测试 | `bun run guard:routes` | **exit 0** | `routes/**` ≤20 行、只 import 桶、无业务 JSX、有 component 绑定必须有同名 `.test.tsx` |
| feature 边界 | `bun run guard:boundaries` | **exit 0** | 深引、反向 import、跨 feature 环 |
| route 身份测试 | `bun run test:routes` | **exit 0**（4/4） | `Route.options.component === <FeaturePage>` |
| Next 残留 | `bun run guard:next` | **exit 1**（129 findings，Next 版还在） | `next` 依赖/脚本、`next/*` import、`next.config.*`、`src/proxy.ts`、`src/app/**` |

> `guard:next` 现在必红，是**设计如此**：本轮不删 Next 版（见 D4 与总结里的拍板项）。它的「绿」已在一个无 Next 的树上验证（见 4.）。

## 1. `check-route-thinness.mjs`

规则（逐条对应 D1）：

1. 行数：page/layout route ≤ 20；`api.*` server route ≤ 40 且必须有 `server: { handlers }`。
2. import 白名单：`react*`、`@tanstack/*`、`@/features/<name>`（桶，两段）；server route 另允许 `@/server/<domain>`。
3. JSX：只允许 `<Outlet />`（locale shell）；其余标签一律违规。
4. React hooks（`useState/useEffect/...`）禁止出现在 route。
5. 有 `component: <Ident>` → 必须有同名 `.test.tsx`；只有 `beforeLoad` + `redirect` 的重定向 route 豁免。

### 违反演示（实测）

改坏：在 `src/routes/index.tsx` 追加深引 + JSX：

```tsx
import { productDetailQueryOptions } from '@/features/catalog/lib/queries'

export function Sneaky() {
  return <div>{String(productDetailQueryOptions)}</div>
}
```

```
$ node scripts/check-route-thinness.mjs
exit=1
check-route-thinness: FAIL
  - src/routes/index.tsx: import "@/features/catalog/lib/queries" is not allowed in a route file
  - src/routes/index.tsx: contains JSX; pages belong in features/<name>/pages
```

还原后：`check-route-thinness: OK (5 route files)`（当时代码树为 5 个 route；`$locale` 原型后为 7 个）。

> 注：上表第一条文案来自旧版脚本，现行脚本输出为
> `renders <div>; only <Outlet /> shells may contain JSX in a route file`，
> 且新增了「深引 feature 子路径」与「缺身份测试」两类。

## 2. `check-feature-boundary.mjs`

规则：

- feature 内相对 import 不得越出自己目录；
- 绝对 import 只允许 `@/lib`、`@/components`、`@/types`、`@/styles`、`@/server/<domain>`、`@/features/<other>`（**仅桶**）；
- 禁止 `@/routes`、`@/router`、`@/start`、`@/routeTree.gen`（单向依赖）；
- feature 内禁止直接 import `@fox-mall/client` 与 `@medusajs/*`（必须经 `@/server`）；
- 每个 feature 必须有 `index.ts` 公开面；
- feature 之间按桶 import 建图，DFS 环检测。

### 违反演示（实测）

(a) 深引：

```
$ node scripts/check-feature-boundary.mjs
exit=1
check-feature-boundary: FAIL
  - src/features/spike/pages/sdk-probe.tsx: deep feature import "@/features/catalog/pages/catalog-index"; use @/features/<name> barrel
```

(b) 成环（临时 fixture，`--root` 指向它）：

```
a/src/features/a/pages/a.tsx: import { B } from '@/features/b'
b/src/features/b/pages/b.tsx: import { A } from '@/features/a'

$ node scripts/check-feature-boundary.mjs --root <fixture>/cycle
exit=1
check-feature-boundary: FAIL
  - feature dependency cycle: a -> b -> a
```

还原/正常树：`check-feature-boundary: OK (2 features, 345 source files)`。

## 3. route 身份测试

每个有 `component` 的 route 一个 `.test.tsx`（照 erp `routes/me.test.tsx:5-8`），跑在 `bun test`（本仓已有 bun，无需新增 vitest/vite-plus）：

```
apps/storefront/src/routes/$locale.test.tsx
apps/storefront/src/routes/$locale/index.test.tsx
apps/storefront/src/routes/$locale/products.$handle.test.tsx
apps/storefront/src/routes/sdk-probe.test.tsx
```

```
$ bun test src/routes
 4 pass
 0 fail
 4 expect() calls
```

### 违反演示（实测）

把 `sdk-probe.tsx` 的 `component: SdkProbePage` 改成 `component: CatalogIndexPage`：

```
$ bun test src/routes/sdk-probe.test.tsx
exit=1
 0 pass
 1 fail
```

还原后 4/4 通过。

## 4. `check-next-residue.mjs`

规则：`apps/storefront` 下出现任一即 exit 1 —— `next` / `next-*` / `@next/*` / `eslint-config-next` 依赖、`dev|build|start|lint` 脚本里跑 `next`、`next.config.*`、`next-env.d.ts`、`src/app/`、`src/proxy.ts`、任何 `src/**` 文件 import `next` 或 `next/*`。

### 演示 A：当前树（Next 还在，应为红）

```
$ node scripts/check-next-residue.mjs
exit=1
check-next-residue: FAIL (129 findings)
  - apps/storefront/package.json: dependencies still declares "next"
  - apps/storefront/package.json: devDependencies still declares "eslint-config-next"
  - apps/storefront/package.json: script "dev" still runs next ("next dev --turbopack")
  - apps/storefront/next.config.ts exists
  - apps/storefront/src/app still exists
  - apps/storefront/src/proxy.ts still exists
  - src/app/[locale]/(main)/products/[handle]/page.tsx: imports "next"
  - src/components/organisms/ProductCard/ProductCard.tsx: imports "next/image"
  - src/lib/data/cookies.ts: imports "next/headers"
  ...（共 129 条，覆盖 100+ 文件的 next/image、next/link、next/navigation、next/cache、next/headers）
```

这同时是一份**迁移工作量清单**：129 条里 `next/image` 与 `next/link` 占大头，是本轮未触及的组件层（D4 的 24 页台账列出受影响页面）。

### 演示 B：无 Next 的树（应为绿）

```
$ node scripts/check-next-residue.mjs --root <fixture 仅含 package.json + src/routes/index.tsx>
exit=0
check-next-residue: OK (no Next.js runtime left)
```

迁移收尾时把上面那句换成默认 root 即可；退出条件写在 D4 的「下一步」。

## 5. 与 CI 的接线建议

```jsonc
// apps/storefront/package.json（已加）
"guard:routes": "node scripts/check-route-thinness.mjs",
"guard:boundaries": "node scripts/check-feature-boundary.mjs",
"guard:next": "node scripts/check-next-residue.mjs",
"test:routes": "bun test src/routes",
"guard": "bun run guard:routes && bun run guard:boundaries && bun run test:routes && bun run guard:next"
```

`routeTree.gen.ts` 漂移检查（建议加到根 CI，等 Next 删除后再启用）：

```
cd apps/storefront && bun run build:tanstack
git diff --exit-code -- src/routeTree.gen.ts
```
