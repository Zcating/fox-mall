import { Effect, Schema } from "effect"
import { SqlError, type SqlClient } from "effect/sql"
import type {
  ActivitySectionSummary,
  Banner,
  Category,
  CategoryRef,
  CategoryTreeNode,
  ProductListQuery,
  ProductSort,
  PublicReview,
  PublicSku,
  StorefrontActivityDetail,
  StorefrontActivityList,
  StorefrontHome,
  StorefrontProductDetail,
  StorefrontProductList,
  StorefrontProductSummary,
  StorefrontRecommendationSlot,
  StorefrontShopDetail,
  StorefrontShopList,
  StorefrontShopSummary
} from "../domain/commerce.ts"
import { NotFoundError, PersistenceError, type AppError } from "../domain/errors.ts"
import { CurrentSql } from "./db/Database.ts"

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

const clampPage = (page: number): number =>
  Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1

const clampPageSize = (pageSize: number): number =>
  Number.isFinite(pageSize) ? Math.min(50, Math.max(1, Math.floor(pageSize))) : 12

const escapeLikePattern = (value: string): string =>
  value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")

const isDefined = <A>(value: A | undefined): value is A => value !== undefined

const placeholders = (count: number): string =>
  Array.from({ length: count }, (_, index) => `$${index + 1}`).join(", ")

const PUBLIC_PRODUCTS_CTE = `
public_products AS (
  SELECT
    p.id,
    p.tenant_id,
    p.title,
    p.description,
    p.category_id,
    c.id AS category_ref_id,
    c.slug AS category_slug,
    c.name AS category_name,
    sku.price_min_cents,
    sku.price_max_cents,
    sku.currency,
    sku.total_available,
    sales.sales_count,
    rating.rating_average,
    rating.rating_count,
    t.slug AS shop_slug,
    t.name AS shop_name,
    COALESCE(sp.display_name, t.name) AS shop_display_name,
    sp.logo_url AS shop_logo_url,
    sp.announcement AS shop_announcement,
    p.created_at_ms::double precision AS created_at_ms,
    p.updated_at_ms::double precision AS updated_at_ms
  FROM products p
  JOIN tenants t ON t.id = p.tenant_id AND t.kind = 'merchant' AND t.status = 'active'
  LEFT JOIN shop_profiles sp ON sp.tenant_id = t.id
  LEFT JOIN categories c ON c.id = p.category_id AND c.active = true
  JOIN LATERAL (
    SELECT
      MIN(s.price_cents)::int AS price_min_cents,
      MAX(s.price_cents)::int AS price_max_cents,
      (ARRAY_AGG(s.currency ORDER BY s.price_cents ASC, s.id ASC))[1] AS currency,
      COALESCE(SUM(i.available), 0)::int AS total_available
    FROM skus s
    LEFT JOIN inventory i ON i.tenant_id = s.tenant_id AND i.sku_id = s.id
    WHERE s.tenant_id = p.tenant_id AND s.product_id = p.id AND s.status = 'active'
    HAVING COUNT(*) > 0
  ) sku ON true
  LEFT JOIN LATERAL (
    SELECT
      AVG(r.rating)::double precision AS rating_average,
      COUNT(*)::int AS rating_count
    FROM customer_reviews r
    WHERE r.tenant_id = 'platform'
      AND r.merchant_tenant_id = p.tenant_id
      AND r.product_id = p.id
  ) rating ON true
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(oi.qty), 0)::int AS sales_count
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id AND o.tenant_id = oi.tenant_id
    JOIN skus s2 ON s2.id = oi.sku_id AND s2.tenant_id = oi.tenant_id
    WHERE oi.tenant_id = p.tenant_id
      AND s2.product_id = p.id
      AND o.status IN ('paid', 'fulfilling', 'shipped', 'completed', 'refunding', 'refunded')
  ) sales ON true
  WHERE p.status = 'approved'
)
`

