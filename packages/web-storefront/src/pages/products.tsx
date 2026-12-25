import { useEffect, useState, type FormEvent } from "react"
import { useQuery } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, RotateCcw, Search, SlidersHorizontal } from "lucide-react"
import {
  Alert,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  Select,
  bytesToCents,
  cn,
  expectData,
  messageOfError,
  type StorefrontCategory
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { ProductCard, PromoBadgeBar } from "@/components"
import { PRODUCT_SORT_OPTIONS, type ProductListSearch } from "@/lib/search"

export interface ProductsPageProps {
  readonly search: ProductListSearch
  readonly onSearchChange: (search: ProductListSearch) => void
}

const PAGE_SIZE = 12
const FILTER_KEYS = ["category", "q", "sort", "minPrice", "maxPrice"] as const
type FilterKey = (typeof FILTER_KEYS)[number]
type FilterPatch = Readonly<Partial<Record<FilterKey, string>>>

const buildSearch = (base: ProductListSearch, patch: FilterPatch, resetPage: boolean): ProductListSearch => {
  const next: ProductListSearch = {
    ...(base.category === undefined ? {} : { category: base.category }),
    ...(base.q === undefined ? {} : { q: base.q }),
    ...(base.sort === undefined ? {} : { sort: base.sort }),
    ...(base.minPrice === undefined ? {} : { minPrice: base.minPrice }),
    ...(base.maxPrice === undefined ? {} : { maxPrice: base.maxPrice }),
    ...(resetPage || base.page === undefined ? {} : { page: base.page })
  }
  for (const key of FILTER_KEYS) {
    const raw = patch[key]
    if (raw === undefined) continue
    const value = raw.trim()
    if (value.length === 0) {
      delete next[key]
    } else {
      next[key] = value
    }
  }
  return next
}

const centsToYuanText = (centsText: string | undefined): string => {
  if (centsText === undefined || centsText.trim() === "") return ""
  const cents = Number(centsText)
  if (!Number.isFinite(cents)) return ""
  return (cents / 100).toFixed(2).replace(/\.?0+$/, "")
}

const resolveCategory = (
  categories: ReadonlyArray<StorefrontCategory>,
  category: string | undefined
): { readonly value: string; readonly known: boolean } => {
  if (category === undefined) return { value: "", known: true }
  for (const parent of categories) {
    if (parent.slug === category || parent.id === category) return { value: parent.slug, known: true }
    for (const child of parent.children) {
      if (child.slug === category || child.id === category) return { value: child.slug, known: true }
    }
  }
  return { value: category, known: false }
}

export const ProductsPage = ({ search, onSearchChange }: ProductsPageProps) => {
  const [keyword, setKeyword] = useState(() => search.q ?? "")
  const [minPriceText, setMinPriceText] = useState(() => centsToYuanText(search.minPrice))
  const [maxPriceText, setMaxPriceText] = useState(() => centsToYuanText(search.maxPrice))
  const [priceError, setPriceError] = useState<string | undefined>(undefined)

  useEffect(() => {
    setKeyword(search.q ?? "")
  }, [search.q])

  useEffect(() => {
    setMinPriceText(centsToYuanText(search.minPrice))
  }, [search.minPrice])

  useEffect(() => {
    setMaxPriceText(centsToYuanText(search.maxPrice))
  }, [search.maxPrice])

  const categoriesQuery = useQuery({
    queryKey: ["storefront", "categories"],
    queryFn: async () => expectData(await api.GET("/storefront/categories")).categories
  })
  const categories = categoriesQuery.data ?? []

  const requestedPage = search.page ?? 1
  const queryParams = {
    page: String(requestedPage),
    pageSize: String(PAGE_SIZE),
    ...(search.category === undefined ? {} : { category: search.category }),
    ...(search.q === undefined ? {} : { q: search.q }),
    ...(search.sort === undefined ? {} : { sort: search.sort }),
    ...(search.minPrice === undefined ? {} : { minPrice: search.minPrice }),
    ...(search.maxPrice === undefined ? {} : { maxPrice: search.maxPrice })
  }

  const productsQuery = useQuery({
    queryKey: [
      "storefront",
      "products",
      search.category ?? "",
      search.q ?? "",
      search.sort ?? "",
      search.minPrice ?? "",
      search.maxPrice ?? "",
      requestedPage
    ],
    queryFn: async () => expectData(await api.GET("/storefront/products", { params: { query: queryParams } })),
    placeholderData: (previous) => previous
  })

  const data = productsQuery.data
  const items = data?.items ?? []
  const totalPages = data === undefined ? 1 : Math.max(1, Math.ceil(data.total / Math.max(1, data.pageSize)))
  const responsePage = data?.page ?? requestedPage
  const canGoPrev = requestedPage > 1
  const canGoNext = requestedPage < totalPages

  const categoryState = resolveCategory(categories, search.category)
  const sortValue = search.sort ?? ""
  const sortKnown = PRODUCT_SORT_OPTIONS.some((option) => option.value === sortValue)

  const changeFilters = (patch: FilterPatch): void => {
    onSearchChange(buildSearch(search, patch, true))
  }

  const goToPage = (page: number): void => {
    const next = buildSearch(search, {}, false)
    if (page <= 1) {
      delete next.page
    } else {
      next.page = page
    }
    onSearchChange(next)
  }

  const applyInputs = (): void => {
    const minText = minPriceText.trim()
    const maxText = maxPriceText.trim()
    const minCents = minText === "" ? undefined : bytesToCents(minText)
    const maxCents = maxText === "" ? undefined : bytesToCents(maxText)
    if ((minText !== "" && minCents === undefined) || (maxText !== "" && maxCents === undefined)) {
      setPriceError("请输入有效的价格（元，最多两位小数），例如 10 或 99.90。")
      return
    }
    if (minCents !== undefined && maxCents !== undefined && minCents > maxCents) {
      setPriceError("最低价不能高于最高价，请调整价格区间。")
      return
    }
    setPriceError(undefined)
    changeFilters({
      q: keyword,
      minPrice: minCents === undefined ? "" : String(minCents),
      maxPrice: maxCents === undefined ? "" : String(maxCents)
    })
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    applyInputs()
  }

  const handleReset = (): void => {
    setKeyword("")
    setMinPriceText("")
    setMaxPriceText("")
    setPriceError(undefined)
    onSearchChange({})
  }

  const clearPriceError = (): void => {
    if (priceError !== undefined) setPriceError(undefined)
  }

  return (
    <div data-testid="products-page" className="flex flex-col gap-6">
      <PageHeader
        title="全部商品"
        description="逛遍多店好物，按关键词、分类、价格与排序快速筛选。"
        className="mb-0"
      />

      <PromoBadgeBar />

      <form
        onSubmit={handleSubmit}
        noValidate
        data-testid="products-filters"
        className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-xs sm:p-5"
      >
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.8}
            />
            <Input
              type="search"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索商品名称或描述…"
              aria-label="搜索商品"
              data-testid="products-search-input"
              className="h-10 pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              data-testid="products-search-submit"
              className="h-10 shrink-0 rounded-full bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] px-5 text-white shadow-[0_10px_22px_-14px_rgba(59,130,246,0.9)] hover:opacity-90"
            >
              <Search className="size-4" strokeWidth={1.9} />
              搜索
            </Button>
            <Select
              value={sortValue}
              onChange={(event) => changeFilters({ sort: event.target.value })}
              aria-label="排序方式"
              data-testid="products-sort-select"
              className="h-10 w-full sm:w-44"
            >
              {sortKnown ? null : <option value={sortValue}>{sortValue}</option>}
              {PRODUCT_SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-border/70 pt-4 lg:flex-row lg:flex-wrap lg:items-center">
          <Select
            value={categoryState.value}
            onChange={(event) => changeFilters({ category: event.target.value })}
            aria-label="商品分类"
            data-testid="products-category-select"
            className="h-10 lg:w-60"
          >
            <option value="">全部分类</option>
            {categoryState.known ? null : (
              <option value={categoryState.value}>{`${categoryState.value}（当前筛选）`}</option>
            )}
            {categories.map((parent) => (
              <optgroup key={parent.id} label={parent.name}>
                <option value={parent.slug}>{`${parent.name}（全部）`}</option>
                {parent.children.map((child) => (
                  <option key={child.id} value={child.slug}>
                    {`${parent.name} / ${child.name}`}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>

          <div className="flex items-center gap-2">
            <Input
              inputMode="decimal"
              value={minPriceText}
              onChange={(event) => {
                setMinPriceText(event.target.value)
                clearPriceError()
              }}
              placeholder="最低价（元）"
              aria-label="最低价（元）"
              data-testid="products-min-price-input"
              className="h-10 w-full min-w-0 sm:w-36"
            />
            <span aria-hidden="true" className="shrink-0 text-sm text-muted-foreground">
              -
            </span>
            <Input
              inputMode="decimal"
              value={maxPriceText}
              onChange={(event) => {
                setMaxPriceText(event.target.value)
                clearPriceError()
              }}
              placeholder="最高价（元）"
              aria-label="最高价（元）"
              data-testid="products-max-price-input"
              className="h-10 w-full min-w-0 sm:w-36"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
            <Button
              type="button"
              variant="outline"
              onClick={applyInputs}
              data-testid="products-apply-filters"
              className="h-10 rounded-full px-4"
            >
              <SlidersHorizontal className="size-4" strokeWidth={1.8} />
              应用筛选
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={handleReset}
              data-testid="products-reset-filters"
              className="h-10 rounded-full px-4 text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="size-4" strokeWidth={1.8} />
              重置
            </Button>
          </div>
        </div>

        {priceError === undefined ? null : (
          <Alert tone="error" data-testid="products-price-error">
            {priceError}
          </Alert>
        )}
      </form>

      {productsQuery.isPending ? (
        <LoadingState label="正在加载商品…" className="py-20" />
      ) : productsQuery.isError ? (
        <ErrorState
          message={messageOfError(productsQuery.error)}
          onRetry={() => void productsQuery.refetch()}
        />
      ) : data === undefined ? null : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground" data-testid="products-summary">
              {`共 ${data.total} 件商品 · 第 ${responsePage} / ${totalPages} 页`}
            </p>
            {productsQuery.isFetching ? (
              <span className="text-xs text-muted-foreground">正在更新…</span>
            ) : null}
          </div>

          {items.length === 0 ? (
            <EmptyState
              title="没有找到符合条件的商品"
              description="试试调整关键词、分类或价格区间，或者清空筛选条件重新浏览。"
              action={
                <Button type="button" variant="outline" size="sm" onClick={handleReset}>
                  清空筛选条件
                </Button>
              }
            />
          ) : (
            <div
              data-testid="products-grid"
              className={cn(
                "grid grid-cols-2 gap-4 transition-opacity duration-200 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4",
                productsQuery.isPlaceholderData && "opacity-60"
              )}
            >
              {items.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}

          {data.total > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
              <p className="text-xs text-muted-foreground">{`第 ${responsePage} / ${totalPages} 页`}</p>
              <div className="ml-auto flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canGoPrev}
                  onClick={() => goToPage(Math.min(requestedPage - 1, totalPages))}
                  data-testid="products-page-prev"
                  className="h-9 rounded-full px-4"
                >
                  <ChevronLeft className="size-4" strokeWidth={1.8} />
                  上一页
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canGoNext}
                  onClick={() => goToPage(requestedPage + 1)}
                  data-testid="products-page-next"
                  className="h-9 rounded-full px-4"
                >
                  下一页
                  <ChevronRight className="size-4" strokeWidth={1.8} />
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
