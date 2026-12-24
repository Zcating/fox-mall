import { randomUUID } from "node:crypto"
import { Clock, Effect, Layer, Schema } from "effect"
import { SqlError, type SqlClient } from "effect/sql"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import { ShopProfileService, StorefrontAdminService } from "../application/commerce.ts"
import { PlatformTx, TenantTx } from "../application/ports.ts"
import {
  BannerLinkType,
  type ActivitySection,
  type ActivitySectionProduct,
  type ActivitySectionView,
  type Banner,
  type Category,
  type CreateActivitySectionInput,
  type CreateBannerInput,
  type CreateCategoryInput,
  type CreateRecommendationSlotInput,
  type RecommendationItem,
  type RecommendationSlot,
  type RecommendationSlotView,
  type ShopProfile,
  type UpdateActivitySectionInput,
  type UpdateBannerInput,
  type UpdateCategoryInput,
  type UpdateRecommendationSlotInput,
  type UpdateShopProfileInput
} from "../domain/commerce.ts"
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PersistenceError,
  ValidationError,
  type AppError
} from "../domain/errors.ts"
import { PLATFORM_TENANT_ID, type RequestContext } from "../domain/identity.ts"
import { CurrentSql } from "./db/Database.ts"
import { mapUniqueViolation } from "./repos/util.ts"

const withSql = <A>(
  fn: (sql: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError | AppError>
): Effect.Effect<A, AppError> =>
  Effect.gen(function*() {
    const sql = yield* CurrentSql
    if (sql === undefined) {
      return yield* Effect.die("no active database transaction")
    }
    return yield* fn(sql)
  }).pipe(
    Effect.mapError((error) =>
      error instanceof SqlError.SqlError
        ? new PersistenceError({ message: error.message })
        : error
    )
  )

const slugPattern = /^[a-z0-9][a-z0-9-]{0,63}$/

const isAllowedUrl = (value: string): boolean =>
  value.startsWith("http://") || value.startsWith("https://") || value.startsWith("/")

const dedupe = (values: ReadonlyArray<string>): ReadonlyArray<string> => {
  const seen = new Set<string>()
  const result: Array<string> = []
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value)
      result.push(value)
    }
  }
  return result
}

