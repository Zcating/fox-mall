# fox-mall Marketplace

fox-mall 是在 Medusa 之上叠加的多卖家交易市场：平台方（Operator）经营整个市场，Seller 以店铺身份通过 Master Product 与 Offer 售卖商品，买家在 Store 下单后系统按 Seller 拆单。以下术语是产品、权限与 API 讨论中的统一语言。

## Language

**Operator**:
平台方的运营人员，通过 Admin Panel 与 Admin API 管理整个市场、所有 Seller 与所有 Master Product。
_Avoid_: Admin user, 平台管理员

**Seller**:
市场中的一个店铺实体，拥有成员、库存地点、Shipping Profile 与 Offer；Vendor Portal 与 Vendor API 中的所有读写都限定在单个 Seller 范围内。
_Avoid_: Vendor, Store, 商家, 店铺

**Member**:
属于某个 Seller 的登录用户，可以同时属于多个 Seller 并通过切换店铺进入不同上下文；每个 Seller 至少有一个 admin Member。
_Avoid_: User, Admin, 店员

**Master Product**:
共享商品目录中的商品定义，不属于任何 Seller；包含标题、描述、属性、变体、分类等目录信息，本身不带 Seller 专属的价格与库存。
_Avoid_: Product, 商品, 店铺商品

**Product–Seller Link**:
`product_seller` 表中把 Master Product 与 Seller 关联起来的一行，是 Operator 把产品分配给 Seller 的 allowlist 记录。
_Avoid_: Product seller restriction, eligibility, 限制表

**My Product（我的产品）**:
对某个 Seller 而言满足任一条件的 Master Product：Seller 自己创建提交的、Operator 通过 Product–Seller Link 分配给该 Seller 的、或该 Seller 已经在其上有 Offer 的。Vendor API 的读写与创建 Offer 都只对 My Product 生效，其余产品对外表现为不存在。
_Avoid_: Visible product, Seller product, Owned product, 可售商品

**Offer**:
Seller 针对某个 Master Product 的变体发布的一条售卖信息，承载 Seller 自己的 SKU、由 Offer 限定作用域的 Price 与 Inventory、以及 Shipping Profile；购物车与订单行项记录所购买的 Offer。
_Avoid_: Listing, 商品, SKU

**Product Change**:
产品编辑审核流水线中的不可变记录，把每一次产品改动拆成带类型的 Action（如 `PRODUCT_ADD`、`UPDATE`、`VARIANT_ADD`），并记录提交者、状态与审批结果。
_Avoid_: Edit request, 修改申请

**Order Group**:
一次跨 Seller 购物车结算后生成的父级记录，聚合按 Seller 拆分出的多个子订单、Payment 与整体状态。
_Avoid_: Parent order, 主订单
