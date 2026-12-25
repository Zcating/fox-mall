import { randomUUID } from "node:crypto"
import { Clock, Effect, Layer, Schema } from "effect"
import { SqlError, type SqlClient } from "effect/sql"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import { StorefrontPromoService } from "../application/merchantOps.ts"
import { TenantTx } from "../application/ports.ts"
import {
  ForbiddenError,
  NotFoundError,
  PersistenceError,
  PolicyRejectedError,
  type AppError
} from "../domain/errors.ts"
import type { RequestContext } from "../domain/identity.ts"
import { CampaignRule, type CampaignStatus, type CampaignType } from "../domain/merchantUi.ts"
import { PlatformDb, requireSql } from "./db/Database.ts"
import { parseJson } from "./repos/util.ts"
import { withPlatformSql } from "./storefrontOrdersSql.ts"

const campaignColumns = `
  id, tenant_id, name, type, status, description,
  start_at_ms::double precision AS start_at_ms,
  end_at_ms::double precision AS end_at_ms,
  rule::text AS rule,
  participants::double precision AS participants,
  gmv_cents::double precision AS gmv_cents,
  sort, created_at_ms::double precision AS created_at_ms
`

const campaignRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  name: Schema.String,
  type: Schema.String,
  status: Schema.String,
  description: Schema.String,
  start_at_ms: Schema.Number,
  end_at_ms: Schema.Number,
  rule: Schema.String,
  participants: Schema.Number,
  gmv_cents: Schema.Number,
  sort: Schema.Number,
  created_at_ms: Schema.Number
})

export interface ActiveCampaign {
  readonly id: string
  readonly tenantId: string
  readonly name: string
  readonly type: CampaignType
  readonly status: CampaignStatus
  readonly description: string
  readonly startAtMs: number
  readonly endAtMs: number
  readonly rule: CampaignRule
  readonly participants: number
  readonly gmvCents: number
  readonly sort: number
  readonly createdAtMs: number
}

const parseRule = (raw: unknown): CampaignRule =>
  Schema.decodeUnknownSync(CampaignRule)(typeof raw === "string" ? parseJson(raw) : raw)

const decodeCampaignRow = (row: Record<string, unknown>): ActiveCampaign => {
  const decoded = Schema.decodeUnknownSync(campaignRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    name: decoded.name,
    type: decoded.type as CampaignType,
    status: decoded.status as CampaignStatus,
    description: decoded.description,
    startAtMs: decoded.start_at_ms,
    endAtMs: decoded.end_at_ms,
    rule: parseRule(decoded.rule),
    participants: decoded.participants,
    gmvCents: decoded.gmv_cents,
    sort: decoded.sort,
    createdAtMs: decoded.created_at_ms
  }
}

export const loadActiveCampaignsForTenant = (
  sql: SqlClient.SqlClient,
  tenantId: string,
  nowMs: number
): Effect.Effect<ReadonlyArray<ActiveCampaign>, AppError> =>
  withPlatformSql(sql, (client) =>
    client
      .unsafe<Record<string, unknown>>(
        `SELECT ${campaignColumns}
         FROM merchant_campaigns
         WHERE tenant_id = $1 AND status = 'active' AND start_at_ms <= $2 AND end_at_ms >= $2
         ORDER BY sort ASC, created_at_ms ASC, id ASC`,
        [tenantId, nowMs]
      )
      .pipe(Effect.map((rows) => rows.map(decodeCampaignRow)))
  )

const loadActiveCampaigns = (
  sql: SqlClient.SqlClient,
  nowMs: number
): Effect.Effect<ReadonlyArray<ActiveCampaign>, AppError> =>
  withPlatformSql(sql, (client) =>
    client
      .unsafe<Record<string, unknown>>(
        `SELECT ${campaignColumns}
         FROM merchant_campaigns
         WHERE status = 'active' AND start_at_ms <= $1 AND end_at_ms >= $1
         ORDER BY tenant_id ASC, sort ASC, created_at_ms ASC, id ASC`,
        [nowMs]
      )
      .pipe(Effect.map((rows) => rows.map(decodeCampaignRow)))
  )

