---
status: accepted
---

# Vendor 产品可见性收紧为「我的产品」

## Context

旧规则把 Master Product 当作一个所有卖家共享的货架：卖家可见的产品 = 自己提交的产品（任意状态）+ 所有已发布且未被 `product_seller` 限制给其他卖家的产品。`product_seller` 只是「排除其他卖家」的 allowlist，没有任何链接、也没有被排除的已发布产品对全部卖家可见。

本地 seed 的 50 个 Master Product 全部是已发布、全局可售状态，`product_seller` 0 行，于是 5 个 seller 每个都能在 Vendor Portal 看到全部 50 个产品，也能读别人的产品、发修改提案，并对任意全局已发布产品建 Offer。owner 决定收紧为一个店铺只可见、只可操作自己的产品，并把「我的产品」定为唯一口径。

## Decision

- **My Product（我的产品）** 是一行产品对 seller `S` 的三条件并集，任一成立即可：
  1. `S` 自己创建提交的产品：`product_change_action.action = PRODUCT_ADD` 且对应 `product_change.created_by = S`（任意状态）。
  2. admin 通过 `product_seller` 链接把产品分配给了 `S`。
  3. `S` 在该产品上已经有 Offer（`offer.seller_id = S` 且 `offer.product_id = product.id`），用于允许对已有产品追加新变体 Offer。
- **读写统一收紧**：Vendor API 中所有产品读取与写入路由（产品列表/详情/预览/变体/属性批处理/取消变更、产品变体列表、collection/category/sales-channel 的产品关联等）只对 My Product 生效，其他产品一律返回 404。`PRODUCT_REQUEST` 开关打开时也不能对非 My Product 提交修改提案。
- **Offer 创建校验**：创建 Offer 时每个 Offer 对应的产品必须属于该 seller 的 My Product，否则拒绝（`NOT_ALLOWED`）。
- **索引与查询图同口径**：将 `product_change_action`、`product_seller`、`offer` 三路查出的产品 id 合并后，同时在搜索索引路径与 `query.graph` 路径使用同一个 id 集合过滤，不保留旧的全局已发布直通规则。
- **Admin 语义**：admin 创建或保留 `globally_available=true` 且没有 `product_seller` 链接的产品，对 vendor 隐藏；admin 在 product organization 的 `seller_ids`（`/admin/products/:id/sellers`）把产品分配给 seller 后才对该 seller 可见。admin UI 控件不变，只调整后端语义。
- **现有数据回填**：对本地 `medusa-v2` 按现有 `(product_id, seller_id)` Offer 关系回填 `product_seller` 链接（50 个产品分布 1–5 个卖家，共 130 行），使存量卖家的可见产品数与实际拥有 Offer 的产品数一致；50 个产品、1003 个 Offer 与 storefront 数据保持不变。
- **Seed 同步**：`apps/api/src/scripts/seed.ts` 在创建 Offers 前按同样的 `(product, seller)` 配对幂等写入 `product_seller` 链接，新库或清空重建后与回填后的库同一口径。

## Consequences

- 本地 `medusa-v2` 需执行一次 130 行 `product_seller` 回填；Seed 重新执行时也会写入相同链接。回填后 5 个 seed 卖家各自可见 22–31 个产品，不再可见全站 50 个。
- admin 创建的全局产品默认对 vendor 不可见，需要显式填写 `seller_ids` 分配给卖家；未分配的全局产品对任何卖家都隐藏。
- 旧行为被破坏：全局已发布产品不再自动对所有卖家可见；创建 Offer 不能再针对任意全局已发布产品；非 My Product 的修改提案不再进入审核队列，而是直接 404。
- 文档与术语同步：`docs/PRODUCT.md`、`docs/ARCHITECTURE.md` 更新可见性规则，根目录新增 `GLOSSARY.md` 统一 Master Product、Product–Seller Link、My Product、Offer 等术语。