const categoryRowSchema = Schema.Struct({
  id: Schema.String,
  parent_id: Schema.NullOr(Schema.String),
  slug: Schema.String,
  name: Schema.String,
  sort: Schema.Int,
  active: Schema.Boolean,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const bannerRowSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  image_url: Schema.String,
  link_type: BannerLinkType,
  link_target: Schema.NullOr(Schema.String),
  sort: Schema.Int,
  active: Schema.Boolean,
  start_at_ms: Schema.NullOr(Schema.Number),
  end_at_ms: Schema.NullOr(Schema.Number),
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const recommendationSlotRowSchema = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  title: Schema.String,
  sort: Schema.Int,
  active: Schema.Boolean,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const recommendationItemRowSchema = Schema.Struct({
  slot_id: Schema.String,
  product_id: Schema.String,
  sort: Schema.Int,
  created_at_ms: Schema.Number
})

const activitySectionRowSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  tag: Schema.String,
  description: Schema.String,
  sort: Schema.Int,
  active: Schema.Boolean,
  start_at_ms: Schema.NullOr(Schema.Number),
  end_at_ms: Schema.NullOr(Schema.Number),
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const activitySectionProductRowSchema = Schema.Struct({
  section_id: Schema.String,
  product_id: Schema.String,
  sort: Schema.Int,
  created_at_ms: Schema.Number
})

const shopProfileRowSchema = Schema.Struct({
  tenant_id: Schema.String,
  display_name: Schema.String,
  logo_url: Schema.NullOr(Schema.String),
  announcement: Schema.NullOr(Schema.String),
  updated_by: Schema.String,
  updated_at_ms: Schema.Number
})

const mapCategoryRow = (row: Record<string, unknown>): Category => {
  const decoded = Schema.decodeUnknownSync(categoryRowSchema)(row)
  return {
    id: decoded.id,
    parentId: decoded.parent_id,
    slug: decoded.slug,
    name: decoded.name,
    sort: decoded.sort,
    active: decoded.active,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const mapBannerRow = (row: Record<string, unknown>): Banner => {
  const decoded = Schema.decodeUnknownSync(bannerRowSchema)(row)
  return {
    id: decoded.id,
    title: decoded.title,
    imageUrl: decoded.image_url,
    linkType: decoded.link_type,
    linkTarget: decoded.link_target,
    sort: decoded.sort,
    active: decoded.active,
    startAtMs: decoded.start_at_ms,
    endAtMs: decoded.end_at_ms,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const mapRecommendationSlotRow = (row: Record<string, unknown>): RecommendationSlot => {
  const decoded = Schema.decodeUnknownSync(recommendationSlotRowSchema)(row)
  return {
    id: decoded.id,
    key: decoded.key,
    title: decoded.title,
    sort: decoded.sort,
    active: decoded.active,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const mapRecommendationItemRow = (row: Record<string, unknown>): RecommendationItem => {
  const decoded = Schema.decodeUnknownSync(recommendationItemRowSchema)(row)
  return {
    slotId: decoded.slot_id,
    productId: decoded.product_id,
    sort: decoded.sort,
    createdAtMs: decoded.created_at_ms
  }
}

const mapActivitySectionRow = (row: Record<string, unknown>): ActivitySection => {
  const decoded = Schema.decodeUnknownSync(activitySectionRowSchema)(row)
  return {
    id: decoded.id,
    title: decoded.title,
    tag: decoded.tag,
    description: decoded.description,
    sort: decoded.sort,
    active: decoded.active,
    startAtMs: decoded.start_at_ms,
    endAtMs: decoded.end_at_ms,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const mapActivitySectionProductRow = (row: Record<string, unknown>): ActivitySectionProduct => {
  const decoded = Schema.decodeUnknownSync(activitySectionProductRowSchema)(row)
  return {
    sectionId: decoded.section_id,
    productId: decoded.product_id,
    sort: decoded.sort,
    createdAtMs: decoded.created_at_ms
  }
}

const mapShopProfileRow = (row: Record<string, unknown>): ShopProfile => {
  const decoded = Schema.decodeUnknownSync(shopProfileRowSchema)(row)
  return {
    tenantId: decoded.tenant_id,
    displayName: decoded.display_name,
    logoUrl: decoded.logo_url,
    announcement: decoded.announcement,
    updatedBy: decoded.updated_by,
    updatedAtMs: decoded.updated_at_ms
  }
}

interface CategoryFields {
  readonly slug: string
  readonly name: string
  readonly sort: number
}

interface BannerFields {
  readonly title: string
  readonly imageUrl: string
  readonly linkType: BannerLinkType
  readonly linkTarget: string | null
  readonly sort: number
  readonly active: boolean
  readonly startAtMs: number | null
  readonly endAtMs: number | null
}

interface RecommendationSlotFields {
  readonly key: string
  readonly title: string
  readonly sort: number
}

interface ActivityFields {
  readonly title: string
  readonly tag: string
  readonly description: string
  readonly sort: number
  readonly startAtMs: number | null
  readonly endAtMs: number | null
}

const validateCategoryFields = (
  fields: CategoryFields
): Effect.Effect<CategoryFields, ValidationError> =>
  Effect.gen(function*() {
    if (!slugPattern.test(fields.slug)) {
      return yield* new ValidationError({ message: "slug must match ^[a-z0-9][a-z0-9-]{0,63}$" })
    }
    const name = fields.name.trim()
    if (name.length === 0) {
      return yield* new ValidationError({ message: "name is required" })
    }
    if (!Number.isSafeInteger(fields.sort)) {
      return yield* new ValidationError({ message: "sort must be a safe integer" })
    }
    return { slug: fields.slug, name, sort: fields.sort }
  })

const validateTimeWindow = (
  startAtMs: number | null,
  endAtMs: number | null
): Effect.Effect<void, ValidationError> =>
  Effect.gen(function*() {
    if (startAtMs !== null && (!Number.isSafeInteger(startAtMs) || startAtMs < 0)) {
      return yield* new ValidationError({ message: "startAtMs must be a non-negative integer" })
    }
    if (endAtMs !== null && (!Number.isSafeInteger(endAtMs) || endAtMs < 0)) {
      return yield* new ValidationError({ message: "endAtMs must be a non-negative integer" })
    }
    if (startAtMs !== null && endAtMs !== null && endAtMs <= startAtMs) {
      return yield* new ValidationError({ message: "endAtMs must be greater than startAtMs" })
    }
  })

const validateBannerFields = (
  fields: BannerFields
): Effect.Effect<BannerFields, ValidationError> =>
  Effect.gen(function*() {
    const title = fields.title.trim()
    if (title.length === 0) {
      return yield* new ValidationError({ message: "title is required" })
    }
    const imageUrl = fields.imageUrl.trim()
    if (imageUrl.length === 0 || !isAllowedUrl(imageUrl)) {
      return yield* new ValidationError({
        message: "imageUrl must be an http(s) URL or static path"
      })
    }
    if (!Number.isSafeInteger(fields.sort)) {
      return yield* new ValidationError({ message: "sort must be a safe integer" })
    }
    let linkTarget: string | null
    if (fields.linkType === "none") {
      if (fields.linkTarget !== null && fields.linkTarget.trim().length > 0) {
        return yield* new ValidationError({
          message: "linkTarget must be empty when linkType is none"
        })
      }
      linkTarget = null
    } else {
      const trimmedTarget = fields.linkTarget === null ? "" : fields.linkTarget.trim()
      if (trimmedTarget.length === 0) {
        return yield* new ValidationError({
          message: `linkTarget is required for linkType ${fields.linkType}`
        })
      }
      linkTarget = trimmedTarget
    }
    yield* validateTimeWindow(fields.startAtMs, fields.endAtMs)
    return {
      title,
      imageUrl,
      linkType: fields.linkType,
      linkTarget,
      sort: fields.sort,
      active: fields.active,
      startAtMs: fields.startAtMs,
      endAtMs: fields.endAtMs
    }
  })

const validateRecommendationSlotFields = (
  fields: RecommendationSlotFields
): Effect.Effect<RecommendationSlotFields, ValidationError> =>
  Effect.gen(function*() {
    if (!slugPattern.test(fields.key)) {
      return yield* new ValidationError({ message: "key must match ^[a-z0-9][a-z0-9-]{0,63}$" })
    }
    const title = fields.title.trim()
    if (title.length === 0) {
      return yield* new ValidationError({ message: "title is required" })
    }
    if (!Number.isSafeInteger(fields.sort)) {
      return yield* new ValidationError({ message: "sort must be a safe integer" })
    }
    return { key: fields.key, title, sort: fields.sort }
  })

const validateActivityFields = (
  fields: ActivityFields
): Effect.Effect<ActivityFields, ValidationError> =>
  Effect.gen(function*() {
    const title = fields.title.trim()
    if (title.length === 0) {
      return yield* new ValidationError({ message: "title is required" })
    }
    const tag = fields.tag.trim()
    if (tag.length === 0) {
      return yield* new ValidationError({ message: "tag is required" })
    }
    const description = fields.description.trim()
    if (description.length === 0) {
      return yield* new ValidationError({ message: "description is required" })
    }
    if (!Number.isSafeInteger(fields.sort)) {
      return yield* new ValidationError({ message: "sort must be a safe integer" })
    }
    yield* validateTimeWindow(fields.startAtMs, fields.endAtMs)
    return { title, tag, description, sort: fields.sort, startAtMs: fields.startAtMs, endAtMs: fields.endAtMs }
  })

const validateApprovedProducts = (
  sql: SqlClient.SqlClient,
  productIds: ReadonlyArray<string>,
  label: string
): Effect.Effect<void, SqlError.SqlError | ValidationError> =>
  Effect.gen(function*() {
    for (const productId of productIds) {
      const rows = yield* sql<{ readonly id: string }>`
        SELECT id FROM products WHERE id = ${productId} AND status = 'approved'
      `
      if (rows[0] === undefined) {
        return yield* new ValidationError({
          message: `${label} product must exist and be approved: ${productId}`
        })
      }
    }
  })

const selectCategorySql = (sql: SqlClient.SqlClient, id: string) =>
  sql<Record<string, unknown>>`
    SELECT id, parent_id, slug, name, sort, active,
           created_at_ms::double precision AS created_at_ms,
           updated_at_ms::double precision AS updated_at_ms
    FROM categories
    WHERE id = ${id}
  `

const selectBannerSql = (sql: SqlClient.SqlClient, id: string) =>
  sql<Record<string, unknown>>`
    SELECT id, title, image_url, link_type, link_target, sort, active,
           start_at_ms::double precision AS start_at_ms,
           end_at_ms::double precision AS end_at_ms,
           created_at_ms::double precision AS created_at_ms,
           updated_at_ms::double precision AS updated_at_ms
    FROM banners
    WHERE id = ${id}
  `

const selectRecommendationSlotSql = (sql: SqlClient.SqlClient, id: string) =>
  sql<Record<string, unknown>>`
    SELECT id, key, title, sort, active,
           created_at_ms::double precision AS created_at_ms,
           updated_at_ms::double precision AS updated_at_ms
    FROM recommendation_slots
    WHERE id = ${id}
  `

const selectRecommendationItemsSql = (sql: SqlClient.SqlClient, slotId: string) =>
  sql<Record<string, unknown>>`
    SELECT slot_id, product_id, sort, created_at_ms::double precision AS created_at_ms
    FROM recommendation_items
    WHERE slot_id = ${slotId}
    ORDER BY sort ASC, product_id ASC
  `

const selectActivitySectionSql = (sql: SqlClient.SqlClient, id: string) =>
  sql<Record<string, unknown>>`
    SELECT id, title, tag, description, sort, active,
           start_at_ms::double precision AS start_at_ms,
           end_at_ms::double precision AS end_at_ms,
           created_at_ms::double precision AS created_at_ms,
           updated_at_ms::double precision AS updated_at_ms
    FROM activity_sections
    WHERE id = ${id}
  `

const selectActivityProductsSql = (sql: SqlClient.SqlClient, sectionId: string) =>
  sql<Record<string, unknown>>`
    SELECT section_id, product_id, sort, created_at_ms::double precision AS created_at_ms
    FROM activity_section_products
    WHERE section_id = ${sectionId}
    ORDER BY sort ASC, product_id ASC
  `

export const StorefrontAdminLive: Layer.Layer<StorefrontAdminService, never, PlatformTx | AuditService> =
  Layer.effect(
    StorefrontAdminService,
    Effect.gen(function*() {
      const platformTx = yield* PlatformTx
      const audit = yield* AuditService

      const listCategories: StorefrontAdminService["Service"]["listCategories"] = Effect.fn(
        "StorefrontAdmin.listCategories"
      )(function*(ctx: RequestContext) {
        yield* authorize(audit, ctx, "storefront.read", {
          action: "storefront.list_categories",
          objectType: "category",
          objectId: "list",
          platformOnly: true
        })
        return yield* platformTx.run(
          withSql((sql) =>
            sql<Record<string, unknown>>`
              SELECT id, parent_id, slug, name, sort, active,
                     created_at_ms::double precision AS created_at_ms,
                     updated_at_ms::double precision AS updated_at_ms
              FROM categories
              ORDER BY (parent_id IS NOT NULL) ASC, parent_id ASC, sort ASC, id ASC
            `
          ).pipe(Effect.map((rows) => rows.map((row) => mapCategoryRow(row))))
        )
      })

      const createCategory: StorefrontAdminService["Service"]["createCategory"] = Effect.fn(
        "StorefrontAdmin.createCategory"
      )(function*(ctx: RequestContext, input: CreateCategoryInput) {
        yield* authorize(audit, ctx, "storefront.manage", {
          action: "storefront.category_create",
          objectType: "category",
          objectId: "new",
          platformOnly: true
        })
        const fields = yield* validateCategoryFields(input)
        const parentId = input.parentId
        return yield* platformTx.run(
          withSql((sql) =>
            Effect.gen(function*() {
              if (parentId !== null) {
                const pid = parentId
                const parents = yield* sql<{ readonly id: string; readonly parent_id: string | null }>`
                  SELECT id, parent_id FROM categories WHERE id = ${pid}
                `
                const parent = parents[0]
                if (parent === undefined) {
                  return yield* new ValidationError({ message: "parent category not found" })
                }
                if (parent.parent_id !== null) {
                  return yield* new ValidationError({
                    message: "only two category levels are supported"
                  })
                }
              }
              const nowMs = yield* Clock.currentTimeMillis
              const category: Category = {
                id: randomUUID(),
                parentId,
                slug: fields.slug,
                name: fields.name,
                sort: fields.sort,
                active: input.active,
                createdAtMs: nowMs,
                updatedAtMs: nowMs
              }
              yield* mapUniqueViolation(
                sql`
                  INSERT INTO categories (id, parent_id, slug, name, sort, active, created_at_ms, updated_at_ms)
                  VALUES (${category.id}, ${category.parentId}, ${category.slug}, ${category.name},
                          ${category.sort}, ${category.active}, ${category.createdAtMs}, ${category.updatedAtMs})
                `.pipe(Effect.asVoid),
                "category slug exists"
              )
              yield* audit.recordFor(ctx, {
                tenantId: PLATFORM_TENANT_ID,
                action: "storefront.category_create",
                objectType: "category",
                objectId: category.id,
                result: "success",
                details: {
                  slug: category.slug,
                  name: category.name,
                  parentId: category.parentId,
                  sort: category.sort,
                  active: category.active
                }
              })
              return category
            })
          )
        )
      })

      const updateCategory: StorefrontAdminService["Service"]["updateCategory"] = Effect.fn(
        "StorefrontAdmin.updateCategory"
      )(function*(ctx: RequestContext, id: string, input: UpdateCategoryInput) {
        yield* authorize(audit, ctx, "storefront.manage", {
          action: "storefront.category_update",
          objectType: "category",
          objectId: id,
          platformOnly: true
        })
        return yield* platformTx.run(
          withSql((sql) =>
            Effect.gen(function*() {
              const rows = yield* selectCategorySql(sql, id)
              const row = rows[0]
              if (row === undefined) {
                return yield* new NotFoundError({ resource: "category", id })
              }
              const existing = mapCategoryRow(row)
              const fields = yield* validateCategoryFields({
                slug: input.slug === undefined ? existing.slug : input.slug,
                name: input.name === undefined ? existing.name : input.name,
                sort: input.sort === undefined ? existing.sort : input.sort
              })
              const active = input.active === undefined ? existing.active : input.active
              const nowMs = yield* Clock.currentTimeMillis
              yield* mapUniqueViolation(
                sql`
                  UPDATE categories
                  SET slug = ${fields.slug}, name = ${fields.name}, sort = ${fields.sort},
                      active = ${active}, updated_at_ms = ${nowMs}
                  WHERE id = ${id}
                `.pipe(Effect.asVoid),
                "category slug exists"
              )
              yield* audit.recordFor(ctx, {
                tenantId: PLATFORM_TENANT_ID,
                action: "storefront.category_update",
                objectType: "category",
                objectId: id,
                result: "success",
                details: {
                  slug: fields.slug,
                  name: fields.name,
                  sort: fields.sort,
                  active
                }
              })
              return {
                ...existing,
                slug: fields.slug,
                name: fields.name,
                sort: fields.sort,
                active,
                updatedAtMs: nowMs
              }
            })
          )
        )
      })

      const deleteCategory: StorefrontAdminService["Service"]["deleteCategory"] = Effect.fn(
        "StorefrontAdmin.deleteCategory"
      )(function*(ctx: RequestContext, id: string) {
        yield* authorize(audit, ctx, "storefront.manage", {
          action: "storefront.category_delete",
          objectType: "category",
          objectId: id,
          platformOnly: true
        })
        return yield* platformTx.run(
          withSql((sql) =>
            Effect.gen(function*() {
              const rows = yield* selectCategorySql(sql, id)
              if (rows[0] === undefined) {
                return yield* new NotFoundError({ resource: "category", id })
              }
              const children = yield* sql<{ readonly id: string }>`
                SELECT id FROM categories WHERE parent_id = ${id} LIMIT 1
              `
              if (children[0] !== undefined) {
                return yield* new ConflictError({ message: "category has child categories" })
              }
              const products = yield* sql<{ readonly id: string }>`
                SELECT id FROM products WHERE category_id = ${id} LIMIT 1
              `
              if (products[0] !== undefined) {
                return yield* new ConflictError({ message: "category has products" })
              }
              yield* sql`DELETE FROM categories WHERE id = ${id}`
              yield* audit.recordFor(ctx, {
                tenantId: PLATFORM_TENANT_ID,
                action: "storefront.category_delete",
                objectType: "category",
                objectId: id,
                result: "success",
                details: {}
              })
            })
          )
        )
      })

      const listBanners: StorefrontAdminService["Service"]["listBanners"] = Effect.fn(
        "StorefrontAdmin.listBanners"
      )(function*(ctx: RequestContext) {
        yield* authorize(audit, ctx, "storefront.read", {
          action: "storefront.list_banners",
          objectType: "banner",
          objectId: "list",
          platformOnly: true
        })
        return yield* platformTx.run(
          withSql((sql) =>
            sql<Record<string, unknown>>`
              SELECT id, title, image_url, link_type, link_target, sort, active,
                     start_at_ms::double precision AS start_at_ms,
                     end_at_ms::double precision AS end_at_ms,
                     created_at_ms::double precision AS created_at_ms,
                     updated_at_ms::double precision AS updated_at_ms
              FROM banners
              ORDER BY sort ASC, id ASC
            `
          ).pipe(Effect.map((rows) => rows.map((row) => mapBannerRow(row))))
        )
      })

      const createBanner: StorefrontAdminService["Service"]["createBanner"] = Effect.fn(
        "StorefrontAdmin.createBanner"
      )(function*(ctx: RequestContext, input: CreateBannerInput) {
        yield* authorize(audit, ctx, "storefront.manage", {
          action: "storefront.banner_create",
          objectType: "banner",
          objectId: "new",
          platformOnly: true
        })
        const fields = yield* validateBannerFields({
          title: input.title,
          imageUrl: input.imageUrl,
          linkType: input.linkType,
          linkTarget: input.linkTarget,
          sort: input.sort,
          active: input.active,
          startAtMs: input.startAtMs,
          endAtMs: input.endAtMs
        })
        return yield* platformTx.run(
          withSql((sql) =>
            Effect.gen(function*() {
              const nowMs = yield* Clock.currentTimeMillis
              const banner: Banner = {
                id: randomUUID(),
                title: fields.title,
                imageUrl: fields.imageUrl,
                linkType: fields.linkType,
                linkTarget: fields.linkTarget,
                sort: fields.sort,
                active: fields.active,
                startAtMs: fields.startAtMs,
                endAtMs: fields.endAtMs,
                createdAtMs: nowMs,
                updatedAtMs: nowMs
              }
              yield* sql`
                INSERT INTO banners (
                  id, title, image_url, link_type, link_target, sort, active,
                  start_at_ms, end_at_ms, created_at_ms, updated_at_ms
                ) VALUES (
                  ${banner.id}, ${banner.title}, ${banner.imageUrl}, ${banner.linkType},
                  ${banner.linkTarget}, ${banner.sort}, ${banner.active},
                  ${banner.startAtMs}, ${banner.endAtMs}, ${banner.createdAtMs}, ${banner.updatedAtMs}
                )
              `
              yield* audit.recordFor(ctx, {
                tenantId: PLATFORM_TENANT_ID,
                action: "storefront.banner_create",
                objectType: "banner",
                objectId: banner.id,
                result: "success",
                details: {
                  title: banner.title,
                  linkType: banner.linkType,
                  linkTarget: banner.linkTarget,
                  active: banner.active
                }
              })
              return banner
            })
          )
        )
      })

      const updateBanner: StorefrontAdminService["Service"]["updateBanner"] = Effect.fn(
        "StorefrontAdmin.updateBanner"
      )(function*(ctx: RequestContext, id: string, input: UpdateBannerInput) {
        yield* authorize(audit, ctx, "storefront.manage", {
          action: "storefront.banner_update",
          objectType: "banner",
          objectId: id,
          platformOnly: true
        })
        return yield* platformTx.run(
          withSql((sql) =>
            Effect.gen(function*() {
              const rows = yield* selectBannerSql(sql, id)
              const row = rows[0]
              if (row === undefined) {
                return yield* new NotFoundError({ resource: "banner", id })
              }
              const existing = mapBannerRow(row)
              const fields = yield* validateBannerFields({
                title: input.title === undefined ? existing.title : input.title,
                imageUrl: input.imageUrl === undefined ? existing.imageUrl : input.imageUrl,
                linkType: input.linkType === undefined ? existing.linkType : input.linkType,
                linkTarget: input.linkTarget === undefined ? existing.linkTarget : input.linkTarget,
                sort: input.sort === undefined ? existing.sort : input.sort,
                active: input.active === undefined ? existing.active : input.active,
                startAtMs: input.startAtMs === undefined ? existing.startAtMs : input.startAtMs,
                endAtMs: input.endAtMs === undefined ? existing.endAtMs : input.endAtMs
              })
              const nowMs = yield* Clock.currentTimeMillis
              yield* sql`
                UPDATE banners
                SET title = ${fields.title}, image_url = ${fields.imageUrl},
                    link_type = ${fields.linkType}, link_target = ${fields.linkTarget},
                    sort = ${fields.sort}, active = ${fields.active},
                    start_at_ms = ${fields.startAtMs}, end_at_ms = ${fields.endAtMs},
                    updated_at_ms = ${nowMs}
                WHERE id = ${id}
              `
              yield* audit.recordFor(ctx, {
                tenantId: PLATFORM_TENANT_ID,
                action: "storefront.banner_update",
                objectType: "banner",
                objectId: id,
                result: "success",
                details: {
                  title: fields.title,
                  linkType: fields.linkType,
                  linkTarget: fields.linkTarget,
                  active: fields.active
                }
              })
              return {
                id: existing.id,
                ...fields,
                createdAtMs: existing.createdAtMs,
                updatedAtMs: nowMs
              }
            })
          )
        )
      })

      const deleteBanner: StorefrontAdminService["Service"]["deleteBanner"] = Effect.fn(
        "StorefrontAdmin.deleteBanner"
      )(function*(ctx: RequestContext, id: string) {
        yield* authorize(audit, ctx, "storefront.manage", {
          action: "storefront.banner_delete",
          objectType: "banner",
          objectId: id,
          platformOnly: true
        })
        return yield* platformTx.run(
          withSql((sql) =>
            Effect.gen(function*() {
              const rows = yield* selectBannerSql(sql, id)
              if (rows[0] === undefined) {
                return yield* new NotFoundError({ resource: "banner", id })
              }
              yield* sql`DELETE FROM banners WHERE id = ${id}`
              yield* audit.recordFor(ctx, {
                tenantId: PLATFORM_TENANT_ID,
                action: "storefront.banner_delete",
                objectType: "banner",
                objectId: id,
                result: "success",
                details: {}
              })
            })
          )
        )
      })

      const listRecommendationSlots: StorefrontAdminService["Service"]["listRecommendationSlots"] =
        Effect.fn("StorefrontAdmin.listRecommendationSlots")(function*(ctx: RequestContext) {
          yield* authorize(audit, ctx, "storefront.read", {
            action: "storefront.list_recommendation_slots",
            objectType: "recommendation_slot",
            objectId: "list",
            platformOnly: true
          })
          return yield* platformTx.run(
            withSql((sql) =>
              Effect.gen(function*() {
                const slotRows = yield* sql<Record<string, unknown>>`
                  SELECT id, key, title, sort, active,
                         created_at_ms::double precision AS created_at_ms,
                         updated_at_ms::double precision AS updated_at_ms
                  FROM recommendation_slots
                  ORDER BY sort ASC, id ASC
                `
                const itemRows = yield* sql<Record<string, unknown>>`
                  SELECT slot_id, product_id, sort, created_at_ms::double precision AS created_at_ms
                  FROM recommendation_items
                  ORDER BY slot_id ASC, sort ASC, product_id ASC
                `
                const itemsBySlot = new Map<string, Array<RecommendationItem>>()
                for (const item of itemRows.map((row) => mapRecommendationItemRow(row))) {
                  const bucket = itemsBySlot.get(item.slotId)
                  if (bucket === undefined) {
                    itemsBySlot.set(item.slotId, [item])
                  } else {
                    bucket.push(item)
                  }
                }
                return slotRows.map((row): RecommendationSlotView => {
                  const slot = mapRecommendationSlotRow(row)
                  return { slot, items: itemsBySlot.get(slot.id) ?? [] }
                })
              })
            )
          )
        })

      const createRecommendationSlot: StorefrontAdminService["Service"]["createRecommendationSlot"] =
        Effect.fn("StorefrontAdmin.createRecommendationSlot")(function*(
          ctx: RequestContext,
          input: CreateRecommendationSlotInput
        ) {
          yield* authorize(audit, ctx, "storefront.manage", {
            action: "storefront.recommendation_slot_create",
            objectType: "recommendation_slot",
            objectId: "new",
            platformOnly: true
          })
          const fields = yield* validateRecommendationSlotFields(input)
          const productIds = dedupe(input.productIds)
          return yield* platformTx.run(
            withSql((sql) =>
              Effect.gen(function*() {
                yield* validateApprovedProducts(sql, productIds, "recommendation")
                const nowMs = yield* Clock.currentTimeMillis
                const slot: RecommendationSlot = {
                  id: randomUUID(),
                  key: fields.key,
                  title: fields.title,
                  sort: fields.sort,
                  active: input.active,
                  createdAtMs: nowMs,
                  updatedAtMs: nowMs
                }
                yield* mapUniqueViolation(
                  sql`
                    INSERT INTO recommendation_slots (id, key, title, sort, active, created_at_ms, updated_at_ms)
                    VALUES (${slot.id}, ${slot.key}, ${slot.title}, ${slot.sort},
                            ${slot.active}, ${slot.createdAtMs}, ${slot.updatedAtMs})
                  `.pipe(Effect.asVoid),
                  "recommendation slot key exists"
                )
                const items: Array<RecommendationItem> = []
                for (const [index, productId] of productIds.entries()) {
                  const item: RecommendationItem = {
                    slotId: slot.id,
                    productId,
                    sort: index,
                    createdAtMs: nowMs
                  }
                  yield* sql`
                    INSERT INTO recommendation_items (slot_id, product_id, sort, created_at_ms)
                    VALUES (${item.slotId}, ${item.productId}, ${item.sort}, ${item.createdAtMs})
                  `
                  items.push(item)
                }
                yield* audit.recordFor(ctx, {
                  tenantId: PLATFORM_TENANT_ID,
                  action: "storefront.recommendation_slot_create",
                  objectType: "recommendation_slot",
                  objectId: slot.id,
                  result: "success",
                  details: {
                    key: slot.key,
                    title: slot.title,
                    active: slot.active,
                    productIds
                  }
                })
                return { slot, items }
              })
            )
          )
        })

      const updateRecommendationSlot: StorefrontAdminService["Service"]["updateRecommendationSlot"] =
        Effect.fn("StorefrontAdmin.updateRecommendationSlot")(function*(
          ctx: RequestContext,
          id: string,
          input: UpdateRecommendationSlotInput
        ) {
          yield* authorize(audit, ctx, "storefront.manage", {
            action: "storefront.recommendation_slot_update",
            objectType: "recommendation_slot",
            objectId: id,
            platformOnly: true
          })
          const productIds = input.productIds === undefined ? undefined : dedupe(input.productIds)
          return yield* platformTx.run(
            withSql((sql) =>
              Effect.gen(function*() {
                const rows = yield* selectRecommendationSlotSql(sql, id)
                const row = rows[0]
                if (row === undefined) {
                  return yield* new NotFoundError({ resource: "recommendation_slot", id })
                }
                const existing = mapRecommendationSlotRow(row)
                const fields = yield* validateRecommendationSlotFields({
                  key: input.key === undefined ? existing.key : input.key,
                  title: input.title === undefined ? existing.title : input.title,
                  sort: input.sort === undefined ? existing.sort : input.sort
                })
                if (fields.key !== existing.key) {
                  const conflict = yield* sql<{ readonly id: string }>`
                    SELECT id FROM recommendation_slots WHERE key = ${fields.key} AND id <> ${id} LIMIT 1
                  `
                  if (conflict[0] !== undefined) {
                    return yield* new ConflictError({ message: "recommendation slot key exists" })
                  }
                }
                if (productIds !== undefined) {
                  yield* validateApprovedProducts(sql, productIds, "recommendation")
                }
                const active = input.active === undefined ? existing.active : input.active
                const nowMs = yield* Clock.currentTimeMillis
                yield* mapUniqueViolation(
                  sql`
                    UPDATE recommendation_slots
                    SET key = ${fields.key}, title = ${fields.title}, sort = ${fields.sort},
                        active = ${active}, updated_at_ms = ${nowMs}
                    WHERE id = ${id}
                  `.pipe(Effect.asVoid),
                  "recommendation slot key exists"
                )
                if (productIds !== undefined) {
                  yield* sql`DELETE FROM recommendation_items WHERE slot_id = ${id}`
                  for (const [index, productId] of productIds.entries()) {
                    yield* sql`
                      INSERT INTO recommendation_items (slot_id, product_id, sort, created_at_ms)
                      VALUES (${id}, ${productId}, ${index}, ${nowMs})
                    `
                  }
                }
                const items = (yield* selectRecommendationItemsSql(sql, id)).map((itemRow) =>
                  mapRecommendationItemRow(itemRow)
                )
                yield* audit.recordFor(ctx, {
                  tenantId: PLATFORM_TENANT_ID,
                  action: "storefront.recommendation_slot_update",
                  objectType: "recommendation_slot",
                  objectId: id,
                  result: "success",
                  details: {
                    key: fields.key,
                    title: fields.title,
                    sort: fields.sort,
                    active
                  }
                })
                const updated: RecommendationSlot = {
                  ...existing,
                  key: fields.key,
                  title: fields.title,
                  sort: fields.sort,
                  active,
                  updatedAtMs: nowMs
                }
                return { slot: updated, items }
              })
            )
          )
        })

      const deleteRecommendationSlot: StorefrontAdminService["Service"]["deleteRecommendationSlot"] =
        Effect.fn("StorefrontAdmin.deleteRecommendationSlot")(function*(ctx: RequestContext, id: string) {
          yield* authorize(audit, ctx, "storefront.manage", {
            action: "storefront.recommendation_slot_delete",
            objectType: "recommendation_slot",
            objectId: id,
            platformOnly: true
          })
          return yield* platformTx.run(
            withSql((sql) =>
              Effect.gen(function*() {
                const rows = yield* selectRecommendationSlotSql(sql, id)
                if (rows[0] === undefined) {
                  return yield* new NotFoundError({ resource: "recommendation_slot", id })
                }
                yield* sql`DELETE FROM recommendation_slots WHERE id = ${id}`
                yield* audit.recordFor(ctx, {
                  tenantId: PLATFORM_TENANT_ID,
                  action: "storefront.recommendation_slot_delete",
                  objectType: "recommendation_slot",
                  objectId: id,
                  result: "success",
                  details: {}
                })
              })
            )
          )
        })

      const listActivitySections: StorefrontAdminService["Service"]["listActivitySections"] = Effect.fn(
        "StorefrontAdmin.listActivitySections"
      )(function*(ctx: RequestContext) {
        yield* authorize(audit, ctx, "storefront.read", {
          action: "storefront.list_activity_sections",
          objectType: "activity_section",
          objectId: "list",
          platformOnly: true
        })
        return yield* platformTx.run(
          withSql((sql) =>
            Effect.gen(function*() {
              const sectionRows = yield* sql<Record<string, unknown>>`
                SELECT id, title, tag, description, sort, active,
                       start_at_ms::double precision AS start_at_ms,
                       end_at_ms::double precision AS end_at_ms,
                       created_at_ms::double precision AS created_at_ms,
                       updated_at_ms::double precision AS updated_at_ms
                FROM activity_sections
                ORDER BY sort ASC, id ASC
              `
              const productRows = yield* sql<Record<string, unknown>>`
                SELECT section_id, product_id, sort, created_at_ms::double precision AS created_at_ms
                FROM activity_section_products
                ORDER BY section_id ASC, sort ASC, product_id ASC
              `
              const productsBySection = new Map<string, Array<ActivitySectionProduct>>()
              for (const item of productRows.map((row) => mapActivitySectionProductRow(row))) {
                const bucket = productsBySection.get(item.sectionId)
                if (bucket === undefined) {
                  productsBySection.set(item.sectionId, [item])
                } else {
                  bucket.push(item)
                }
              }
              return sectionRows.map((row): ActivitySectionView => {
                const section = mapActivitySectionRow(row)
                return { section, items: productsBySection.get(section.id) ?? [] }
              })
            })
          )
        )
      })

      const createActivitySection: StorefrontAdminService["Service"]["createActivitySection"] = Effect.fn(
        "StorefrontAdmin.createActivitySection"
      )(function*(ctx: RequestContext, input: CreateActivitySectionInput) {
        yield* authorize(audit, ctx, "storefront.manage", {
          action: "storefront.activity_section_create",
          objectType: "activity_section",
          objectId: "new",
          platformOnly: true
        })
        const fields = yield* validateActivityFields(input)
        const productIds = dedupe(input.productIds)
        return yield* platformTx.run(
          withSql((sql) =>
            Effect.gen(function*() {
              yield* validateApprovedProducts(sql, productIds, "activity")
              const nowMs = yield* Clock.currentTimeMillis
              const section: ActivitySection = {
                id: randomUUID(),
                title: fields.title,
                tag: fields.tag,
                description: fields.description,
                sort: fields.sort,
                active: input.active,
                startAtMs: fields.startAtMs,
                endAtMs: fields.endAtMs,
                createdAtMs: nowMs,
                updatedAtMs: nowMs
              }
              yield* sql`
                INSERT INTO activity_sections (
                  id, title, tag, description, sort, active,
                  start_at_ms, end_at_ms, created_at_ms, updated_at_ms
                ) VALUES (
                  ${section.id}, ${section.title}, ${section.tag}, ${section.description},
                  ${section.sort}, ${section.active}, ${section.startAtMs}, ${section.endAtMs},
                  ${section.createdAtMs}, ${section.updatedAtMs}
                )
              `
              const items: Array<ActivitySectionProduct> = []
              for (const [index, productId] of productIds.entries()) {
                const item: ActivitySectionProduct = {
                  sectionId: section.id,
                  productId,
                  sort: index,
                  createdAtMs: nowMs
                }
                yield* sql`
                  INSERT INTO activity_section_products (section_id, product_id, sort, created_at_ms)
                  VALUES (${item.sectionId}, ${item.productId}, ${item.sort}, ${item.createdAtMs})
                `
                items.push(item)
              }
              yield* audit.recordFor(ctx, {
                tenantId: PLATFORM_TENANT_ID,
                action: "storefront.activity_section_create",
                objectType: "activity_section",
                objectId: section.id,
                result: "success",
                details: {
                  title: section.title,
                  tag: section.tag,
                  active: section.active,
                  productIds
                }
              })
              return { section, items }
            })
          )
        )
      })

      const updateActivitySection: StorefrontAdminService["Service"]["updateActivitySection"] = Effect.fn(
        "StorefrontAdmin.updateActivitySection"
      )(function*(ctx: RequestContext, id: string, input: UpdateActivitySectionInput) {
        yield* authorize(audit, ctx, "storefront.manage", {
          action: "storefront.activity_section_update",
          objectType: "activity_section",
          objectId: id,
          platformOnly: true
        })
        const productIds = input.productIds === undefined ? undefined : dedupe(input.productIds)
        return yield* platformTx.run(
          withSql((sql) =>
            Effect.gen(function*() {
              const rows = yield* selectActivitySectionSql(sql, id)
              const row = rows[0]
              if (row === undefined) {
                return yield* new NotFoundError({ resource: "activity_section", id })
              }
              const existing = mapActivitySectionRow(row)
              const fields = yield* validateActivityFields({
                title: input.title === undefined ? existing.title : input.title,
                tag: input.tag === undefined ? existing.tag : input.tag,
                description:
                  input.description === undefined ? existing.description : input.description,
                sort: input.sort === undefined ? existing.sort : input.sort,
                startAtMs: input.startAtMs === undefined ? existing.startAtMs : input.startAtMs,
                endAtMs: input.endAtMs === undefined ? existing.endAtMs : input.endAtMs
              })
              if (productIds !== undefined) {
                yield* validateApprovedProducts(sql, productIds, "activity")
              }
              const active = input.active === undefined ? existing.active : input.active
              const nowMs = yield* Clock.currentTimeMillis
              yield* sql`
                UPDATE activity_sections
                SET title = ${fields.title}, tag = ${fields.tag}, description = ${fields.description},
                    sort = ${fields.sort}, active = ${active}, start_at_ms = ${fields.startAtMs},
                    end_at_ms = ${fields.endAtMs}, updated_at_ms = ${nowMs}
                WHERE id = ${id}
              `
              if (productIds !== undefined) {
                yield* sql`DELETE FROM activity_section_products WHERE section_id = ${id}`
                for (const [index, productId] of productIds.entries()) {
                  yield* sql`
                    INSERT INTO activity_section_products (section_id, product_id, sort, created_at_ms)
                    VALUES (${id}, ${productId}, ${index}, ${nowMs})
                  `
                }
              }
              const items = (yield* selectActivityProductsSql(sql, id)).map((itemRow) =>
                mapActivitySectionProductRow(itemRow)
              )
              yield* audit.recordFor(ctx, {
                tenantId: PLATFORM_TENANT_ID,
                action: "storefront.activity_section_update",
                objectType: "activity_section",
                objectId: id,
                result: "success",
                details: {
                  title: fields.title,
                  tag: fields.tag,
                  active
                }
              })
              const updated: ActivitySection = {
                ...existing,
                ...fields,
                active,
                updatedAtMs: nowMs
              }
              return { section: updated, items }
            })
          )
        )
      })

      const deleteActivitySection: StorefrontAdminService["Service"]["deleteActivitySection"] = Effect.fn(
        "StorefrontAdmin.deleteActivitySection"
      )(function*(ctx: RequestContext, id: string) {
        yield* authorize(audit, ctx, "storefront.manage", {
          action: "storefront.activity_section_delete",
          objectType: "activity_section",
          objectId: id,
          platformOnly: true
        })
        return yield* platformTx.run(
          withSql((sql) =>
            Effect.gen(function*() {
              const rows = yield* selectActivitySectionSql(sql, id)
              if (rows[0] === undefined) {
                return yield* new NotFoundError({ resource: "activity_section", id })
              }
              yield* sql`DELETE FROM activity_sections WHERE id = ${id}`
              yield* audit.recordFor(ctx, {
                tenantId: PLATFORM_TENANT_ID,
                action: "storefront.activity_section_delete",
                objectType: "activity_section",
                objectId: id,
                result: "success",
                details: {}
              })
            })
          )
        )
      })

      return StorefrontAdminService.of({
        listCategories,
        createCategory,
        updateCategory,
        deleteCategory,
        listBanners,
        createBanner,
        updateBanner,
        deleteBanner,
        listRecommendationSlots,
        createRecommendationSlot,
        updateRecommendationSlot,
        deleteRecommendationSlot,
        listActivitySections,
        createActivitySection,
        updateActivitySection,
        deleteActivitySection
      })
    })
  )

const assertMerchantScope = (ctx: RequestContext): Effect.Effect<void, ForbiddenError> =>
  Effect.gen(function*() {
    if (ctx.actor.tenantId !== ctx.tenant.id) {
      return yield* new ForbiddenError({ message: "cross_tenant_forbidden" })
    }
    if (ctx.tenant.kind !== "merchant") {
      return yield* new ForbiddenError({ message: "merchant_tenant_required" })
    }
  })

const loadShopProfile = (
  sql: SqlClient.SqlClient,
  tenantId: string
): Effect.Effect<ShopProfile | undefined, SqlError.SqlError> =>
  sql<Record<string, unknown>>`
    SELECT tenant_id, display_name, logo_url, announcement, updated_by,
           updated_at_ms::double precision AS updated_at_ms
    FROM shop_profiles
    WHERE tenant_id = ${tenantId}
  `.pipe(
    Effect.map((rows) => {
      const row = rows[0]
      return row === undefined ? undefined : mapShopProfileRow(row)
    })
  )

const ensureShopProfile = (
  sql: SqlClient.SqlClient,
  tenantId: string,
  fallbackName: string,
  actorId: string,
  nowMs: number
): Effect.Effect<ShopProfile, SqlError.SqlError | PersistenceError> =>
  Effect.gen(function*() {
    yield* sql`
      INSERT INTO shop_profiles (
        tenant_id, display_name, logo_url, announcement, updated_by, created_at_ms, updated_at_ms
      ) VALUES (
        ${tenantId}, ${fallbackName}, NULL, NULL, ${actorId}, ${nowMs}, ${nowMs}
      )
      ON CONFLICT (tenant_id) DO NOTHING
    `
    const profile = yield* loadShopProfile(sql, tenantId)
    if (profile === undefined) {
      return yield* new PersistenceError({ message: "shop profile could not be loaded" })
    }
    return profile
  })

export const ShopProfileLive: Layer.Layer<ShopProfileService, never, TenantTx | AuditService> =
  Layer.effect(
    ShopProfileService,
    Effect.gen(function*() {
      const tenantTx = yield* TenantTx
      const audit = yield* AuditService

      const getMerchantProfile: ShopProfileService["Service"]["getMerchantProfile"] = Effect.fn(
        "ShopProfile.getMerchantProfile"
      )(function*(ctx: RequestContext) {
        yield* authorize(audit, ctx, "catalog.read", {
          action: "shop.get_profile",
          objectType: "shop_profile",
          objectId: ctx.tenant.id
        })
        yield* assertMerchantScope(ctx)
        return yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const existing = yield* loadShopProfile(sql, ctx.tenant.id)
              if (existing !== undefined) return existing
              const nowMs = yield* Clock.currentTimeMillis
              return yield* ensureShopProfile(
                sql,
                ctx.tenant.id,
                ctx.tenant.name,
                ctx.actor.userId,
                nowMs
              )
            })
          )
        )
      })

      const updateMerchantProfile: ShopProfileService["Service"]["updateMerchantProfile"] = Effect.fn(
        "ShopProfile.updateMerchantProfile"
      )(function*(ctx: RequestContext, input: UpdateShopProfileInput) {
        yield* authorize(audit, ctx, "catalog.manage", {
          action: "shop.update_profile",
          objectType: "shop_profile",
          objectId: ctx.tenant.id
        })
        yield* assertMerchantScope(ctx)
        const displayName = input.displayName.trim()
        if (displayName.length === 0) {
          return yield* new ValidationError({ message: "displayName is required" })
        }
        const logoUrl = input.logoUrl === null ? null : input.logoUrl.trim()
        if (logoUrl !== null && (logoUrl.length === 0 || !isAllowedUrl(logoUrl))) {
          return yield* new ValidationError({
            message: "logoUrl must be an http(s) URL or static path"
          })
        }
        const announcementText = input.announcement === null ? null : input.announcement.trim()
        const announcement =
          announcementText === null || announcementText.length === 0 ? null : announcementText
        return yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const nowMs = yield* Clock.currentTimeMillis
              yield* ensureShopProfile(
                sql,
                ctx.tenant.id,
                ctx.tenant.name,
                ctx.actor.userId,
                nowMs
              )
              yield* sql`
                UPDATE shop_profiles
                SET display_name = ${displayName}, logo_url = ${logoUrl},
                    announcement = ${announcement}, updated_by = ${ctx.actor.userId},
                    updated_at_ms = ${nowMs}
                WHERE tenant_id = ${ctx.tenant.id}
              `
              yield* audit.recordFor(ctx, {
                tenantId: ctx.tenant.id,
                action: "shop.profile_update",
                objectType: "shop_profile",
                objectId: ctx.tenant.id,
                result: "success",
                details: { displayName }
              })
              return {
                tenantId: ctx.tenant.id,
                displayName,
                logoUrl,
                announcement,
                updatedBy: ctx.actor.userId,
                updatedAtMs: nowMs
              }
            })
          )
        )
      })

      return ShopProfileService.of({
        getMerchantProfile,
        updateMerchantProfile
      })
    })
  )