const findCampaignById = (
  sql: SqlClient.SqlClient,
  campaignId: string
): Effect.Effect<ActiveCampaign | undefined, AppError> =>
  withPlatformSql(sql, (client) =>
    client
      .unsafe<Record<string, unknown>>(
        `SELECT ${campaignColumns} FROM merchant_campaigns WHERE id = $1`,
        [campaignId]
      )
      .pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeCampaignRow(rows[0]))))
  )

interface GroupBuyRecord {
  readonly id: string
  readonly tenantId: string
  readonly campaignId: string
  readonly productId: string
  readonly status: string
  readonly memberCount: number
  readonly requiredCount: number
  readonly priceCents: number
}

const groupBuyColumns = `
  id, tenant_id, campaign_id, product_id, status,
  member_count::double precision AS member_count,
  required_count::double precision AS required_count,
  price_cents::double precision AS price_cents
`

const groupBuyRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  campaign_id: Schema.String,
  product_id: Schema.String,
  status: Schema.String,
  member_count: Schema.Number,
  required_count: Schema.Number,
  price_cents: Schema.Number
})

const decodeGroupBuyRow = (row: Record<string, unknown>): GroupBuyRecord => {
  const decoded = Schema.decodeUnknownSync(groupBuyRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    campaignId: decoded.campaign_id,
    productId: decoded.product_id,
    status: decoded.status,
    memberCount: decoded.member_count,
    requiredCount: decoded.required_count,
    priceCents: decoded.price_cents
  }
}

const findGroupBuyById = (
  sql: SqlClient.SqlClient,
  groupBuyId: string
): Effect.Effect<GroupBuyRecord | undefined, AppError> =>
  withPlatformSql(sql, (client) =>
    client
      .unsafe<Record<string, unknown>>(
        `SELECT ${groupBuyColumns} FROM merchant_group_buys WHERE id = $1`,
        [groupBuyId]
      )
      .pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeGroupBuyRow(rows[0]))))
  )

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

const authorizeCustomer = (
  audit: AuditService["Service"],
  ctx: RequestContext,
  action: string,
  objectType: string,
  objectId: string
): Effect.Effect<void, AppError> =>
  Effect.gen(function*() {
    yield* authorize(audit, ctx, "customer.profile", { action, objectType, objectId })
    if (!ctx.actor.roles.includes("customer")) {
      yield* audit.recordRejectedFor(ctx, {
        tenantId: ctx.tenant.id,
        action,
        objectType,
        objectId,
        result: "failure",
        details: { reason: "customer_role_required", permission: "customer.profile" }
      })
      return yield* new ForbiddenError({ message: `customer_role_required (${action})` })
    }
  })

const formatYuan = (cents: number): string => {
  const yuan = cents / 100
  if (Number.isInteger(yuan)) return yuan.toFixed(0)
  return yuan.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")
}

const couponRuleText = (rule: CampaignRule): string => {
  if (rule.thresholdCents !== undefined && rule.discountCents !== undefined) {
    return `满¥${formatYuan(rule.thresholdCents)}减¥${formatYuan(rule.discountCents)}`
  }
  if (rule.discountCents !== undefined) {
    return `立减¥${formatYuan(rule.discountCents)}`
  }
  if (rule.discountBps !== undefined) {
    return `折扣 ${rule.discountBps / 100}%`
  }
  return "优惠券"
}

const grantKeyRowSchema = Schema.Struct({
  tenant_id: Schema.String,
  campaign_id: Schema.String
})

const openGroupBuyRowSchema = Schema.Struct({
  campaign_id: Schema.String,
  name: Schema.String,
  group_buy_id: Schema.String,
  product_id: Schema.String,
  price_cents: Schema.Number,
  required_count: Schema.Number,
  member_count: Schema.Number,
  status: Schema.String
})

export const StorefrontPromoLive: Layer.Layer<
  StorefrontPromoService,
  never,
  PlatformDb | TenantTx | AuditService
