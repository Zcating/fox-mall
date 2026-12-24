export type ProductListSearch = {
  category?: string
  q?: string
  sort?: string
  minPrice?: string
  maxPrice?: string
  page?: number
}

const asText = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

const asPage = (value: unknown): number | undefined => {
  const numeric = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN
  if (!Number.isFinite(numeric) || numeric < 1) return undefined
  return Math.floor(numeric)
}

export const parseProductListSearch = (search: Record<string, unknown>): ProductListSearch => {
  const category = asText(search["category"])
  const q = asText(search["q"])
  const sort = asText(search["sort"])
  const minPrice = asText(search["minPrice"])
  const maxPrice = asText(search["maxPrice"])
  const page = asPage(search["page"])
  return {
    ...(category === undefined ? {} : { category }),
    ...(q === undefined ? {} : { q }),
    ...(sort === undefined ? {} : { sort }),
    ...(minPrice === undefined ? {} : { minPrice }),
    ...(maxPrice === undefined ? {} : { maxPrice }),
    ...(page === undefined ? {} : { page })
  }
}

export const PRODUCT_SORT_OPTIONS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: "", label: "综合排序" },
  { value: "sales", label: "销量优先" },
  { value: "newest", label: "新品优先" },
  { value: "price_asc", label: "价格从低到高" },
  { value: "price_desc", label: "价格从高到低" }
]