const categoryRowSchema = Schema.Struct({
  id: Schema.String,
  parent_id: Schema.NullOr(Schema.String),
  slug: Schema.String,
  name: Schema.String,
  sort: Schema.Number,
  active: Schema.Boolean,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const decodeCategoryRow = (row: unknown): Category => {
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

export const loadCategories = (): Effect.Effect<ReadonlyArray<CategoryTreeNode>, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT c.id, c.parent_id, c.slug, c.name, c.sort::int AS sort, c.active,
                c.created_at_ms::double precision AS created_at_ms,
                c.updated_at_ms::double precision AS updated_at_ms
         FROM categories c
         WHERE c.active = true
         ORDER BY c.sort ASC, c.id ASC`
      )
      .pipe(
        Effect.map((rows) => {
          const categories = rows.map(decodeCategoryRow)
          return categories
            .filter((category) => category.parentId === null)
            .map((root): CategoryTreeNode => ({
              id: root.id,
              slug: root.slug,
              name: root.name,
              sort: root.sort,
              active: root.active,
              children: categories.filter((child) => child.parentId === root.id)
            }))
        })
      )
  )

const bannerRowSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  image_url: Schema.String,
  link_type: Schema.Literals(["none", "category", "product", "shop", "search"]),
  link_target: Schema.NullOr(Schema.String),
  sort: Schema.Number,
  active: Schema.Boolean,
  start_at_ms: Schema.NullOr(Schema.Number),
  end_at_ms: Schema.NullOr(Schema.Number),
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const decodeBannerRow = (row: unknown): Banner => {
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

export const loadBanners = (nowMs: number): Effect.Effect<ReadonlyArray<Banner>, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT b.id, b.title, b.image_url, b.link_type, b.link_target, b.sort::int AS sort, b.active,
                b.start_at_ms::double precision AS start_at_ms,
                b.end_at_ms::double precision AS end_at_ms,
                b.created_at_ms::double precision AS created_at_ms,
                b.updated_at_ms::double precision AS updated_at_ms
         FROM banners b
         WHERE b.active = true
           AND (b.start_at_ms IS NULL OR b.start_at_ms <= $1::bigint)
           AND (b.end_at_ms IS NULL OR b.end_at_ms > $1::bigint)
         ORDER BY b.sort ASC, b.id ASC`,
        [nowMs]
      )
      .pipe(Effect.map((rows) => rows.map(decodeBannerRow)))
  )

const activityRowSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  tag: Schema.String,
  description: Schema.String,
  sort: Schema.Number,
  start_at_ms: Schema.NullOr(Schema.Number),
  end_at_ms: Schema.NullOr(Schema.Number)
})

const decodeActivityRow = (row: unknown): ActivitySectionSummary => {
  const decoded = Schema.decodeUnknownSync(activityRowSchema)(row)
  return {
    id: decoded.id,
    title: decoded.title,
    tag: decoded.tag,
    description: decoded.description,
    sort: decoded.sort,
    startAtMs: decoded.start_at_ms,
    endAtMs: decoded.end_at_ms
  }
}

const ACTIVITY_COLUMNS = `
  a.id, a.title, a.tag, a.description, a.sort::int AS sort,
  a.start_at_ms::double precision AS start_at_ms,
  a.end_at_ms::double precision AS end_at_ms
`

export const loadActivitySections = (nowMs: number): Effect.Effect<ReadonlyArray<ActivitySectionSummary>, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT ${ACTIVITY_COLUMNS}
         FROM activity_sections a
         WHERE a.active = true
           AND (a.start_at_ms IS NULL OR a.start_at_ms <= $1::bigint)
           AND (a.end_at_ms IS NULL OR a.end_at_ms > $1::bigint)
         ORDER BY a.sort ASC, a.id ASC`,
        [nowMs]
      )
      .pipe(Effect.map((rows) => rows.map(decodeActivityRow)))
  )

export const loadActivitySection = (
  id: string,
  nowMs: number
): Effect.Effect<ActivitySectionSummary | undefined, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT ${ACTIVITY_COLUMNS}
         FROM activity_sections a
         WHERE a.id = $2
           AND a.active = true
           AND (a.start_at_ms IS NULL OR a.start_at_ms <= $1::bigint)
           AND (a.end_at_ms IS NULL OR a.end_at_ms > $1::bigint)
         LIMIT 1`,
        [nowMs, id]
      )
      .pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeActivityRow(rows[0]))))
  )

const productSummaryRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  title: Schema.String,
  description: Schema.String,
  category_id: Schema.NullOr(Schema.String),
  category_ref_id: Schema.NullOr(Schema.String),
  category_slug: Schema.NullOr(Schema.String),
  category_name: Schema.NullOr(Schema.String),
  price_min_cents: Schema.Number,
  price_max_cents: Schema.Number,
  currency: Schema.String,
  total_available: Schema.Number,
  sales_count: Schema.Number,
  rating_average: Schema.NullOr(Schema.Number),
  rating_count: Schema.Number,
  shop_slug: Schema.String,
  shop_name: Schema.String,
  shop_display_name: Schema.String,
  shop_logo_url: Schema.NullOr(Schema.String),
  shop_announcement: Schema.NullOr(Schema.String),
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const decodeProductSummaryRow = (row: unknown): StorefrontProductSummary => {
  const decoded = Schema.decodeUnknownSync(productSummaryRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    title: decoded.title,
    description: decoded.description,
    categoryId: decoded.category_id,
    category:
      decoded.category_ref_id === null || decoded.category_slug === null || decoded.category_name === null
        ? null
        : {
            id: decoded.category_ref_id,
            slug: decoded.category_slug,
            name: decoded.category_name
          },
    priceMinCents: decoded.price_min_cents,
    priceMaxCents: decoded.price_max_cents,
    currency: decoded.currency,
    totalAvailable: decoded.total_available,
    inStock: decoded.total_available > 0,
    salesCount: decoded.sales_count,
    rating: {
      average: decoded.rating_average,
      count: decoded.rating_count
    },
    shop: {
      tenantId: decoded.tenant_id,
      slug: decoded.shop_slug,
      name: decoded.shop_name,
      displayName: decoded.shop_display_name,
      logoUrl: decoded.shop_logo_url,
      announcement: decoded.shop_announcement
    },
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

export const loadVisibleProductSummariesByIds = (
  productIds: ReadonlyArray<string>
): Effect.Effect<ReadonlyMap<string, StorefrontProductSummary>, AppError> =>
  Effect.gen(function*() {
    if (productIds.length === 0) return new Map<string, StorefrontProductSummary>()
    const rows = yield* withSql((sql) =>
      sql.unsafe<Record<string, unknown>>(
        `WITH ${PUBLIC_PRODUCTS_CTE}
         SELECT * FROM public_products WHERE id IN (${placeholders(productIds.length)})`,
        productIds
      )
    )
    const summaries = new Map<string, StorefrontProductSummary>()
    for (const row of rows) {
      const summary = decodeProductSummaryRow(row)
      summaries.set(summary.id, summary)
    }
    return summaries
  })

export const loadProductSummaryById = (
  productId: string
): Effect.Effect<StorefrontProductSummary | undefined, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `WITH ${PUBLIC_PRODUCTS_CTE} SELECT * FROM public_products WHERE id = $1`,
        [productId]
      )
      .pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeProductSummaryRow(rows[0]))))
  )

const activeCategorySchema = Schema.Struct({
  id: Schema.String,
  parent_id: Schema.NullOr(Schema.String)
})

const findActiveCategory = (
  value: string
): Effect.Effect<{ readonly id: string; readonly parent_id: string | null } | undefined, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT id, parent_id
         FROM categories
         WHERE (id = $1 OR slug = $1) AND active = true
         ORDER BY (id = $1) DESC
         LIMIT 1`,
        [value]
      )
      .pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : Schema.decodeUnknownSync(activeCategorySchema)(rows[0]))))
  )

const productOrderBy = (sort: ProductSort | undefined): string => {
  switch (sort) {
    case "price_asc":
      return "bp.price_min_cents ASC, bp.id ASC"
    case "price_desc":
      return "bp.price_min_cents DESC, bp.id ASC"
    case "sales":
      return "bp.sales_count DESC, bp.id ASC"
    case "newest":
    case undefined:
      return "bp.created_at_ms DESC, bp.id ASC"
  }
}

export const loadProductList = (query: ProductListQuery): Effect.Effect<StorefrontProductList, AppError> =>
  Effect.gen(function*() {
    const page = clampPage(query.page ?? 1)
    const pageSize = clampPageSize(query.pageSize ?? 12)
    const conditions: Array<string> = []
    const params: Array<unknown> = []
    const addParam = (value: unknown): string => {
      params.push(value)
      return `$${params.length}`
    }

    const categoryInput = query.category?.trim()
    if (categoryInput !== undefined && categoryInput.length > 0) {
      const category = yield* findActiveCategory(categoryInput)
      if (category === undefined) {
        return { items: [], total: 0, page, pageSize }
      }
      const categoryParam = addParam(category.id)
      if (category.parent_id === null) {
        conditions.push(
          `(bp.category_id = ${categoryParam} OR EXISTS (
            SELECT 1 FROM categories cc
            WHERE cc.id = bp.category_id AND cc.parent_id = ${categoryParam} AND cc.active = true
          ))`
        )
      } else {
        conditions.push(`bp.category_id = ${categoryParam}`)
      }
    }

    const q = query.q?.trim()
    if (q !== undefined && q.length > 0) {
      const patternParam = addParam(`%${escapeLikePattern(q)}%`)
      conditions.push(`(bp.title ILIKE ${patternParam} OR bp.description ILIKE ${patternParam})`)
    }

    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      const minParam = addParam(query.minPrice ?? null)
      const maxParam = addParam(query.maxPrice ?? null)
      conditions.push(
        `EXISTS (
          SELECT 1 FROM skus sx
          WHERE sx.tenant_id = bp.tenant_id AND sx.product_id = bp.id AND sx.status = 'active'
            AND (${minParam}::int IS NULL OR sx.price_cents >= ${minParam}::int)
            AND (${maxParam}::int IS NULL OR sx.price_cents <= ${maxParam}::int)
        )`
      )
    }

    const whereSql = conditions.length === 0 ? "" : `WHERE ${conditions.join(" AND ")}`

    const total = yield* withSql((sql) =>
      sql
        .unsafe<{ readonly total: number }>(
          `WITH ${PUBLIC_PRODUCTS_CTE}
           SELECT COUNT(*)::int AS total FROM public_products bp ${whereSql}`,
          params
        )
        .pipe(Effect.map((rows) => rows[0]?.total ?? 0))
    )

    if (total === 0) {
      return { items: [], total: 0, page, pageSize }
    }

    const limitParam = `$${params.length + 1}`
    const offsetParam = `$${params.length + 2}`
    const rows = yield* withSql((sql) =>
      sql.unsafe<Record<string, unknown>>(
        `WITH ${PUBLIC_PRODUCTS_CTE}
         SELECT bp.* FROM public_products bp ${whereSql}
         ORDER BY ${productOrderBy(query.sort)}
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
        [...params, pageSize, (page - 1) * pageSize]
      )
    )

    return { items: rows.map(decodeProductSummaryRow), total, page, pageSize }
  })

const publicSkuRowSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  price_cents: Schema.Number,
  currency: Schema.String,
  available: Schema.Number
})

const decodePublicSkuRow = (row: unknown): PublicSku => {
  const decoded = Schema.decodeUnknownSync(publicSkuRowSchema)(row)
  return {
    id: decoded.id,
    name: decoded.name,
    priceCents: decoded.price_cents,
    currency: decoded.currency,
    available: decoded.available
  }
}

const categoryPathRowSchema = Schema.Struct({
  id: Schema.String,
  slug: Schema.String,
  name: Schema.String,
  depth: Schema.Number
})

const loadActiveSkus = (
  tenantId: string,
  productId: string
): Effect.Effect<ReadonlyArray<PublicSku>, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT s.id, s.name, s.price_cents::int AS price_cents, s.currency,
                COALESCE(SUM(i.available), 0)::int AS available
         FROM skus s
         LEFT JOIN inventory i ON i.tenant_id = s.tenant_id AND i.sku_id = s.id
         WHERE s.tenant_id = $1 AND s.product_id = $2 AND s.status = 'active'
         GROUP BY s.id, s.name, s.price_cents, s.currency
         ORDER BY s.price_cents ASC, s.id ASC`,
        [tenantId, productId]
      )
      .pipe(Effect.map((rows) => rows.map(decodePublicSkuRow)))
  )

const loadCategoryPath = (categoryId: string): Effect.Effect<ReadonlyArray<CategoryRef>, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `WITH RECURSIVE path AS (
           SELECT c.id, c.parent_id, c.slug, c.name, 0 AS depth
           FROM categories c
           WHERE c.id = $1 AND c.active = true
           UNION ALL
           SELECT p.id, p.parent_id, p.slug, p.name, path.depth + 1
           FROM categories p
           JOIN path ON p.id = path.parent_id
           WHERE p.active = true AND path.depth < 10
         )
         SELECT id, slug, name, depth FROM path ORDER BY depth DESC`,
        [categoryId]
      )
      .pipe(
        Effect.map((rows) =>
          rows.map((row): CategoryRef => {
            const decoded = Schema.decodeUnknownSync(categoryPathRowSchema)(row)
            return { id: decoded.id, slug: decoded.slug, name: decoded.name }
          })
        )
      )
  )

const reviewRowSchema = Schema.Struct({
  id: Schema.String,
  rating: Schema.Number,
  content: Schema.String,
  created_at_ms: Schema.Number,
  author_name: Schema.NullOr(Schema.String)
})

const maskAuthorName = (name: string | null): string => {
  const trimmed = name?.trim() ?? ""
  if (trimmed.length === 0) return "匿名用户"
  const first = Array.from(trimmed)[0]
  return first === undefined ? "匿名用户" : `${first}***`
}

const loadProductReviews = (
  merchantTenantId: string,
  productId: string,
  page: number,
  pageSize: number
): Effect.Effect<StorefrontProductDetail["reviews"], AppError> =>
  Effect.gen(function*() {
    const total = yield* withSql((sql) =>
      sql
        .unsafe<{ readonly total: number }>(
          `SELECT COUNT(*)::int AS total
           FROM customer_reviews r
           WHERE r.tenant_id = 'platform' AND r.merchant_tenant_id = $1 AND r.product_id = $2`,
          [merchantTenantId, productId]
        )
        .pipe(Effect.map((rows) => rows[0]?.total ?? 0))
    )

    const items = yield* withSql((sql) =>
      sql
        .unsafe<Record<string, unknown>>(
          `SELECT r.id, r.rating::int AS rating, r.content,
                  r.created_at_ms::double precision AS created_at_ms,
                  u.name AS author_name
           FROM customer_reviews r
           LEFT JOIN users u ON u.tenant_id = 'platform' AND u.id = r.customer_id
           WHERE r.tenant_id = 'platform' AND r.merchant_tenant_id = $1 AND r.product_id = $2
           ORDER BY r.created_at_ms DESC, r.id ASC
           LIMIT $3 OFFSET $4`,
          [merchantTenantId, productId, pageSize, (page - 1) * pageSize]
        )
        .pipe(
          Effect.map((rows) =>
            rows.map((row): PublicReview => {
              const decoded = Schema.decodeUnknownSync(reviewRowSchema)(row)
              return {
                id: decoded.id,
                authorName: maskAuthorName(decoded.author_name),
                rating: decoded.rating,
                content: decoded.content,
                createdAtMs: decoded.created_at_ms
              }
            })
          )
        )
    )

    return { items, total, page, pageSize }
  })

export const loadProductDetail = (
  productId: string,
  page: number,
  pageSize: number
): Effect.Effect<StorefrontProductDetail, AppError> =>
  Effect.gen(function*() {
    const safePage = clampPage(page)
    const safePageSize = clampPageSize(pageSize)
    const summary = yield* loadProductSummaryById(productId)
    if (summary === undefined) {
      return yield* new NotFoundError({ resource: "product", id: productId })
    }
    const skus = yield* loadActiveSkus(summary.tenantId, productId)
    const categoryPath = summary.categoryId === null ? [] : yield* loadCategoryPath(summary.categoryId)
    const reviews = yield* loadProductReviews(summary.tenantId, productId, safePage, safePageSize)
    return { ...summary, skus, categoryPath, reviews }
  })

const slotRowSchema = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  title: Schema.String,
  sort: Schema.Number
})

const slotItemRowSchema = Schema.Struct({
  slot_id: Schema.String,
  product_id: Schema.String
})

export const loadRecommendationSlots = (): Effect.Effect<ReadonlyArray<StorefrontRecommendationSlot>, AppError> =>
  Effect.gen(function*() {
    const slotRows = yield* withSql((sql) =>
      sql.unsafe<Record<string, unknown>>(
        `SELECT id, key, title, sort::int AS sort
         FROM recommendation_slots
         WHERE active = true
         ORDER BY sort ASC, id ASC`
      )
    )
    const slots = slotRows.map((row) => Schema.decodeUnknownSync(slotRowSchema)(row))
    if (slots.length === 0) return []
    const activeSlotIds = new Set(slots.map((slot) => slot.id))

    const itemRows = yield* withSql((sql) =>
      sql.unsafe<Record<string, unknown>>(
        `SELECT slot_id, product_id
         FROM recommendation_items
         ORDER BY slot_id ASC, sort ASC, product_id ASC`
      )
    )
    const items = itemRows
      .map((row) => Schema.decodeUnknownSync(slotItemRowSchema)(row))
      .filter((item) => activeSlotIds.has(item.slot_id))

    const productIds = [...new Set(items.map((item) => item.product_id))]
    const summaries = yield* loadVisibleProductSummariesByIds(productIds)

    const result: Array<StorefrontRecommendationSlot> = []
    for (const slot of slots) {
      const products: Array<StorefrontProductSummary> = []
      for (const item of items) {
        if (item.slot_id !== slot.id) continue
        const summary = summaries.get(item.product_id)
        if (summary !== undefined) products.push(summary)
      }
      if (products.length > 0) {
        result.push({ key: slot.key, title: slot.title, sort: slot.sort, products })
      }
    }
    return result
  })

export const loadActivityList = (nowMs: number): Effect.Effect<StorefrontActivityList, AppError> =>
  Effect.map(loadActivitySections(nowMs), (sections) => ({ sections }))

export const loadActivityDetail = (
  id: string,
  nowMs: number
): Effect.Effect<StorefrontActivityDetail, AppError> =>
  Effect.gen(function*() {
    const section = yield* loadActivitySection(id, nowMs)
    if (section === undefined) {
      return yield* new NotFoundError({ resource: "activity", id })
    }
    const itemRows = yield* withSql((sql) =>
      sql.unsafe<{ readonly product_id: string }>(
        `SELECT product_id
         FROM activity_section_products
         WHERE section_id = $1
         ORDER BY sort ASC, product_id ASC`,
        [id]
      )
    )
    const productIds = itemRows.map((row) => row.product_id)
    const summaries = yield* loadVisibleProductSummariesByIds(productIds)
    const products = productIds.map((productId) => summaries.get(productId)).filter(isDefined)
    return { section, products }
  })

const shopSummaryRowSchema = Schema.Struct({
  tenant_id: Schema.String,
  slug: Schema.String,
  name: Schema.String,
  display_name: Schema.String,
  logo_url: Schema.NullOr(Schema.String),
  announcement: Schema.NullOr(Schema.String),
  product_count: Schema.Number
})

const decodeShopSummaryRow = (row: unknown): StorefrontShopSummary => {
  const decoded = Schema.decodeUnknownSync(shopSummaryRowSchema)(row)
  return {
    tenantId: decoded.tenant_id,
    slug: decoded.slug,
    name: decoded.name,
    displayName: decoded.display_name,
    logoUrl: decoded.logo_url,
    announcement: decoded.announcement,
    productCount: decoded.product_count
  }
}

const SHOP_SUMMARY_SELECT = `
  SELECT
    t.id AS tenant_id,
    t.slug,
    t.name,
    COALESCE(sp.display_name, t.name) AS display_name,
    sp.logo_url,
    sp.announcement,
    (
      SELECT COUNT(*)::int
      FROM products p
      WHERE p.tenant_id = t.id
        AND p.status = 'approved'
        AND EXISTS (
          SELECT 1 FROM skus s
          WHERE s.tenant_id = p.tenant_id AND s.product_id = p.id AND s.status = 'active'
        )
    ) AS product_count
  FROM tenants t
  LEFT JOIN shop_profiles sp ON sp.tenant_id = t.id
