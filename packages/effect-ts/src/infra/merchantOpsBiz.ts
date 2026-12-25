import { randomBytes, randomUUID } from "node:crypto"
import { Clock, Effect, Layer } from "effect"
import { SqlError } from "effect/sql"
import type { SqlClient } from "effect/sql"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import { MerchantOpsBizService } from "../application/merchantOps.ts"
import { PlatformTx, TenantTx } from "../application/ports.ts"
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PersistenceError,
  PolicyRejectedError,
  ValidationError,
  type AppError
} from "../domain/errors.ts"
import { isPlatformActor, type RequestContext } from "../domain/identity.ts"
import type {
  Campaign,
  CampaignRule,
  CampaignStatus,
  CampaignTemplate,
  CampaignType,
  Contract,
  ContractEvent,
  ContractStatus,
  ContractTemplate,
  CrmFollowup,
  CrmLevelRule,
  CrmMember,
  MerchantMetric,
  Purchase,
  QualificationItem,
  ReviewItemView,
  ReviewReasonStat,
  ReviewSettings,
  Supplier
} from "../domain/merchantUi.ts"
import { PlatformDb, requireSql } from "./db/Database.ts"

const withSql = <A>(
  fn: (sql: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError | AppError>
): Effect.Effect<A, AppError> =>
  Effect.gen(function*() {
    const sql = yield* requireSql
    return yield* fn(sql)
  }).pipe(
    Effect.mapError((error) =>
      error instanceof SqlError.SqlError ? new PersistenceError({ message: error.message }) : error
    )
  )

const withPlatformSql = <A>(
  sql: SqlClient.SqlClient,
  fn: (sql: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError | AppError>
): Effect.Effect<A, AppError> =>
  fn(sql).pipe(
    Effect.mapError((error: SqlError.SqlError | AppError) =>
      error instanceof SqlError.SqlError ? new PersistenceError({ message: error.message }) : error
    )
  )

const assertMerchantEndpoint = (ctx: RequestContext): Effect.Effect<void, ForbiddenError> =>
  ctx.actor.tenantId === ctx.tenant.id && !isPlatformActor(ctx.actor.roles)
    ? Effect.void
    : Effect.fail(new ForbiddenError({ message: "cross_tenant_forbidden" }))

const pad2 = (value: number): string => String(value).padStart(2, "0")

const formatMd = (ms: number): string => {
  const date = new Date(ms)
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

const formatYmd = (ms: number): string => {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

const formatYmdHm = (ms: number): string => {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

const parseIntOr = (value: string | undefined, fallback: number): number => {
  if (value === undefined) return fallback
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : fallback
}

const nonEmptyOr = (value: string | undefined, fallback: string): string =>
  value !== undefined && value.trim().length > 0 ? value : fallback

const loadKpis = (
  sql: SqlClient.SqlClient,
  tenantId: string,
  scope: string
): Effect.Effect<ReadonlyArray<MerchantMetric>, SqlError.SqlError> =>
  sql
    .unsafe<{ readonly label: string; readonly value: string; readonly desc: string }>(
      `SELECT label, value, "desc" FROM merchant_kpi_cards
       WHERE tenant_id = $1 AND scope = $2
       ORDER BY sort ASC, id ASC`,
      [tenantId, scope]
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => ({
          label: row.label,
          value: row.value,
          desc: row.desc
        }))
      )
    )

const CRM_LEVELS: ReadonlyArray<CrmLevelRule> = [
  { name: "普通会员", threshold: "无门槛", perk: "无折扣 · 积分 1 倍" },
  { name: "银卡", threshold: "累计消费 1,000", perk: "享 95 折 · 积分 1.5 倍" },
  { name: "金卡", threshold: "累计消费 5,000", perk: "享 9 折 · 积分 2 倍" },
  { name: "黑卡", threshold: "累计消费 20,000", perk: "享 85 折 · 生日礼 + 专属客服" }
]

const CAMPAIGN_TYPE_LABELS: Readonly<Record<CampaignType, string>> = {
  coupon: "优惠券",
  seckill: "秒杀",
  groupbuy: "拼团",
  fullreduce: "满减"
}

const CAMPAIGN_STATUS_LABELS: Readonly<Record<CampaignStatus, string>> = {
  draft: "草稿",
  scheduled: "待排产",
  active: "进行中",
  ended: "已完成"
}

const CAMPAIGN_TYPES: ReadonlyArray<string> = ["coupon", "seckill", "groupbuy", "fullreduce"]
const CAMPAIGN_STATUSES: ReadonlyArray<string> = ["draft", "scheduled", "active", "ended"]

const CONTRACT_STATUS_LABELS: Readonly<Record<ContractStatus, string>> = {
  draft: "草稿",
  dept_review: "待审核",
  finance_review: "待审核",
  boss_review: "待审核",
  pending_sign: "待签署",
  active: "已通过",
  rejected: "已拒签",
  expired: "已到期"
}

const CONTRACT_REVIEW_STATUSES: ReadonlyArray<string> = [
  "dept_review",
  "finance_review",
  "boss_review",
  "pending_sign"
]

const PURCHASE_STATUSES: ReadonlyArray<string> = ["待审核", "进行中", "已完成", "已取消"]

const parseRule = (text: string): CampaignRule => {
  try {
    const parsed = JSON.parse(text) as unknown
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as CampaignRule
    }
    return {}
  } catch {
    return {}
  }
}

const invalidContractTransition = (action: string, status: string): PolicyRejectedError =>
  new PolicyRejectedError({
    code: "invalid_contract_transition",
    message: `action ${action} not allowed in status ${status}`
  })

const loadUserNames = (
  sql: SqlClient.SqlClient,
  ids: ReadonlyArray<string>
): Effect.Effect<Map<string, string>, SqlError.SqlError> =>
  Effect.gen(function*() {
    if (ids.length === 0) return new Map<string, string>()
    const unique = [...new Set(ids)]
    const placeholders = unique.map((_, index) => `$${index + 1}`).join(", ")
    const rows = yield* sql.unsafe<{ readonly id: string; readonly name: string }>(
      `SELECT id, name FROM users WHERE id IN (${placeholders})`,
      unique
    )
    return new Map(rows.map((row) => [row.id, row.name] as const))
  })

interface ProfileRow {
  readonly customer_id: string
  readonly phone: string
  readonly level: string
  readonly tag: string
  readonly points: number
}

interface OrderAggRow {
  readonly customer_id: string
  readonly order_count: number
  readonly total_spend_cents: number
  readonly last_order_at_ms: number | null
}

interface FollowupRow {
  readonly id: string
  readonly customer_id: string
  readonly kind: string
  readonly content: string
  readonly created_by: string
  readonly created_at_ms: number
}

interface CampaignPickRow {
  readonly id: string
  readonly name: string
}

interface ReviewRow {
  readonly id: string
  readonly customer_id: string
  readonly product_id: string
  readonly rating: number
  readonly content: string
  readonly created_at_ms: number
  readonly customer_name: string | null
}

interface ReplyRow {
  readonly review_id: string
  readonly content: string
  readonly created_at_ms: number
}

interface ProductRow {
  readonly id: string
  readonly title: string
}

interface DistributionRow {
  readonly label: string
  readonly pct: number
  readonly count: number
}

interface ReviewSettingsRow {
  readonly auto_reply: boolean
  readonly auto_reply_template: string
  readonly updated_at_ms: number
}

interface CampaignRow {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly status: string
  readonly description: string
  readonly start_at_ms: number
  readonly end_at_ms: number
  readonly rule: string
  readonly participants: number
  readonly gmv_cents: number
}

interface CampaignTemplateRow {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly description: string
  readonly rule: string
}

interface PurchaseRow {
  readonly id: string
  readonly purchase_no: string
  readonly material: string
  readonly quantity_label: string
  readonly supplier_id: string
  readonly supplier_name: string
  readonly status: string
  readonly tracking: string
  readonly inbound_note: string
  readonly amount_cents: number
  readonly contract_no: string | null
  readonly created_at_ms: number
}

interface SupplierRow {
  readonly id: string
  readonly name: string
  readonly category: string
  readonly terms: string
  readonly rating: string
  readonly status: string
}

interface ContractRow {
  readonly id: string
  readonly contract_no: string
  readonly counterparty: string
  readonly contract_type: string
  readonly amount_cents: number
  readonly sign_method: string
  readonly status: string
  readonly quota_reserved: boolean
  readonly effective_at_ms: number | null
  readonly expires_at_ms: number | null
  readonly signed_at_ms: number | null
  readonly updated_at_ms: number
}

interface ContractEventRow {
  readonly id: string
  readonly contract_id: string
  readonly action: string
  readonly detail: string
  readonly actor_name: string
  readonly created_at_ms: number
}

interface ContractTemplateRow {
  readonly id: string
  readonly name: string
  readonly contract_type: string
  readonly description: string
}

interface QuotaRow {
  readonly total: number
  readonly used: number
}

interface ShopProfileRow {
  readonly display_name: string
  readonly announcement: string | null
}

interface ShopSettingsRow {
  readonly main_category: string
  readonly intro: string
  readonly business_status: string
  readonly delivery_scope: string
  readonly theme: string
}

interface NotificationRow {
  readonly new_order: boolean
  readonly after_sale: boolean
  readonly contract_expiry: boolean
}

interface QualificationRow {
  readonly id: string
  readonly name: string
  readonly status_label: string
  readonly note: string
  readonly tone: string
}

interface KpiKeyValueRow {
  readonly key: string
  readonly value: string
}

const toPurchase = (row: PurchaseRow): Purchase => ({
  id: row.id,
  purchaseNo: row.purchase_no,
  material: row.material,
  quantityLabel: row.quantity_label,
  supplierId: row.supplier_id,
  supplierName: row.supplier_name,
  status: row.status,
  tracking: row.tracking,
  inboundNote: row.inbound_note,
  amountCents: row.amount_cents,
  contractNo: row.contract_no,
  createdAtMs: row.created_at_ms
})

export const MerchantOpsBizLive = Layer.effect(
  MerchantOpsBizService,
  Effect.gen(function*() {
    const tenantTx = yield* TenantTx
    yield* PlatformTx
    const platformDb = yield* PlatformDb
    const audit = yield* AuditService

    const getCrm: MerchantOpsBizService["Service"]["getCrm"] = Effect.fn("MerchantOpsBiz.getCrm")(
      function*(ctx) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.crm.read", {
          action: "merchant.crm.get",
          objectType: "crm",
          objectId: ctx.tenant.id
        })
        const tenantId = ctx.tenant.id
        const data = yield* tenantTx.run(
          tenantId,
          withSql((sql) =>
            Effect.gen(function*() {
              const kpis = yield* loadKpis(sql, tenantId, "crm")
              const profiles = yield* sql.unsafe<ProfileRow>(
                `SELECT customer_id, phone, level, tag, points
                 FROM merchant_crm_profiles
                 WHERE tenant_id = $1
                 ORDER BY created_at_ms ASC, id ASC`,
                [tenantId]
              )
              const orders = yield* sql.unsafe<OrderAggRow>(
                `SELECT customer_id,
                   COUNT(*)::int AS order_count,
                   COALESCE(SUM(CASE WHEN status NOT IN ('created', 'pending_payment', 'cancelled')
                     THEN payable_cents ELSE 0 END), 0)::int AS total_spend_cents,
                   MAX(created_at_ms)::double precision AS last_order_at_ms
                 FROM orders
                 WHERE tenant_id = $1
                 GROUP BY customer_id`,
                [tenantId]
              )
              const followups = yield* sql.unsafe<FollowupRow>(
                `SELECT id, customer_id, kind, content, created_by,
                   created_at_ms::double precision AS created_at_ms
                 FROM merchant_crm_followups
                 WHERE tenant_id = $1
                 ORDER BY created_at_ms DESC, id DESC`,
                [tenantId]
              )
              return { kpis, profiles, orders, followups }
            })
          )
        )
        const names = yield* withPlatformSql(platformDb.sql, (sql) =>
          loadUserNames(
            sql,
            data.profiles.map((profile) => profile.customer_id)
          )
        )
        const orderMap = new Map(data.orders.map((row) => [row.customer_id, row] as const))
        const members: ReadonlyArray<CrmMember> = data.profiles.map((profile) => {
          const agg = orderMap.get(profile.customer_id)
          const last = agg?.last_order_at_ms ?? null
          return {
            customerId: profile.customer_id,
            name: names.get(profile.customer_id) ?? "客户",
            phoneMasked: profile.phone,
            level: profile.level,
            points: profile.points,
            totalSpendCents: agg?.total_spend_cents ?? 0,
            lastOrderLabel: last === null ? "—" : formatYmd(last),
            tag: profile.tag,
            orderCount: agg?.order_count ?? 0
          }
        })
        const followupViews: ReadonlyArray<CrmFollowup> = data.followups.map((row) => ({
          id: row.id,
          customerId: row.customer_id,
          kind: row.kind,
          content: row.content,
          createdBy: row.created_by,
          createdAtMs: row.created_at_ms
        }))
        return {
          kpis: data.kpis,
          members,
          levels: CRM_LEVELS,
          followups: followupViews
        }
      }
    )

    const createCrmFollowup: MerchantOpsBizService["Service"]["createCrmFollowup"] = Effect.fn(
      "MerchantOpsBiz.createCrmFollowup"
    )(function*(ctx, customerId, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.crm.write", {
        action: "merchant.crm.followup_create",
        objectType: "crm_followup",
        objectId: customerId
      })
      const content = input.content.trim()
      if (content.length === 0) {
        return yield* new ValidationError({ message: "content is required" })
      }
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const profiles = yield* sql.unsafe<{ readonly customer_id: string }>(
              `SELECT customer_id FROM merchant_crm_profiles WHERE tenant_id = $1 AND customer_id = $2`,
              [tenantId, customerId]
            )
            if (profiles.length === 0) {
              return yield* new NotFoundError({ resource: "crm_member", id: customerId })
            }
            const nowMs = yield* Clock.currentTimeMillis
            const id = randomUUID()
            yield* sql`
              INSERT INTO merchant_crm_followups (
                id, tenant_id, customer_id, kind, content, created_by, created_at_ms
              ) VALUES (
                ${id}, ${tenantId}, ${customerId}, ${"跟进"}, ${content}, ${ctx.actor.name}, ${nowMs}
              )
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.crm.followup_create",
              objectType: "crm_followup",
              objectId: id,
              result: "success",
              details: { customerId }
            })
            return id
          })
        )
      )
      return yield* getCrm(ctx)
    })

    const sendMemberCoupon: MerchantOpsBizService["Service"]["sendMemberCoupon"] = Effect.fn(
      "MerchantOpsBiz.sendMemberCoupon"
    )(function*(ctx, customerId, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.crm.write", {
        action: "merchant.crm.coupon_send",
        objectType: "coupon_grant",
        objectId: customerId
      })
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const profiles = yield* sql.unsafe<{ readonly customer_id: string }>(
              `SELECT customer_id FROM merchant_crm_profiles WHERE tenant_id = $1 AND customer_id = $2`,
              [tenantId, customerId]
            )
            if (profiles.length === 0) {
              return yield* new NotFoundError({ resource: "crm_member", id: customerId })
            }
            const nowMs = yield* Clock.currentTimeMillis
            let campaign: CampaignPickRow | undefined
            const requestedId = input.campaignId?.trim()
            if (requestedId !== undefined && requestedId.length > 0) {
              const rows = yield* sql.unsafe<CampaignPickRow>(
                `SELECT id, name FROM merchant_campaigns
                 WHERE tenant_id = $1 AND id = $2 AND type = 'coupon' AND status = 'active'
                 ORDER BY sort ASC, id ASC LIMIT 1`,
                [tenantId, requestedId]
              )
              campaign = rows[0]
            } else {
              let rows = yield* sql.unsafe<CampaignPickRow>(
                `SELECT id, name FROM merchant_campaigns
                 WHERE tenant_id = $1 AND type = 'coupon' AND status = 'active'
                   AND start_at_ms <= $2 AND end_at_ms >= $2
                 ORDER BY sort ASC, id ASC LIMIT 1`,
                [tenantId, nowMs]
              )
              if (rows.length === 0) {
                rows = yield* sql.unsafe<CampaignPickRow>(
                  `SELECT id, name FROM merchant_campaigns
                   WHERE tenant_id = $1 AND type = 'coupon' AND status = 'active'
                   ORDER BY sort ASC, id ASC LIMIT 1`,
                  [tenantId]
                )
              }
              campaign = rows[0]
            }
            if (campaign === undefined) {
              return yield* new ValidationError({ message: "no active coupon campaign" })
            }
            const grantId = randomUUID()
            const code = `CP-${randomBytes(4).toString("hex")}`
            yield* sql`
              INSERT INTO merchant_coupon_grants (
                id, tenant_id, campaign_id, campaign_name, customer_id, code, status, claimed_at_ms
              ) VALUES (
                ${grantId}, ${tenantId}, ${campaign.id}, ${campaign.name}, ${customerId},
                ${code}, 'claimed', ${nowMs}
              )
            `
            const followupId = randomUUID()
            yield* sql`
              INSERT INTO merchant_crm_followups (
                id, tenant_id, customer_id, kind, content, created_by, created_at_ms
              ) VALUES (
                ${followupId}, ${tenantId}, ${customerId}, ${"发券"},
                ${`已发放优惠券「${campaign.name}」`}, ${ctx.actor.name}, ${nowMs}
              )
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.crm.coupon_send",
              objectType: "coupon_grant",
              objectId: grantId,
              result: "success",
              details: { customerId, campaignId: campaign.id, campaignName: campaign.name }
            })
            return grantId
          })
        )
      )
      return yield* getCrm(ctx)
    })

    const getReviews: MerchantOpsBizService["Service"]["getReviews"] = Effect.fn(
      "MerchantOpsBiz.getReviews"
    )(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.review.read", {
        action: "merchant.review.list",
        objectType: "review",
        objectId: ctx.tenant.id
      })
      const tenantId = ctx.tenant.id
      const reviewRows = yield* withPlatformSql(platformDb.sql, (sql) =>
        sql.unsafe<ReviewRow>(
          `SELECT r.id, r.customer_id, r.product_id, r.rating, r.content,
             r.created_at_ms::double precision AS created_at_ms,
             u.name AS customer_name
           FROM customer_reviews r
           LEFT JOIN users u ON u.id = r.customer_id
           WHERE r.merchant_tenant_id = $1
           ORDER BY r.created_at_ms DESC, r.id DESC`,
          [tenantId]
        )
      )
      const data = yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const kpis = yield* loadKpis(sql, tenantId, "reviews")
            const products = yield* sql.unsafe<ProductRow>(
              `SELECT id, title FROM products WHERE tenant_id = $1`,
              [tenantId]
            )
            const replies = yield* sql.unsafe<ReplyRow>(
              `SELECT review_id, content, created_at_ms::double precision AS created_at_ms
               FROM merchant_review_replies
               WHERE tenant_id = $1`,
              [tenantId]
            )
            const ratingDistribution = yield* sql
              .unsafe<DistributionRow>(
                `SELECT label, pct, count FROM merchant_distribution_stats
                 WHERE tenant_id = $1 AND scope = 'reviews.rating'
                 ORDER BY sort ASC, id ASC`,
                [tenantId]
              )
              .pipe(
                Effect.map((rows) =>
                  rows.map<ReviewReasonStat>((row) => ({
                    label: row.label,
                    pct: row.pct,
                    count: row.count
                  }))
                )
              )
            const negativeReasons = yield* sql
              .unsafe<DistributionRow>(
                `SELECT label, pct, count FROM merchant_distribution_stats
                 WHERE tenant_id = $1 AND scope = 'reviews.negative'
                 ORDER BY sort ASC, id ASC`,
                [tenantId]
              )
              .pipe(
                Effect.map((rows) =>
                  rows.map<ReviewReasonStat>((row) => ({
                    label: row.label,
                    pct: row.pct,
                    count: row.count
                  }))
                )
              )
            const settingRows = yield* sql.unsafe<ReviewSettingsRow>(
              `SELECT auto_reply, auto_reply_template,
                 updated_at_ms::double precision AS updated_at_ms
               FROM merchant_review_settings
               WHERE tenant_id = $1`,
              [tenantId]
            )
            return { kpis, products, replies, ratingDistribution, negativeReasons, settingRows }
          })
        )
      )
      const productMap = new Map(data.products.map((row) => [row.id, row.title] as const))
      const replyMap = new Map(data.replies.map((row) => [row.review_id, row] as const))
      const reviewItems: ReadonlyArray<ReviewItemView> = reviewRows.map((row) => {
        const reply = replyMap.get(row.id)
        return {
          id: row.id,
          customerName: row.customer_name ?? "匿名用户",
          rating: row.rating,
          content: row.content,
          productName: productMap.get(row.product_id) ?? "商品",
          timeLabel: formatYmdHm(row.created_at_ms),
          createdAtMs: row.created_at_ms,
          status: reply === undefined ? "pending" : "replied",
          reply: reply?.content ?? null,
          repliedAtMs: reply?.created_at_ms ?? null
        }
      })
      const settingRow = data.settingRows[0]
      const settings: ReviewSettings =
        settingRow === undefined
          ? { autoReply: false, autoReplyTemplate: "", updatedAtMs: 0 }
          : {
              autoReply: settingRow.auto_reply,
              autoReplyTemplate: settingRow.auto_reply_template,
              updatedAtMs: settingRow.updated_at_ms
            }
      return {
        kpis: data.kpis,
        reviews: reviewItems,
        ratingDistribution: data.ratingDistribution,
        negativeReasons: data.negativeReasons,
        settings
      }
    })

    const replyReview: MerchantOpsBizService["Service"]["replyReview"] = Effect.fn(
      "MerchantOpsBiz.replyReview"
    )(function*(ctx, id, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.review.write", {
        action: "merchant.review.reply",
        objectType: "review",
        objectId: id
      })
      const content = input.content.trim()
      if (content.length === 0) {
        return yield* new ValidationError({ message: "content is required" })
      }
      const tenantId = ctx.tenant.id
      const reviewRows = yield* withPlatformSql(platformDb.sql, (sql) =>
        sql.unsafe<{ readonly id: string }>(
          `SELECT id FROM customer_reviews WHERE id = $1 AND merchant_tenant_id = $2`,
          [id, tenantId]
        )
      )
      if (reviewRows.length === 0) {
        return yield* new NotFoundError({ resource: "review", id })
      }
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            const existing = yield* sql.unsafe<{ readonly id: string }>(
              `SELECT id FROM merchant_review_replies WHERE tenant_id = $1 AND review_id = $2`,
              [tenantId, id]
            )
            if (existing.length > 0) {
              yield* sql`
                UPDATE merchant_review_replies
                SET content = ${content}, replied_by = ${ctx.actor.name}, created_at_ms = ${nowMs}
                WHERE tenant_id = ${tenantId} AND review_id = ${id}
              `
            } else {
              const replyId = randomUUID()
              yield* sql`
                INSERT INTO merchant_review_replies (
                  id, tenant_id, review_id, content, replied_by, created_at_ms
                ) VALUES (
                  ${replyId}, ${tenantId}, ${id}, ${content}, ${ctx.actor.name}, ${nowMs}
                )
              `
            }
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.review.reply",
              objectType: "review",
              objectId: id,
              result: "success",
              details: {}
            })
            return id
          })
        )
      )
      return yield* getReviews(ctx)
    })

    const updateReviewSettings: MerchantOpsBizService["Service"]["updateReviewSettings"] = Effect.fn(
      "MerchantOpsBiz.updateReviewSettings"
    )(function*(ctx, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.review.write", {
        action: "merchant.review.settings_update",
        objectType: "review_settings",
        objectId: ctx.tenant.id
      })
      const template = input.autoReplyTemplate.trim()
      if (template.length === 0) {
        return yield* new ValidationError({ message: "autoReplyTemplate is required" })
      }
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              INSERT INTO merchant_review_settings (
                tenant_id, auto_reply, auto_reply_template, updated_at_ms
              ) VALUES (
                ${tenantId}, ${input.autoReply}, ${template}, ${nowMs}
              )
              ON CONFLICT (tenant_id) DO UPDATE SET
                auto_reply = EXCLUDED.auto_reply,
                auto_reply_template = EXCLUDED.auto_reply_template,
                updated_at_ms = EXCLUDED.updated_at_ms
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.review.settings_update",
              objectType: "review_settings",
              objectId: tenantId,
              result: "success",
              details: { autoReply: input.autoReply }
            })
            return tenantId
          })
        )
      )
      return yield* getReviews(ctx)
    })

    const getCampaigns: MerchantOpsBizService["Service"]["getCampaigns"] = Effect.fn(
      "MerchantOpsBiz.getCampaigns"
    )(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.marketing.read", {
        action: "merchant.marketing.list",
        objectType: "campaign",
        objectId: ctx.tenant.id
      })
      const tenantId = ctx.tenant.id
      const data = yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const campaigns = yield* sql.unsafe<CampaignRow>(
              `SELECT id, name, type, status, description,
                 start_at_ms::double precision AS start_at_ms,
                 end_at_ms::double precision AS end_at_ms,
                 rule::text AS rule, participants, gmv_cents
               FROM merchant_campaigns
               WHERE tenant_id = $1
               ORDER BY sort ASC, created_at_ms ASC, id ASC`,
              [tenantId]
            )
            const templates = yield* sql.unsafe<CampaignTemplateRow>(
              `SELECT id, name, type, description, rule::text AS rule
               FROM merchant_campaign_templates
               WHERE tenant_id = $1
               ORDER BY sort ASC, id ASC`,
              [tenantId]
            )
            return { campaigns, templates }
          })
        )
      )
      const campaignViews: ReadonlyArray<Campaign> = data.campaigns.map((row) => {
        const type = row.type as CampaignType
        const status = row.status as CampaignStatus
        return {
          id: row.id,
          name: row.name,
          type,
          typeLabel: CAMPAIGN_TYPE_LABELS[type],
          status,
          statusLabel: CAMPAIGN_STATUS_LABELS[status],
          description: row.description,
          startAtMs: row.start_at_ms,
          endAtMs: row.end_at_ms,
          timeLabel: `${formatMd(row.start_at_ms)} ~ ${formatMd(row.end_at_ms)}`,
          rule: parseRule(row.rule),
          participants: row.participants,
          gmvCents: row.gmv_cents
        }
      })
      const templateViews: ReadonlyArray<CampaignTemplate> = data.templates.map((row) => {
        const type = row.type as CampaignType
        return {
          id: row.id,
          name: row.name,
          type,
          typeLabel: CAMPAIGN_TYPE_LABELS[type],
          description: row.description,
          rule: parseRule(row.rule)
        }
      })
      const summaryGmvCents = campaignViews.reduce((sum, item) => sum + item.gmvCents, 0)
      const activeCounts: Record<CampaignType, number> = {
        coupon: 0,
        seckill: 0,
        groupbuy: 0,
        fullreduce: 0
      }
      for (const item of campaignViews) {
        if (item.status === "active") activeCounts[item.type] += 1
      }
      return {
        summaryGmvCents,
        summarySharePct: summaryGmvCents > 0 ? 42 : 0,
        activeCounts,
        campaigns: campaignViews,
        templates: templateViews
      }
    })

    const createCampaign: MerchantOpsBizService["Service"]["createCampaign"] = Effect.fn(
      "MerchantOpsBiz.createCampaign"
    )(function*(ctx, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.marketing.write", {
        action: "merchant.marketing.campaign_create",
        objectType: "campaign",
        objectId: "new"
      })
      const name = input.name.trim()
      if (name.length === 0) {
        return yield* new ValidationError({ message: "name is required" })
      }
      if (!CAMPAIGN_TYPES.includes(input.type)) {
        return yield* new ValidationError({ message: "invalid campaign type" })
      }
      if (!(input.startAtMs < input.endAtMs)) {
        return yield* new ValidationError({ message: "startAtMs must be before endAtMs" })
      }
      const description = input.description?.trim() ?? ""
      const status: CampaignStatus = input.activate === true ? "active" : "draft"
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            const sortRows = yield* sql.unsafe<{ readonly max_sort: number }>(
              `SELECT COALESCE(MAX(sort), 0)::int AS max_sort
               FROM merchant_campaigns WHERE tenant_id = $1`,
              [tenantId]
            )
            const sort = (sortRows[0]?.max_sort ?? 0) + 1
            const id = randomUUID()
            yield* sql`
              INSERT INTO merchant_campaigns (
                id, tenant_id, name, type, status, description, start_at_ms, end_at_ms,
                rule, participants, gmv_cents, created_by, sort, created_at_ms, updated_at_ms
              ) VALUES (
                ${id}, ${tenantId}, ${name}, ${input.type}, ${status}, ${description},
                ${input.startAtMs}, ${input.endAtMs}, ${JSON.stringify(input.rule)}::jsonb,
                ${0}, ${0}, ${ctx.actor.userId}, ${sort}, ${nowMs}, ${nowMs}
              )
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.marketing.campaign_create",
              objectType: "campaign",
              objectId: id,
              result: "success",
              details: { name, type: input.type, status }
            })
            return id
          })
        )
      )
      return yield* getCampaigns(ctx)
    })

    const updateCampaign: MerchantOpsBizService["Service"]["updateCampaign"] = Effect.fn(
      "MerchantOpsBiz.updateCampaign"
    )(function*(ctx, id, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.marketing.write", {
        action: "merchant.marketing.campaign_update",
        objectType: "campaign",
        objectId: id
      })
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const rows = yield* sql.unsafe<CampaignRow>(
              `SELECT id, name, type, status, description,
                 start_at_ms::double precision AS start_at_ms,
                 end_at_ms::double precision AS end_at_ms,
                 rule::text AS rule, participants, gmv_cents
               FROM merchant_campaigns
               WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            const current = rows[0]
            if (current === undefined) {
              return yield* new NotFoundError({ resource: "campaign", id })
            }
            const name = input.name !== undefined ? input.name.trim() : current.name
            if (name.length === 0) {
              return yield* new ValidationError({ message: "name is required" })
            }
            const description =
              input.description !== undefined ? input.description.trim() : current.description
            const startAtMs = input.startAtMs ?? current.start_at_ms
            const endAtMs = input.endAtMs ?? current.end_at_ms
            if (!(startAtMs < endAtMs)) {
              return yield* new ValidationError({ message: "startAtMs must be before endAtMs" })
            }
            const rule = input.rule !== undefined ? input.rule : parseRule(current.rule)
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE merchant_campaigns
              SET name = ${name}, description = ${description},
                  start_at_ms = ${startAtMs}, end_at_ms = ${endAtMs},
                  rule = ${JSON.stringify(rule)}::jsonb, updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.marketing.campaign_update",
              objectType: "campaign",
              objectId: id,
              result: "success",
              details: { name }
            })
            return id
          })
        )
      )
      return yield* getCampaigns(ctx)
    })

    const updateCampaignStatus: MerchantOpsBizService["Service"]["updateCampaignStatus"] = Effect.fn(
      "MerchantOpsBiz.updateCampaignStatus"
    )(function*(ctx, id, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.marketing.write", {
        action: "merchant.marketing.campaign_status",
        objectType: "campaign",
        objectId: id
      })
      if (!CAMPAIGN_STATUSES.includes(input.status)) {
        return yield* new ValidationError({ message: "invalid campaign status" })
      }
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const rows = yield* sql.unsafe<{ readonly id: string }>(
              `SELECT id FROM merchant_campaigns WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            if (rows.length === 0) {
              return yield* new NotFoundError({ resource: "campaign", id })
            }
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE merchant_campaigns
              SET status = ${input.status}, updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.marketing.campaign_status",
              objectType: "campaign",
              objectId: id,
              result: "success",
              details: { status: input.status }
            })
            return id
          })
        )
      )
      return yield* getCampaigns(ctx)
    })

    const getPurchases: MerchantOpsBizService["Service"]["getPurchases"] = Effect.fn(
      "MerchantOpsBiz.getPurchases"
    )(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.purchase.read", {
        action: "merchant.purchase.list",
        objectType: "purchase",
        objectId: ctx.tenant.id
      })
      const tenantId = ctx.tenant.id
      const data = yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            const kpis = yield* loadKpis(sql, tenantId, "purchases")
            const purchases = yield* sql.unsafe<PurchaseRow>(
              `SELECT id, purchase_no, material, quantity_label, supplier_id, supplier_name,
                 status, tracking, inbound_note, amount_cents, contract_no,
                 created_at_ms::double precision AS created_at_ms
               FROM merchant_purchases
               WHERE tenant_id = $1
               ORDER BY sort ASC, created_at_ms DESC, id ASC`,
              [tenantId]
            )
            const suppliers = yield* sql.unsafe<SupplierRow>(
              `SELECT id, name, category, terms, rating, status
               FROM merchant_suppliers
               WHERE tenant_id = $1
               ORDER BY sort ASC, id ASC`,
              [tenantId]
            )
            const contractRows = yield* sql.unsafe<{ readonly counterparty: string }>(
              `SELECT counterparty FROM merchant_contracts
               WHERE tenant_id = $1 AND status = 'active'
                 AND (expires_at_ms IS NULL OR expires_at_ms > $2)`,
              [tenantId, nowMs]
            )
            return { kpis, purchases, suppliers, contractRows }
          })
        )
      )
      const signedCounterparties = new Set(data.contractRows.map((row) => row.counterparty))
      const supplierViews: ReadonlyArray<Supplier> = data.suppliers.map((row) => ({
        id: row.id,
        name: row.name,
        category: row.category,
        terms: row.terms,
        rating: row.rating,
        status: row.status,
        contractSigned: signedCounterparties.has(row.name)
      }))
      return {
        kpis: data.kpis,
        purchases: data.purchases.map(toPurchase),
        suppliers: supplierViews
      }
    })

    const createPurchase: MerchantOpsBizService["Service"]["createPurchase"] = Effect.fn(
      "MerchantOpsBiz.createPurchase"
    )(function*(ctx, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.purchase.write", {
        action: "merchant.purchase.create",
        objectType: "purchase",
        objectId: "new"
      })
      const material = input.material.trim()
      if (material.length === 0) {
        return yield* new ValidationError({ message: "material is required" })
      }
      const quantityLabel = input.quantityLabel.trim()
      if (quantityLabel.length === 0) {
        return yield* new ValidationError({ message: "quantityLabel is required" })
      }
      const supplierId = input.supplierId.trim()
      if (supplierId.length === 0) {
        return yield* new ValidationError({ message: "supplierId is required" })
      }
      if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
        return yield* new ValidationError({ message: "amountCents must be a positive integer" })
      }
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const supplierRows = yield* sql.unsafe<SupplierRow>(
              `SELECT id, name, category, terms, rating, status
               FROM merchant_suppliers
               WHERE tenant_id = $1 AND id = $2`,
              [tenantId, supplierId]
            )
            const supplier = supplierRows[0]
            if (supplier === undefined) {
              return yield* new NotFoundError({ resource: "supplier", id: supplierId })
            }
            const nowMs = yield* Clock.currentTimeMillis
            const contractRows = yield* sql.unsafe<{ readonly id: string; readonly contract_no: string }>(
              `SELECT id, contract_no FROM merchant_contracts
               WHERE tenant_id = $1 AND counterparty = $2 AND status = 'active'
                 AND (expires_at_ms IS NULL OR expires_at_ms > $3)
               ORDER BY sort ASC, id ASC LIMIT 1`,
              [tenantId, supplier.name, nowMs]
            )
            const contract = contractRows[0]
            if (contract === undefined) {
              return yield* new PolicyRejectedError({
                code: "supplier_contract_required",
                message: "采购申请需关联有效合同；未签合同的申请会被系统拦截"
              })
            }
            const date = new Date(nowMs)
            const prefix = `CG${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`
            const existingRows = yield* sql.unsafe<{ readonly purchase_no: string }>(
              `SELECT purchase_no FROM merchant_purchases
               WHERE tenant_id = $1 AND purchase_no LIKE $2`,
              [tenantId, `${prefix}%`]
            )
            let maxSeq = 0
            for (const row of existingRows) {
              const suffix = row.purchase_no.slice(prefix.length)
              const parsed = Number.parseInt(suffix, 10)
              if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed
            }
            const purchaseNo = `${prefix}${String(maxSeq + 1).padStart(3, "0")}`
            const sortRows = yield* sql.unsafe<{ readonly max_sort: number }>(
              `SELECT COALESCE(MAX(sort), 0)::int AS max_sort
               FROM merchant_purchases WHERE tenant_id = $1`,
              [tenantId]
            )
            const sort = (sortRows[0]?.max_sort ?? 0) + 1
            const id = randomUUID()
            yield* sql`
              INSERT INTO merchant_purchases (
                id, tenant_id, purchase_no, material, quantity_label, supplier_id,
                supplier_name, contract_id, contract_no, status, tracking, inbound_note,
                amount_cents, sort, created_at_ms, updated_at_ms
              ) VALUES (
                ${id}, ${tenantId}, ${purchaseNo}, ${material}, ${quantityLabel},
                ${supplier.id}, ${supplier.name}, ${contract.id}, ${contract.contract_no},
                ${"待审核"}, ${""}, ${""}, ${input.amountCents}, ${sort}, ${nowMs}, ${nowMs}
              )
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.purchase.create",
              objectType: "purchase",
              objectId: id,
              result: "success",
              details: { supplierId: supplier.id, amountCents: input.amountCents }
            })
            return id
          })
        )
      )
      return yield* getPurchases(ctx)
    })

    const updatePurchaseStatus: MerchantOpsBizService["Service"]["updatePurchaseStatus"] = Effect.fn(
      "MerchantOpsBiz.updatePurchaseStatus"
    )(function*(ctx, id, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.purchase.write", {
        action: "merchant.purchase.status",
        objectType: "purchase",
        objectId: id
      })
      if (!PURCHASE_STATUSES.includes(input.status)) {
        return yield* new ValidationError({ message: "invalid purchase status" })
      }
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const rows = yield* sql.unsafe<PurchaseRow>(
              `SELECT id, purchase_no, material, quantity_label, supplier_id, supplier_name,
                 status, tracking, inbound_note, amount_cents, contract_no,
                 created_at_ms::double precision AS created_at_ms
               FROM merchant_purchases
               WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            const current = rows[0]
            if (current === undefined) {
              return yield* new NotFoundError({ resource: "purchase", id })
            }
            if (current.status === "已完成" || current.status === "已取消") {
              return yield* new PolicyRejectedError({
                code: "purchase_closed",
                message: "purchase already closed"
              })
            }
            const tracking = input.tracking !== undefined ? input.tracking.trim() : current.tracking
            const inboundNote = input.status === "已完成" ? "已入库" : current.inbound_note
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE merchant_purchases
              SET status = ${input.status}, tracking = ${tracking},
                  inbound_note = ${inboundNote}, updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.purchase.status",
              objectType: "purchase",
              objectId: id,
              result: "success",
              details: { status: input.status }
            })
            return id
          })
        )
      )
      return yield* getPurchases(ctx)
    })

    const createSupplier: MerchantOpsBizService["Service"]["createSupplier"] = Effect.fn(
      "MerchantOpsBiz.createSupplier"
    )(function*(ctx, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.purchase.write", {
        action: "merchant.purchase.supplier_create",
        objectType: "supplier",
        objectId: "new"
      })
      const name = input.name.trim()
      if (name.length === 0) {
        return yield* new ValidationError({ message: "name is required" })
      }
      const category = input.category.trim()
      if (category.length === 0) {
        return yield* new ValidationError({ message: "category is required" })
      }
      const terms = input.terms.trim()
      if (terms.length === 0) {
        return yield* new ValidationError({ message: "terms is required" })
      }
      const rating = input.rating?.trim() || "4.8"
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const existing = yield* sql.unsafe<{ readonly id: string }>(
              `SELECT id FROM merchant_suppliers WHERE tenant_id = $1 AND name = $2`,
              [tenantId, name]
            )
            if (existing.length > 0) {
              return yield* new ConflictError({ message: `supplier ${name} already exists` })
            }
            const nowMs = yield* Clock.currentTimeMillis
            const sortRows = yield* sql.unsafe<{ readonly max_sort: number }>(
              `SELECT COALESCE(MAX(sort), 0)::int AS max_sort
               FROM merchant_suppliers WHERE tenant_id = $1`,
              [tenantId]
            )
            const sort = (sortRows[0]?.max_sort ?? 0) + 1
            const id = randomUUID()
            yield* sql`
              INSERT INTO merchant_suppliers (
                id, tenant_id, name, category, terms, rating, status, sort,
                created_at_ms, updated_at_ms
              ) VALUES (
                ${id}, ${tenantId}, ${name}, ${category}, ${terms}, ${rating},
                ${"正常"}, ${sort}, ${nowMs}, ${nowMs}
              )
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.purchase.supplier_create",
              objectType: "supplier",
              objectId: id,
              result: "success",
              details: { name }
            })
            return id
          })
        )
      )
      return yield* getPurchases(ctx)
    })

    const getContracts: MerchantOpsBizService["Service"]["getContracts"] = Effect.fn(
      "MerchantOpsBiz.getContracts"
    )(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.contract.read", {
        action: "merchant.contract.list",
        objectType: "contract",
        objectId: ctx.tenant.id
      })
      const tenantId = ctx.tenant.id
      const data = yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            const quotaRows = yield* sql.unsafe<QuotaRow>(
              `SELECT total, used FROM merchant_contract_quota WHERE tenant_id = $1`,
              [tenantId]
            )
            const quotaRow = quotaRows[0]
            const total = quotaRow?.total ?? 300
            const used = quotaRow?.used ?? 114
            const countRows = yield* sql.unsafe<{
              readonly active_count: number
              readonly pending_sign_count: number
              readonly expiring_soon_count: number
            }>(
              `SELECT
                 COUNT(*) FILTER (WHERE status = 'active')::int AS active_count,
                 COUNT(*) FILTER (
                   WHERE status IN ('dept_review', 'finance_review', 'boss_review', 'pending_sign')
                 )::int AS pending_sign_count,
                 COUNT(*) FILTER (
                   WHERE status = 'active' AND expires_at_ms IS NOT NULL
                     AND expires_at_ms > $2 AND expires_at_ms <= $3
                 )::int AS expiring_soon_count
               FROM merchant_contracts
               WHERE tenant_id = $1`,
              [tenantId, nowMs, nowMs + 30 * 86400000]
            )
            const counts = countRows[0]
            const kpiRows = yield* sql.unsafe<KpiKeyValueRow>(
              `SELECT "key", value FROM merchant_kpi_cards
               WHERE tenant_id = $1 AND scope = 'contracts'`,
              [tenantId]
            )
            const kpiMap = new Map(kpiRows.map((row) => [row.key, row.value] as const))
            const contracts = yield* sql.unsafe<ContractRow>(
              `SELECT id, contract_no, counterparty, contract_type, amount_cents, sign_method,
                 status, quota_reserved,
                 effective_at_ms::double precision AS effective_at_ms,
                 expires_at_ms::double precision AS expires_at_ms,
                 signed_at_ms::double precision AS signed_at_ms,
                 updated_at_ms::double precision AS updated_at_ms
               FROM merchant_contracts
               WHERE tenant_id = $1
               ORDER BY sort ASC, created_at_ms ASC, id ASC`,
              [tenantId]
            )
            const events = yield* sql.unsafe<ContractEventRow>(
              `SELECT id, contract_id, action, detail, actor_name,
                 created_at_ms::double precision AS created_at_ms
               FROM merchant_contract_events
               WHERE tenant_id = $1
               ORDER BY created_at_ms ASC, id ASC`,
              [tenantId]
            )
            const templates = yield* sql.unsafe<ContractTemplateRow>(
              `SELECT id, name, contract_type, description
               FROM merchant_contract_templates
               WHERE tenant_id = $1
               ORDER BY sort ASC, id ASC`,
              [tenantId]
            )
            return { total, used, counts, kpiMap, contracts, events, templates }
          })
        )
      )
      const eventMap = new Map<string, Array<ContractEvent>>()
      for (const row of data.events) {
        const event: ContractEvent = {
          id: row.id,
          action: row.action,
          detail: row.detail,
          actorName: row.actor_name,
          createdAtMs: row.created_at_ms
        }
        const existing = eventMap.get(row.contract_id)
        if (existing === undefined) eventMap.set(row.contract_id, [event])
        else existing.push(event)
      }
      const contractViews: ReadonlyArray<Contract> = data.contracts.map((row) => {
        const status = row.status as ContractStatus
        return {
          id: row.id,
          contractNo: row.contract_no,
          counterparty: row.counterparty,
          contractType: row.contract_type,
          amountCents: row.amount_cents,
          signMethod: row.sign_method,
          status,
          statusLabel: CONTRACT_STATUS_LABELS[status] ?? status,
          quotaReserved: row.quota_reserved,
          effectiveAtMs: row.effective_at_ms,
          expiresAtMs: row.expires_at_ms,
          signedAtMs: row.signed_at_ms,
          updatedAtMs: row.updated_at_ms,
          events: eventMap.get(row.id) ?? []
        }
      })
      const templateViews: ReadonlyArray<ContractTemplate> = data.templates.map((row) => ({
        id: row.id,
        name: row.name,
        contractType: row.contract_type,
        description: row.description
      }))
      const savedAmountYuan = parseIntOr(data.kpiMap.get("savedAmountYuan"), 0)
      return {
        quota: {
          total: data.total,
          used: data.used,
          remaining: data.total - data.used
        },
        stats: {
          activeCount: data.counts?.active_count ?? 0,
          pendingSignCount: data.counts?.pending_sign_count ?? 0,
          expiringSoonCount: data.counts?.expiring_soon_count ?? 0,
          monthSignedCount: parseIntOr(data.kpiMap.get("monthSignedCount"), 0),
          savedAmountCents: savedAmountYuan * 100,
          avgHoursLabel: nonEmptyOr(data.kpiMap.get("avgHoursLabel"), "3.5 小时")
        },
        contracts: contractViews,
        templates: templateViews
      }
    })

    const createContract: MerchantOpsBizService["Service"]["createContract"] = Effect.fn(
      "MerchantOpsBiz.createContract"
    )(function*(ctx, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.contract.write", {
        action: "merchant.contract.create",
        objectType: "contract",
        objectId: "new"
      })
      const counterparty = input.counterparty.trim()
      if (counterparty.length === 0) {
        return yield* new ValidationError({ message: "counterparty is required" })
      }
      const contractType = input.contractType.trim()
      if (contractType.length === 0) {
        return yield* new ValidationError({ message: "contractType is required" })
      }
      if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
        return yield* new ValidationError({ message: "amountCents must be a positive integer" })
      }
      if (input.signMethod !== "电子签" && input.signMethod !== "纸质") {
        return yield* new ValidationError({ message: "invalid signMethod" })
      }
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            const existingRows = yield* sql.unsafe<{ readonly contract_no: string }>(
              `SELECT contract_no FROM merchant_contracts WHERE tenant_id = $1`,
              [tenantId]
            )
            let maxSeq = 0
            for (const row of existingRows) {
              const match = /^HT-\d{4}-(\d+)$/.exec(row.contract_no)
              if (match !== null) {
                const parsed = Number.parseInt(match[1] ?? "", 10)
                if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed
              }
            }
            const year = new Date(nowMs).getFullYear()
            const contractNo = `HT-${year}-${String(maxSeq + 1).padStart(4, "0")}`
            const expiresInDays = input.expiresInDays ?? 365
            const expiresAtMs = nowMs + expiresInDays * 86400000
            const sortRows = yield* sql.unsafe<{ readonly max_sort: number }>(
              `SELECT COALESCE(MAX(sort), 0)::int AS max_sort
               FROM merchant_contracts WHERE tenant_id = $1`,
              [tenantId]
            )
            const sort = (sortRows[0]?.max_sort ?? 0) + 1
            const id = randomUUID()
            yield* sql`
              INSERT INTO merchant_contracts (
                id, tenant_id, contract_no, counterparty, contract_type, amount_cents,
                sign_method, status, quota_reserved, effective_at_ms, expires_at_ms,
                signed_at_ms, created_by, sort, created_at_ms, updated_at_ms
              ) VALUES (
                ${id}, ${tenantId}, ${contractNo}, ${counterparty}, ${contractType},
                ${input.amountCents}, ${input.signMethod}, ${"draft"}, ${false},
                ${nowMs}, ${expiresAtMs}, ${null}, ${ctx.actor.userId}, ${sort}, ${nowMs}, ${nowMs}
              )
            `
            const eventId = randomUUID()
            yield* sql`
              INSERT INTO merchant_contract_events (
                id, tenant_id, contract_id, action, detail, actor_name, created_at_ms
              ) VALUES (
                ${eventId}, ${tenantId}, ${id}, ${"起草"}, ${"创建合同草稿"},
                ${ctx.actor.name}, ${nowMs}
              )
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.contract.create",
              objectType: "contract",
              objectId: id,
              result: "success",
              details: { contractNo, counterparty }
            })
            return id
          })
        )
      )
      return yield* getContracts(ctx)
    })

    const contractAction: MerchantOpsBizService["Service"]["contractAction"] = Effect.fn(
      "MerchantOpsBiz.contractAction"
    )(function*(ctx, id, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.contract.write", {
        action: "merchant.contract.action",
        objectType: "contract",
        objectId: id
      })
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const rows = yield* sql.unsafe<ContractRow>(
              `SELECT id, contract_no, counterparty, contract_type, amount_cents, sign_method,
                 status, quota_reserved,
                 effective_at_ms::double precision AS effective_at_ms,
                 expires_at_ms::double precision AS expires_at_ms,
                 signed_at_ms::double precision AS signed_at_ms,
                 updated_at_ms::double precision AS updated_at_ms
               FROM merchant_contracts
               WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            const contract = rows[0]
            if (contract === undefined) {
              return yield* new NotFoundError({ resource: "contract", id })
            }
            const nowMs = yield* Clock.currentTimeMillis
            let nextStatus = contract.status as ContractStatus
            let nextQuotaReserved = contract.quota_reserved
            let nextSignedAt = contract.signed_at_ms
            let eventAction = ""
            let eventDetail = ""

            const adjustQuota = (delta: number): Effect.Effect<void, SqlError.SqlError> =>
              Effect.gen(function*() {
                const quotaRows = yield* sql.unsafe<QuotaRow>(
                  `SELECT total, used FROM merchant_contract_quota WHERE tenant_id = $1`,
                  [tenantId]
                )
                const current = quotaRows[0]
                const total = current?.total ?? 300
                const used = current?.used ?? 114
                const nextUsed = Math.max(used + delta, 0)
                yield* sql`
                  INSERT INTO merchant_contract_quota (tenant_id, total, used, updated_at_ms)
                  VALUES (${tenantId}, ${total}, ${nextUsed}, ${nowMs})
                  ON CONFLICT (tenant_id) DO UPDATE SET
                    used = EXCLUDED.used, updated_at_ms = EXCLUDED.updated_at_ms
                `
              })

            switch (input.action) {
              case "submit": {
                if (contract.status !== "draft") {
                  return yield* invalidContractTransition(input.action, contract.status)
                }
                const quotaRows = yield* sql.unsafe<QuotaRow>(
                  `SELECT total, used FROM merchant_contract_quota WHERE tenant_id = $1`,
                  [tenantId]
                )
                const current = quotaRows[0]
                const total = current?.total ?? 300
                const used = current?.used ?? 114
                if (used >= total) {
                  return yield* new PolicyRejectedError({
                    code: "contract_quota_exhausted",
                    message: "电子签额度已用完"
                  })
                }
                yield* adjustQuota(1)
                nextStatus = "dept_review"
                nextQuotaReserved = true
                eventAction = "提交会签"
                eventDetail = "提交部门会签，预占电子签额度 1 份"
                break
              }
              case "dept_approve": {
                if (contract.status !== "dept_review") {
                  return yield* invalidContractTransition(input.action, contract.status)
                }
                nextStatus = "finance_review"
                eventAction = "部门会签通过"
                eventDetail = "部门负责人已会签"
                break
              }
              case "finance_approve": {
                if (contract.status !== "finance_review") {
                  return yield* invalidContractTransition(input.action, contract.status)
                }
                nextStatus = "boss_review"
                eventAction = "财务审核通过"
                eventDetail = "金额与账期审核通过"
                break
              }
              case "boss_approve": {
                if (contract.status !== "boss_review") {
                  return yield* invalidContractTransition(input.action, contract.status)
                }
                if (contract.sign_method === "电子签") {
                  nextStatus = "pending_sign"
                  eventDetail = "等待电子签署"
                } else {
                  nextStatus = "active"
                  nextSignedAt = nowMs
                  eventDetail = "纸质合同归档生效"
                }
                eventAction = "老板终审通过"
                break
              }
              case "sign": {
                if (contract.status !== "pending_sign" || contract.sign_method !== "电子签") {
                  return yield* invalidContractTransition(input.action, contract.status)
                }
                nextStatus = "active"
                nextSignedAt = nowMs
                eventAction = "电子签归档"
                eventDetail = "电子签完成并归档"
                break
              }
              case "reject": {
                if (!CONTRACT_REVIEW_STATUSES.includes(contract.status)) {
                  return yield* invalidContractTransition(input.action, contract.status)
                }
                nextStatus = "rejected"
                if (contract.quota_reserved) {
                  yield* adjustQuota(-1)
                  nextQuotaReserved = false
                }
                eventAction = "拒签"
                eventDetail = "合同被拒签，额度已释放"
                break
              }
              case "remind": {
                if (!CONTRACT_REVIEW_STATUSES.includes(contract.status)) {
                  return yield* invalidContractTransition(input.action, contract.status)
                }
                eventAction = "催办"
                eventDetail = "已发送催办提醒"
                break
              }
            }

            yield* sql`
              UPDATE merchant_contracts
              SET status = ${nextStatus}, quota_reserved = ${nextQuotaReserved},
                  signed_at_ms = ${nextSignedAt}, updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
            const eventId = randomUUID()
            yield* sql`
              INSERT INTO merchant_contract_events (
                id, tenant_id, contract_id, action, detail, actor_name, created_at_ms
              ) VALUES (
                ${eventId}, ${tenantId}, ${id}, ${eventAction}, ${eventDetail},
                ${ctx.actor.name}, ${nowMs}
              )
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.contract.action",
              objectType: "contract",
              objectId: id,
              result: "success",
              details: { action: input.action, status: nextStatus }
            })
            return id
          })
        )
      )
      return yield* getContracts(ctx)
    })

    const getSettings: MerchantOpsBizService["Service"]["getSettings"] = Effect.fn(
      "MerchantOpsBiz.getSettings"
    )(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.settings.read", {
        action: "merchant.settings.get",
        objectType: "settings",
        objectId: ctx.tenant.id
      })
      const tenantId = ctx.tenant.id
      const data = yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const profileRows = yield* sql.unsafe<ShopProfileRow>(
              `SELECT display_name, announcement FROM shop_profiles WHERE tenant_id = $1`,
              [tenantId]
            )
            const settingsRows = yield* sql.unsafe<ShopSettingsRow>(
              `SELECT main_category, intro, business_status, delivery_scope, theme
               FROM merchant_shop_settings WHERE tenant_id = $1`,
              [tenantId]
            )
            const kpiRows = yield* sql.unsafe<KpiKeyValueRow>(
              `SELECT "key", value FROM merchant_kpi_cards
               WHERE tenant_id = $1 AND scope = 'settings'`,
              [tenantId]
            )
            const notificationRows = yield* sql.unsafe<NotificationRow>(
              `SELECT new_order, after_sale, contract_expiry
               FROM merchant_notification_settings WHERE tenant_id = $1`,
              [tenantId]
            )
            const qualifications = yield* sql.unsafe<QualificationRow>(
              `SELECT id, name, status_label, note, tone
               FROM merchant_settings_qualifications
               WHERE tenant_id = $1
               ORDER BY sort ASC, id ASC`,
              [tenantId]
            )
            return { profileRows, settingsRows, kpiRows, notificationRows, qualifications }
          })
        )
      )
      const profile = data.profileRows[0]
      const shop = data.settingsRows[0]
      const kpiMap = new Map(data.kpiRows.map((row) => [row.key, row.value] as const))
      let categories: ReadonlyArray<string> = []
      const rawCategories = kpiMap.get("categories")
      if (rawCategories !== undefined) {
        try {
          const parsed = JSON.parse(rawCategories) as unknown
          if (Array.isArray(parsed)) {
            categories = parsed.filter((item): item is string => typeof item === "string")
          }
        } catch {
          categories = []
        }
      }
      const notification = data.notificationRows[0]
      const qualificationViews: ReadonlyArray<QualificationItem> = data.qualifications.map((row) => ({
        id: row.id,
        name: row.name,
        statusLabel: row.status_label,
        note: row.note,
        tone: row.tone === "warn" ? "warn" : "ok"
      }))
      return {
        profile: {
          displayName: profile?.display_name ?? ctx.tenant.name,
          announcement: profile?.announcement ?? "",
          mainCategory: shop?.main_category ?? "母婴用品",
          intro: shop?.intro ?? "",
          businessStatus: shop?.business_status ?? "营业中",
          deliveryScope: shop?.delivery_scope ?? "",
          theme: shop?.theme ?? "母婴暖色",
          carouselCount: parseIntOr(kpiMap.get("carouselCount"), 0),
          carouselNote: kpiMap.get("carouselNote") ?? "",
          categories
        },
        notifications: {
          newOrder: notification?.new_order ?? true,
          afterSale: notification?.after_sale ?? true,
          contractExpiry: notification?.contract_expiry ?? true
        },
        qualifications: qualificationViews,
        qualificationStatusLabel: nonEmptyOr(kpiMap.get("qualificationStatusLabel"), "资质已认证"),
        completenessPct: parseIntOr(kpiMap.get("completenessPct"), 85)
      }
    })

    const updateSettingsProfile: MerchantOpsBizService["Service"]["updateSettingsProfile"] = Effect.fn(
      "MerchantOpsBiz.updateSettingsProfile"
    )(function*(ctx, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.settings.write", {
        action: "merchant.settings.profile_update",
        objectType: "settings",
        objectId: ctx.tenant.id
      })
      const displayName = input.displayName.trim()
      if (displayName.length === 0) {
        return yield* new ValidationError({ message: "displayName is required" })
      }
      const mainCategory = input.mainCategory.trim()
      if (mainCategory.length === 0) {
        return yield* new ValidationError({ message: "mainCategory is required" })
      }
      const tenantId = ctx.tenant.id
      yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              INSERT INTO shop_profiles (
                tenant_id, display_name, logo_url, announcement, updated_by,
                created_at_ms, updated_at_ms
              ) VALUES (
                ${tenantId}, ${displayName}, ${null}, ${input.announcement},
                ${ctx.actor.userId}, ${nowMs}, ${nowMs}
              )
              ON CONFLICT (tenant_id) DO UPDATE SET
                display_name = EXCLUDED.display_name,
                announcement = EXCLUDED.announcement,
                updated_by = EXCLUDED.updated_by,
                updated_at_ms = EXCLUDED.updated_at_ms
            `
            yield* sql`
              INSERT INTO merchant_shop_settings (
                tenant_id, main_category, intro, business_status, delivery_scope,
                theme, updated_by, updated_at_ms
              ) VALUES (
                ${tenantId}, ${mainCategory}, ${input.intro}, ${input.businessStatus},
                ${input.deliveryScope}, ${input.theme}, ${ctx.actor.userId}, ${nowMs}
              )
              ON CONFLICT (tenant_id) DO UPDATE SET
                main_category = EXCLUDED.main_category,
                intro = EXCLUDED.intro,
                business_status = EXCLUDED.business_status,
                delivery_scope = EXCLUDED.delivery_scope,
                theme = EXCLUDED.theme,
                updated_by = EXCLUDED.updated_by,
                updated_at_ms = EXCLUDED.updated_at_ms
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "merchant.settings.profile_update",
              objectType: "settings",
              objectId: tenantId,
              result: "success",
              details: { displayName, mainCategory }
            })
            return tenantId
          })
        )
      )
      return yield* getSettings(ctx)
    })

    const updateNotificationSettings: MerchantOpsBizService["Service"]["updateNotificationSettings"] =
      Effect.fn("MerchantOpsBiz.updateNotificationSettings")(function*(ctx, input) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.settings.write", {
          action: "merchant.settings.notifications_update",
          objectType: "settings",
          objectId: ctx.tenant.id
        })
        const tenantId = ctx.tenant.id
        yield* tenantTx.run(
          tenantId,
          withSql((sql) =>
            Effect.gen(function*() {
              const nowMs = yield* Clock.currentTimeMillis
              yield* sql`
                INSERT INTO merchant_notification_settings (
                  tenant_id, new_order, after_sale, contract_expiry, updated_at_ms
                ) VALUES (
                  ${tenantId}, ${input.newOrder}, ${input.afterSale},
                  ${input.contractExpiry}, ${nowMs}
                )
                ON CONFLICT (tenant_id) DO UPDATE SET
                  new_order = EXCLUDED.new_order,
                  after_sale = EXCLUDED.after_sale,
                  contract_expiry = EXCLUDED.contract_expiry,
                  updated_at_ms = EXCLUDED.updated_at_ms
              `
              yield* audit.recordFor(ctx, {
                tenantId,
                action: "merchant.settings.notifications_update",
                objectType: "settings",
                objectId: tenantId,
                result: "success",
                details: {
                  newOrder: input.newOrder,
                  afterSale: input.afterSale,
                  contractExpiry: input.contractExpiry
                }
              })
              return tenantId
            })
          )
        )
        return yield* getSettings(ctx)
      })

    const service: MerchantOpsBizService["Service"] = {
      getCrm,
      createCrmFollowup,
      sendMemberCoupon,
      getReviews,
      replyReview,
      updateReviewSettings,
      getCampaigns,
      createCampaign,
      updateCampaign,
      updateCampaignStatus,
      getPurchases,
      createPurchase,
      updatePurchaseStatus,
      createSupplier,
      getContracts,
      createContract,
      contractAction,
      getSettings,
      updateSettingsProfile,
      updateNotificationSettings
    }
    return MerchantOpsBizService.of(service)
  })
)