> = Layer.effect(
  StorefrontPromoService,
  Effect.gen(function*() {
    const platformDb = yield* PlatformDb
    const tenantTx = yield* TenantTx
    const audit = yield* AuditService

    const getPromos: StorefrontPromoService["Service"]["getPromos"] = Effect.fn(
      "StorefrontPromo.getPromos"
    )(function*(customerId) {
      const nowMs = yield* Clock.currentTimeMillis
      const campaigns = yield* loadActiveCampaigns(platformDb.sql, nowMs)
      const claimedKeys = new Set<string>()
      if (customerId !== undefined) {
        const grantRows = yield* withPlatformSql(platformDb.sql, (client) =>
          client.unsafe<Record<string, unknown>>(
            `SELECT tenant_id, campaign_id FROM merchant_coupon_grants WHERE customer_id = $1`,
            [customerId]
          )
        )
        for (const row of grantRows) {
          const decoded = Schema.decodeUnknownSync(grantKeyRowSchema)(row)
          claimedKeys.add(`${decoded.tenant_id}:${decoded.campaign_id}`)
        }
      }
      const groupBuyRows = yield* withPlatformSql(platformDb.sql, (client) =>
        client.unsafe<Record<string, unknown>>(
          `SELECT c.id AS campaign_id, c.name,
                  gb.id AS group_buy_id, gb.product_id,
                  gb.price_cents::double precision AS price_cents,
                  gb.required_count::double precision AS required_count,
                  gb.member_count::double precision AS member_count,
                  gb.status
           FROM merchant_campaigns c
           JOIN merchant_group_buys gb ON gb.tenant_id = c.tenant_id AND gb.campaign_id = c.id
           WHERE c.status = 'active' AND c.type = 'groupbuy'
             AND c.start_at_ms <= $1 AND c.end_at_ms >= $1
             AND gb.status = 'open'
           ORDER BY c.tenant_id ASC, c.sort ASC, c.created_at_ms ASC, gb.created_at_ms ASC, gb.id ASC`,
          [nowMs]
        )
      )
      const groupBuys = groupBuyRows.map((row) => {
        const decoded = Schema.decodeUnknownSync(openGroupBuyRowSchema)(row)
        return {
          campaignId: decoded.campaign_id,
          groupBuyId: decoded.group_buy_id,
          name: decoded.name,
          productId: decoded.product_id,
          priceCents: decoded.price_cents,
          groupSize: decoded.required_count,
          memberCount: decoded.member_count,
          status: decoded.status
        }
      })
      const firstGroupBuyByCampaign = new Map<string, (typeof groupBuys)[number]>()
      for (const offer of groupBuys) {
        if (!firstGroupBuyByCampaign.has(offer.campaignId)) {
          firstGroupBuyByCampaign.set(offer.campaignId, offer)
        }
      }
      const badges: Array<{
        campaignId: string
        campaignType: CampaignType
        label: string
        priceCents: number | null
      }> = []
      for (const campaign of campaigns) {
        if (campaign.type === "seckill") {
          const rule = campaign.rule
          if (
            rule.priceCents !== undefined &&
            (rule.productId !== undefined || rule.skuId !== undefined)
          ) {
            badges.push({
              campaignId: campaign.id,
              campaignType: "seckill",
              label: `限时秒杀 · ¥${formatYuan(rule.priceCents)}`,
              priceCents: rule.priceCents
            })
          }
        } else if (campaign.type === "fullreduce") {
          badges.push({
            campaignId: campaign.id,
            campaignType: "fullreduce",
            label: campaign.description.length > 0 ? campaign.description : campaign.name,
            priceCents: null
          })
        } else if (campaign.type === "groupbuy") {
          const offer = firstGroupBuyByCampaign.get(campaign.id)
          if (offer !== undefined) {
            badges.push({
              campaignId: campaign.id,
              campaignType: "groupbuy",
              label: "拼团",
              priceCents: offer.priceCents
            })
          }
        }
      }
      const coupons = campaigns
        .filter((campaign) => campaign.type === "coupon")
        .map((campaign) => ({
          campaignId: campaign.id,
          name: campaign.name,
          description:
            campaign.description.length > 0 ? campaign.description : couponRuleText(campaign.rule),
          type: campaign.type,
          rule: campaign.rule,
          endAtMs: campaign.endAtMs,
          claimed:
            customerId !== undefined && claimedKeys.has(`${campaign.tenantId}:${campaign.id}`)
        }))
      return { badges, coupons, groupBuys }
    })

    const claimCoupon: StorefrontPromoService["Service"]["claimCoupon"] = Effect.fn(
      "StorefrontPromo.claimCoupon"
    )(function*(ctx, input) {
      yield* authorizeCustomer(audit, ctx, "coupon.claim", "campaign", input.campaignId)
      const nowMs = yield* Clock.currentTimeMillis
      const campaign = yield* findCampaignById(platformDb.sql, input.campaignId)
      if (campaign === undefined) {
        return yield* new NotFoundError({ resource: "campaign", id: input.campaignId })
      }
      if (
        campaign.type !== "coupon" ||
        campaign.status !== "active" ||
        nowMs < campaign.startAtMs ||
        nowMs > campaign.endAtMs
      ) {
        return yield* new PolicyRejectedError({
          code: "campaign_inactive",
          message: "活动未开始或已结束"
        })
      }
      return yield* tenantTx.run(
        campaign.tenantId,
        Effect.gen(function*() {
          yield* withSql((sql) =>
            sql`
              SELECT id FROM merchant_campaigns
              WHERE tenant_id = ${campaign.tenantId} AND id = ${campaign.id}
              FOR UPDATE
            `.pipe(Effect.asVoid)
          )
          const existingRows = yield* withSql((sql) =>
            sql.unsafe<Record<string, unknown>>(
              `SELECT id FROM merchant_coupon_grants
               WHERE tenant_id = $1 AND campaign_id = $2 AND customer_id = $3 AND status = 'claimed'
               LIMIT 1`,
              [campaign.tenantId, campaign.id, ctx.actor.userId]
            )
          )
          if (existingRows.length > 0) {
            return yield* new PolicyRejectedError({
              code: "coupon_already_claimed",
              message: "已领取过该优惠券"
            })
          }
          if (campaign.rule.maxUses !== undefined) {
            const countRows = yield* withSql((sql) =>
              sql.unsafe<{ readonly count: number }>(
                `SELECT COUNT(*)::int AS count FROM merchant_coupon_grants
                 WHERE tenant_id = $1 AND campaign_id = $2 AND status IN ('claimed', 'used')`,
                [campaign.tenantId, campaign.id]
              )
            )
            if ((countRows[0]?.count ?? 0) >= campaign.rule.maxUses) {
              return yield* new PolicyRejectedError({
                code: "coupon_sold_out",
                message: "优惠券已领完"
              })
            }
          }
          const grantId = randomUUID()
          const code = `CP-${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`
          yield* withSql((sql) =>
            sql`
              INSERT INTO merchant_coupon_grants (
                id, tenant_id, campaign_id, campaign_name, customer_id, code, status, claimed_at_ms
              ) VALUES (
                ${grantId}, ${campaign.tenantId}, ${campaign.id}, ${campaign.name},
                ${ctx.actor.userId}, ${code}, 'claimed', ${nowMs}
              )
            `.pipe(Effect.asVoid)
          )
          yield* withSql((sql) =>
            sql`
              UPDATE merchant_campaigns
              SET participants = participants + 1, updated_at_ms = ${nowMs}
              WHERE tenant_id = ${campaign.tenantId} AND id = ${campaign.id}
            `.pipe(Effect.asVoid)
          )
          yield* audit.recordFor(ctx, {
            tenantId: campaign.tenantId,
            action: "coupon.claim",
            objectType: "coupon_grant",
            objectId: grantId,
            result: "success",
            details: { campaignId: campaign.id, code }
          })
          return {
            id: grantId,
            campaignId: campaign.id,
            campaignName: campaign.name,
            code,
            status: "claimed"
          }
        })
      )
    })

    const joinGroupBuy: StorefrontPromoService["Service"]["joinGroupBuy"] = Effect.fn(
      "StorefrontPromo.joinGroupBuy"
    )(function*(ctx, input) {
      yield* authorizeCustomer(audit, ctx, "group_buy.join", "group_buy", input.groupBuyId)
      const nowMs = yield* Clock.currentTimeMillis
      const groupBuy = yield* findGroupBuyById(platformDb.sql, input.groupBuyId)
      if (groupBuy === undefined) {
        return yield* new NotFoundError({ resource: "group_buy", id: input.groupBuyId })
      }
      const campaign = yield* findCampaignById(platformDb.sql, groupBuy.campaignId)
      if (
        campaign === undefined ||
        campaign.type !== "groupbuy" ||
        campaign.status !== "active" ||
        nowMs < campaign.startAtMs ||
        nowMs > campaign.endAtMs
      ) {
        return yield* new PolicyRejectedError({
          code: "campaign_inactive",
          message: "活动未开始或已结束"
        })
      }
      if (groupBuy.status !== "open") {
        return yield* new PolicyRejectedError({
          code: "group_buy_closed",
          message: "该拼团已结束"
        })
      }
      return yield* tenantTx.run(
        groupBuy.tenantId,
        Effect.gen(function*() {
          const lockedRows = yield* withSql((sql) =>
            sql.unsafe<Record<string, unknown>>(
              `SELECT ${groupBuyColumns} FROM merchant_group_buys
               WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
              [groupBuy.tenantId, groupBuy.id]
            )
          )
          if (lockedRows[0] === undefined) {
            return yield* new NotFoundError({ resource: "group_buy", id: input.groupBuyId })
          }
          const locked = decodeGroupBuyRow(lockedRows[0])
          if (locked.status !== "open" || locked.memberCount >= locked.requiredCount) {
            return yield* new PolicyRejectedError({
              code: "group_buy_closed",
              message: "该拼团已结束"
            })
          }
          const memberRows = yield* withSql((sql) =>
            sql.unsafe<Record<string, unknown>>(
              `SELECT id FROM merchant_group_buy_members
               WHERE tenant_id = $1 AND group_buy_id = $2 AND customer_id = $3
               LIMIT 1`,
              [groupBuy.tenantId, groupBuy.id, ctx.actor.userId]
            )
          )
          if (memberRows.length > 0) {
            return yield* new PolicyRejectedError({
              code: "already_joined",
              message: "已参加该拼团"
            })
          }
          yield* withSql((sql) =>
            sql`
              INSERT INTO merchant_group_buy_members (
                id, tenant_id, group_buy_id, customer_id, joined_at_ms
              ) VALUES (
                ${randomUUID()}, ${groupBuy.tenantId}, ${groupBuy.id}, ${ctx.actor.userId}, ${nowMs}
              )
            `.pipe(Effect.asVoid)
          )
          const newCount = locked.memberCount + 1
          const newStatus = newCount >= locked.requiredCount ? "formed" : "open"
          yield* withSql((sql) =>
            sql`
              UPDATE merchant_group_buys
              SET member_count = ${newCount}, status = ${newStatus}, updated_at_ms = ${nowMs}
              WHERE tenant_id = ${groupBuy.tenantId} AND id = ${groupBuy.id}
            `.pipe(Effect.asVoid)
          )
          yield* withSql((sql) =>
            sql`
              UPDATE merchant_campaigns
              SET participants = participants + 1, updated_at_ms = ${nowMs}
              WHERE tenant_id = ${groupBuy.tenantId} AND id = ${locked.campaignId}
            `.pipe(Effect.asVoid)
          )
          yield* audit.recordFor(ctx, {
            tenantId: groupBuy.tenantId,
            action: "group_buy.join",
            objectType: "group_buy",
            objectId: groupBuy.id,
            result: "success",
            details: {
              campaignId: locked.campaignId,
              memberCount: newCount,
              requiredCount: locked.requiredCount,
              status: newStatus
            }
          })
          return {
            groupBuyId: locked.id,
            campaignId: locked.campaignId,
            memberCount: newCount,
            requiredCount: locked.requiredCount,
            status: newStatus
          }
        })
      )
    })

    return StorefrontPromoService.of({
      getPromos,
      claimCoupon,
      joinGroupBuy
    })
  })
)