`

export const loadShopList = (): Effect.Effect<StorefrontShopList, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `${SHOP_SUMMARY_SELECT}
         WHERE t.kind = 'merchant' AND t.status = 'active'
         ORDER BY t.slug ASC, t.id ASC`
      )
      .pipe(Effect.map((rows) => ({ shops: rows.map(decodeShopSummaryRow) })))
  )

export const loadShopDetail = (slug: string): Effect.Effect<StorefrontShopDetail, AppError> =>
  Effect.gen(function*() {
    const shopRows = yield* withSql((sql) =>
      sql.unsafe<Record<string, unknown>>(
        `${SHOP_SUMMARY_SELECT}
         WHERE t.kind = 'merchant' AND t.status = 'active' AND t.slug = $1
         LIMIT 1`,
        [slug]
      )
    )
    const shopRow = shopRows[0]
    if (shopRow === undefined) {
      return yield* new NotFoundError({ resource: "shop", id: slug })
    }
    const shop = decodeShopSummaryRow(shopRow)
    const productRows = yield* withSql((sql) =>
      sql.unsafe<Record<string, unknown>>(
        `WITH ${PUBLIC_PRODUCTS_CTE}
         SELECT * FROM public_products
         WHERE tenant_id = $1
         ORDER BY created_at_ms DESC, id ASC`,
        [shop.tenantId]
      )
    )
    return { shop, products: productRows.map(decodeProductSummaryRow) }
  })

export const loadStorefrontHome = (nowMs: number): Effect.Effect<StorefrontHome, AppError> =>
  Effect.gen(function*() {
    const banners = yield* loadBanners(nowMs)
    const categories = yield* loadCategories()
    const recommendations = yield* loadRecommendationSlots()
    const activities = yield* loadActivitySections(nowMs)
    return { banners, categories, recommendations, activities }
  })
