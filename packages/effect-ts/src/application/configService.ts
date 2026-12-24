import { Clock, Context, Effect, Layer, Schema } from "effect"
import {
  CommissionBps,
  CouponRules,
  DEFAULT_CONFIG,
  type EffectiveConfig,
  RefundPolicy,
  SettlementCycle,
  type SettingEntry,
  decodeSettingValue,
  settingValueSchema
} from "../domain/config.ts"
import { ValidationError, type AppError } from "../domain/errors.ts"
import type { RequestContext } from "../domain/identity.ts"
import { AuditService } from "./audit.ts"
import { authorize } from "./authorize.ts"
import { PlatformTx, SettingsRepo, TenantTx, type SettingRow } from "./ports.ts"

export interface ConfigView {
  readonly defaults: ReadonlyArray<SettingEntry>
  readonly overrides: ReadonlyArray<SettingEntry>
  readonly effective: EffectiveConfig
}

export interface ConfigServiceShape {
  getEffective(tenantId: string): Effect.Effect<EffectiveConfig, AppError>
  listPlatformDefaults(): Effect.Effect<ReadonlyArray<SettingEntry>, AppError>
  listTenantOverrides(tenantId: string): Effect.Effect<ReadonlyArray<SettingEntry>, AppError>
  getConfigView(ctx: RequestContext, tenantId: string): Effect.Effect<ConfigView, AppError>
  setPlatformDefault(ctx: RequestContext, key: string, value: unknown): Effect.Effect<SettingEntry, AppError>
  setTenantOverride(
    ctx: RequestContext,
    key: string,
    value: unknown
  ): Effect.Effect<{ readonly overrides: ReadonlyArray<SettingEntry>; readonly effective: EffectiveConfig }, AppError>
  clearTenantOverride(
    ctx: RequestContext,
    key: string
  ): Effect.Effect<{ readonly overrides: ReadonlyArray<SettingEntry>; readonly effective: EffectiveConfig }, AppError>
}

export class ConfigService extends Context.Service<ConfigService, ConfigServiceShape>()(
  "effect-ts/application/ConfigService"
) {}

const decodeWith = <A>(
  key: string,
  schema: Schema.Decoder<A>,
  value: unknown
): Effect.Effect<A, ValidationError> =>
  Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError(
      () => new ValidationError({ message: `invalid setting ${key}` })
    )
  )

const readEffectiveFromRows = (
  defaults: ReadonlyArray<SettingRow>,
  overrides: ReadonlyArray<SettingRow>
): Effect.Effect<EffectiveConfig, ValidationError> =>
  Effect.gen(function*() {
    const merged = new Map<string, unknown>()
    merged.set("commission_bps", DEFAULT_CONFIG.commissionBps)
    merged.set("settlement_cycle", DEFAULT_CONFIG.settlementCycle)
    merged.set("refund_policy", DEFAULT_CONFIG.refundPolicy)
    merged.set("coupon_rules", DEFAULT_CONFIG.couponRules)
    for (const row of defaults) merged.set(row.key, row.value)
    for (const row of overrides) merged.set(row.key, row.value)
    const commissionBps = yield* decodeWith("commission_bps", CommissionBps, merged.get("commission_bps"))
    const settlementCycle = yield* decodeWith("settlement_cycle", SettlementCycle, merged.get("settlement_cycle"))
    const refundPolicy = yield* decodeWith("refund_policy", RefundPolicy, merged.get("refund_policy"))
    const couponRules = yield* decodeWith("coupon_rules", CouponRules, merged.get("coupon_rules"))
    return { commissionBps, settlementCycle, refundPolicy, couponRules }
  })

const sanitizeEntries = (rows: ReadonlyArray<SettingRow>): ReadonlyArray<SettingEntry> => {
  const entries: Array<SettingEntry> = []
  for (const row of rows) {
    const decoded = decodeSettingValue(row.key, row.value)
    if (decoded.ok) entries.push({ key: decoded.key, value: decoded.value })
  }
  return entries.sort((a, b) => a.key.localeCompare(b.key))
}

