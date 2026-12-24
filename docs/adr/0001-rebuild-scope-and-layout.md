# ADR-0001 清空旧代码，用 Effect v4 重建多租户商城后端

- 日期：2026-12-24
- 状态：已接受（owner 决定）

## 背景

`fox-mall` 原实现是 Medusa/Mercur 之上的 marketplace 插件 + 三个前端（admin / vendor / storefront）+ 一堆框架包。owner 要求重新以 Effect v4 构建 B2B2C 多租户商城的核心后端：先做可验证的实验与 ADR，再交付纵向切片；支付渠道、佣金/结算/退款/券规则、部署目标、merchant of record 等产品决策不经手，只用可配置占位并列出选择题。

## 决定（owner 2026-12-24 两轮 grill 确认）

1. **清空 main**：直接在 main 上清空全部旧代码并提交；删除本地旧分支与旧 worktree；旧远程分支与旧 PR 保留归档不删。旧历史仍在 git 中。不再兼容旧 Mercur 代码与旧数据模型。
2. **交付方式**：每个工作包从 main 开分支、push、开 draft PR；完成后 mark ready，CI 绿即合并（squash）。不再按阶段停下来等 owner 确认：全部做完后本地部署 + 跑黑盒测试 + 出同业对比报告，再一次性汇报。
3. **仓库骨架**：Bun workspace 多包，区分前后端：
   - `packages/effect-ts` —— 后端唯一项目；
   - `packages/web-tenant` —— 租户端前端；
   - `packages/web-operator` —— 运营端前端。
   后端内部按 `domain / application / infra / transport` 分层，边界用 lint 规则机械强制；业务层不得 import 传输层。
4. **两个前端本轮范围**：可运行的骨架 + 最小业务页（登录、商品/订单列表、商户审核、对账等），不做视觉设计；沿用仓库既有的前端框架、组件库与视觉风格（不写明参考来源）；三个旧前端已随清空删除。
5. **保留登录封面**：登录页保留现有封面——左封面右 584px 表单；封面图形为无 `<text>` 的内联 SVG，徽标/品牌/大标语/说明句/底角是 HTML 元素。旧文件已归档到 bot `state/ref/fox-mall-login-cover/` 供前端 worker 取用。
6. **文档语言**：ADR / README / runbook / 选择题 / GLOSSARY 用中文；代码标识符、字段、API 用英文。commit 信息用中文。
7. **产品/偏好仍待 owner 决定**：见 `docs/choices-for-owner.md`。本轮仅做 config 占位：支付渠道只做适配器 + mock/沙箱；佣金/结算周期/退款政策/优惠券规则配置化；部署目标只做本地 compose；merchant of record 默认按「平台收钱再分账」跑通并写出两种模式的差异。
8. **版本纪律**：所有版本以当日 npm registry 实测为准并精确 pin，ADR 写明核对日期；Effect v4 API 只按已安装包里的类型/源码写法用，不套 v3 记忆。

## 代价与风险

- 旧 fox-mall 全部功能（店铺街、多商户 offer、旧 admin/vendor/storefront 页面、旧 E2E、旧 compose）丢失；旧 PR 分支不再能合入新 main（保留归档）。
- 两个前端只到骨架/最小业务页，不是完整后台。
- 默认 merchant of record = 平台收钱再分账，切换模式需在后续按 `docs/choices-for-owner.md` 决定后改配置/适配器。