export const ConfigServiceLive = Layer.effect(
  ConfigService,
  Effect.gen(function*() {
    const repo = yield* SettingsRepo
    const platformTx = yield* PlatformTx
    const tenantTx = yield* TenantTx
    const audit = yield* AuditService

    const effective = Effect.fn("Config.getEffective")(function*(tenantId: string) {
      const defaults = yield* repo.listPlatform()
      const overrides = yield* repo.listTenant(tenantId)
      return yield* readEffectiveFromRows(defaults, overrides)
    })

    const listPlatformDefaults = Effect.fn("Config.listPlatformDefaults")(function*() {
      const rows = yield* repo.listPlatform()
      return sanitizeEntries(rows)
    })

    const listTenantOverrides: ConfigServiceShape["listTenantOverrides"] = (tenantId) =>
      Effect.gen(function*() {
        const rows = yield* repo.listTenant(tenantId)
        return sanitizeEntries(rows)
      })

    const getConfigView = Effect.fn("Config.getConfigView")(function*(ctx: RequestContext, tenantId: string) {
      yield* authorize(audit, ctx, "config.read", {
        action: "config.read",
        objectType: "config",
        objectId: tenantId
      })
      return yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const defaults = yield* repo.listPlatform()
          const overrides = yield* repo.listTenant(tenantId)
          const effectiveConfig = yield* readEffectiveFromRows(defaults, overrides)
          return {
            defaults: sanitizeEntries(defaults),
            overrides: sanitizeEntries(overrides),
            effective: effectiveConfig
          }
        })
      )
    })

    const validateSetting = (key: string, value: unknown): Effect.Effect<SettingEntry, ValidationError> => {
      const found = settingValueSchema(key)
      if (found === undefined) {
        return Effect.fail(new ValidationError({ message: `unknown setting key: ${key}` }))
      }
      const decoded = decodeSettingValue(key, value)
      if (!decoded.ok) {
        return Effect.fail(new ValidationError({ message: `invalid setting ${key}` }))
      }
      return Effect.succeed({ key: decoded.key, value: decoded.value })
    }

    const setPlatformDefault = Effect.fn("Config.setPlatformDefault")(function*(
      ctx: RequestContext,
      key: string,
      value: unknown
    ) {
      yield* authorize(audit, ctx, "config.write_default", {
        action: "config.set_default",
        objectType: "platform_setting",
        objectId: key,
        platformOnly: true
      })
      const entry = yield* validateSetting(key, value)
      yield* platformTx.run(
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          yield* repo.upsertPlatform(entry.key, entry.value, nowMs, ctx.actor.userId)
          yield* audit.recordFor(ctx, {
            tenantId: ctx.tenant.id,
            action: "config.set_default",
            objectType: "platform_setting",
            objectId: entry.key,
            result: "success",
            details: { value: entry.value }
          })
        })
      )
      return entry
    })

    const setTenantOverride = Effect.fn("Config.setTenantOverride")(function*(
      ctx: RequestContext,
      key: string,
      value: unknown
    ) {
      yield* authorize(audit, ctx, "config.write", {
        action: "config.set_override",
        objectType: "tenant_setting",
        objectId: `${ctx.tenant.id}:${key}`
      })
      const entry = yield* validateSetting(key, value)
      return yield* tenantTx.run(
        ctx.tenant.id,
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          yield* repo.upsertTenant(ctx.tenant.id, entry.key, entry.value, nowMs, ctx.actor.userId)
          yield* audit.recordFor(ctx, {
            tenantId: ctx.tenant.id,
            action: "config.set_override",
            objectType: "tenant_setting",
            objectId: `${ctx.tenant.id}:${entry.key}`,
            result: "success",
            details: { value: entry.value }
          })
          const overrides = yield* repo.listTenant(ctx.tenant.id)
          const defaults = yield* repo.listPlatform()
          return {
            overrides: sanitizeEntries(overrides),
            effective: yield* readEffectiveFromRows(defaults, overrides)
          }
        })
      )
    })

    const clearTenantOverride = Effect.fn("Config.clearTenantOverride")(function*(
      ctx: RequestContext,
      key: string
    ) {
      yield* authorize(audit, ctx, "config.write", {
        action: "config.clear_override",
        objectType: "tenant_setting",
        objectId: `${ctx.tenant.id}:${key}`
      })
      const found = settingValueSchema(key)
      if (found === undefined) {
        return yield* new ValidationError({ message: `unknown setting key: ${key}` })
      }
      return yield* tenantTx.run(
        ctx.tenant.id,
        Effect.gen(function*() {
          yield* repo.deleteTenant(ctx.tenant.id, found.key)
          yield* audit.recordFor(ctx, {
            tenantId: ctx.tenant.id,
            action: "config.clear_override",
            objectType: "tenant_setting",
            objectId: `${ctx.tenant.id}:${found.key}`,
            result: "success",
            details: {}
          })
          const overrides = yield* repo.listTenant(ctx.tenant.id)
          const defaults = yield* repo.listPlatform()
          return {
            overrides: sanitizeEntries(overrides),
            effective: yield* readEffectiveFromRows(defaults, overrides)
          }
        })
      )
    })

    return ConfigService.of({
      getEffective: effective,
      listPlatformDefaults,
      listTenantOverrides,
      getConfigView,
      setPlatformDefault,
      setTenantOverride,
      clearTenantOverride
    })
  })
)
