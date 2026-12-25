import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Heart,
  HeartHandshake,
  Loader2,
  Package,
  ShieldCheck,
  ShoppingCart,
  Store,
  Truck
} from "lucide-react"
import {
  Alert,
  ApiRequestError,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  cn,
  expectData,
  formatCents,
  formatDateTime,
  messageOfError,
  useSession,
  type StorefrontReview,
  type StorefrontSku
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import {
  Price,
  ProductGroupBuys,
  ProductImage,
  PromoBadgeBar,
  Rating,
  ShopHeader,
  Stepper
} from "@/components"

const REVIEW_PAGE_SIZE = 5

interface Feedback {
  readonly tone: "success" | "error"
  readonly message: string
}

const initialOf = (text: string): string => {
  const trimmed = text.trim()
  if (trimmed.length === 0) return "客"
  return Array.from(trimmed)[0] ?? "客"
}

const ReviewItem = ({ review }: { readonly review: StorefrontReview }) => {
  const author = review.authorName.trim().length > 0 ? review.authorName.trim() : "匿名用户"
  const createdAt = typeof review.createdAtMs === "number" ? review.createdAtMs : Number.NaN
  return (
    <li className="flex flex-col gap-2.5 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-[#3B82F6]/15 to-[#0E9F9B]/18 text-xs font-semibold text-[#1E3A5F]"
          >
            {initialOf(author)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{author}</p>
            <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">{formatDateTime(createdAt)}</p>
          </div>
        </div>
        <Rating average={review.rating} size="sm" />
      </div>
      <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/85">{review.content}</p>
    </li>
  )
}

export const ProductDetailPage = ({ productId }: { readonly productId: string }) => {
  const { session } = useSession()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const signedIn = session !== undefined

  const [selectedSkuId, setSelectedSkuId] = useState<string | undefined>(undefined)
  const [qty, setQty] = useState(1)
  const [reviewState, setReviewState] = useState<{ readonly productId: string; readonly page: number }>(() => ({
    productId,
    page: 1
  }))
  const [cartFeedback, setCartFeedback] = useState<Feedback | undefined>(undefined)
  const [favoriteFeedback, setFavoriteFeedback] = useState<Feedback | undefined>(undefined)

  const reviewPage = reviewState.productId === productId ? reviewState.page : 1

  useEffect(() => {
    setSelectedSkuId(undefined)
    setQty(1)
    setCartFeedback(undefined)
    setFavoriteFeedback(undefined)
  }, [productId])

  const detailQuery = useQuery({
    queryKey: ["storefront", "product", productId, reviewPage],
    queryFn: async () =>
      expectData(
        await api.GET("/storefront/products/{id}", {
          params: {
            path: { id: productId },
            query: { page: String(reviewPage), pageSize: String(REVIEW_PAGE_SIZE) }
          }
        })
      ),
    placeholderData: (previous) => (previous !== undefined && previous.id === productId ? previous : undefined)
  })

  const favoritesQuery = useQuery({
    queryKey: ["storefront", "favorites"],
    queryFn: async () => expectData(await api.GET("/storefront/favorites")).favorites,
    enabled: signedIn
  })

  const addToCartMutation = useMutation({
    mutationFn: async (input: { readonly skuId: string; readonly qty: number }) =>
      expectData(await api.POST("/storefront/cart/items", { body: input }))
  })

  const favoriteMutation = useMutation({
    mutationFn: async (input: { readonly nextFavorited: boolean }) => {
      if (input.nextFavorited) {
        return expectData(await api.POST("/storefront/favorites", { body: { productId } }))
      }
      return expectData(
        await api.DELETE("/storefront/favorites/{productId}", { params: { path: { productId } } })
      )
    },
    onSuccess: (_data, input) => {
      void queryClient.invalidateQueries({ queryKey: ["storefront", "favorites"] })
      setFavoriteFeedback({
        tone: "success",
        message: input.nextFavorited ? "已加入收藏，可随时在「收藏」中查看。" : "已取消收藏。"
      })
    },
    onError: (error) => {
      setFavoriteFeedback({ tone: "error", message: messageOfError(error) })
    }
  })

  const product = detailQuery.data
  const favorites = favoritesQuery.data ?? []
  const favorited = signedIn && favorites.some((favorite) => favorite.id === productId)
  const favoritesBusy = signedIn && (favoritesQuery.isPending || favoritesQuery.isFetching)

  const defaultSkuId = product?.skus.find((sku) => sku.available > 0)?.id ?? product?.skus[0]?.id
  const selectedSku = product?.skus.find((sku) => sku.id === selectedSkuId) ?? product?.skus.find((sku) => sku.id === defaultSkuId)
  const maxQty = selectedSku !== undefined && selectedSku.available > 0 ? selectedSku.available : 1
  const effectiveQty = Math.min(Math.max(qty, 1), maxQty)
  const purchasable = selectedSku !== undefined && selectedSku.available > 0

  if (detailQuery.isPending) {
    return (
      <div data-testid="product-detail-page" className="flex flex-col gap-6">
        <LoadingState label="正在加载商品详情…" className="py-28" />
      </div>
    )
  }

  if (detailQuery.isError || product === undefined) {
    const notFound = detailQuery.error instanceof ApiRequestError && detailQuery.error.status === 404
    return (
      <div data-testid="product-detail-page" className="flex flex-col items-center gap-4 py-6">
        <ErrorState
          className="w-full"
          message={notFound ? "商品不存在或已下架，去看看其他好物吧。" : messageOfError(detailQuery.error)}
          onRetry={notFound ? undefined : () => void detailQuery.refetch()}
        />
        <Button asChild variant="outline" className="rounded-full">
          <Link to="/products">返回全部商品</Link>
        </Button>
      </div>
    )
  }

  const reviews = product.reviews
  const reviewTotalPages = Math.max(1, Math.ceil(reviews.total / Math.max(1, reviews.pageSize)))
  const inStock = product.totalAvailable > 0 && product.inStock
  const stockLabel = inStock ? `可售 ${product.totalAvailable} 件` : "暂时缺货"

  const handleSelectSku = (sku: StorefrontSku): void => {
    if (sku.available <= 0) return
    setSelectedSkuId(sku.id)
    setQty(1)
    setCartFeedback(undefined)
  }

  const handleAddToCart = (): void => {
    if (!signedIn) {
      void navigate({ to: "/login" })
      return
    }
    if (addToCartMutation.isPending || selectedSku === undefined || selectedSku.available <= 0) return
    setCartFeedback(undefined)
    const sku = selectedSku
    const count = effectiveQty
    addToCartMutation.mutate(
      { skuId: sku.id, qty: count },
      {
        onSuccess: (cart) => {
          void queryClient.invalidateQueries({ queryKey: ["storefront", "cart"] })
          setCartFeedback({
            tone: "success",
            message: `已加入购物车：${sku.name} × ${count}，购物车共 ${cart.totalItems} 件商品。`
          })
        },
        onError: (error) => {
          setCartFeedback({ tone: "error", message: messageOfError(error) })
        }
      }
    )
  }

  const handleToggleFavorite = (): void => {
    if (!signedIn) {
      void navigate({ to: "/login" })
      return
    }
    if (favoriteMutation.isPending || favoritesBusy) return
    setFavoriteFeedback(undefined)
    favoriteMutation.mutate({ nextFavorited: !favorited })
  }

  const goToReviewPage = (next: number): void => {
    const clamped = Math.min(Math.max(1, next), reviewTotalPages)
    setReviewState({ productId, page: clamped })
  }

  return (
    <div data-testid="product-detail-page" className="flex flex-col gap-8">
      <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Link to="/" className="transition-colors hover:text-foreground">
          首页
        </Link>
        {product.categoryPath.map((crumb) => (
          <span key={crumb.id} className="flex items-center gap-1.5">
            <ChevronRight className="size-3.5 text-muted-foreground/60" strokeWidth={1.8} />
            <Link
              to="/products"
              search={{ category: crumb.slug }}
              className="transition-colors hover:text-foreground"
            >
              {crumb.name}
            </Link>
          </span>
        ))}
        <ChevronRight className="size-3.5 text-muted-foreground/60" strokeWidth={1.8} />
        <span aria-current="page" className="max-w-56 truncate font-medium text-foreground sm:max-w-xs">
          {product.title}
        </span>
      </nav>

      <PromoBadgeBar />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,1fr)] lg:gap-10">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-[0_30px_70px_-48px_rgba(15,23,42,0.5)]">
            <ProductImage title={product.title} className="aspect-[4/3] w-full lg:aspect-[5/4]" />
            <div className="grid grid-cols-3 divide-x divide-border/70 border-t border-border/70 text-[11px] text-muted-foreground sm:text-xs">
              <span className="flex items-center justify-center gap-1.5 px-2 py-3">
                <ShieldCheck className="size-4 shrink-0 text-[#0E9F9B]" strokeWidth={1.7} />
                正品保障
              </span>
              <span className="flex items-center justify-center gap-1.5 px-2 py-3">
                <Truck className="size-4 shrink-0 text-[#0E9F9B]" strokeWidth={1.7} />
                多店直发
              </span>
              <span className="flex items-center justify-center gap-1.5 px-2 py-3">
                <HeartHandshake className="size-4 shrink-0 text-[#0E9F9B]" strokeWidth={1.7} />
                售后无忧
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {product.category === null ? null : (
                <Link
                  to="/products"
                  search={{ category: product.category.slug }}
                  className="inline-flex items-center rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-[#3B82F6]/35 hover:text-foreground"
                >
                  {product.category.name}
                </Link>
              )}
              {inStock ? (
                <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700">
                  现货在售
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-foreground/85 px-2.5 py-1 text-xs font-medium text-background">
                  暂时缺货
                </span>
              )}
            </div>
            <h1
              data-testid="product-detail-title"
              className="text-2xl font-semibold leading-tight tracking-[-0.02em] text-foreground sm:text-[28px]"
            >
              {product.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
              <Rating average={product.rating.average} count={product.rating.count} size="md" />
              <span aria-hidden="true" className="h-3 w-px bg-border" />
              <span className="tabular-nums">已售 {product.salesCount} 件</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-[linear-gradient(120deg,rgba(59,130,246,0.07)_0%,rgba(14,159,155,0.08)_100%)] px-4 py-3.5 sm:px-5">
            <span data-testid="product-detail-price" className="flex items-baseline">
              <Price
                cents={product.priceMinCents}
                maxCents={product.priceMaxCents}
                currency={product.currency}
                size="lg"
              />
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full bg-white/75 px-3 py-1 text-xs font-medium",
                inStock ? "text-emerald-700" : "text-destructive"
              )}
            >
              <Package className="size-3.5" strokeWidth={1.8} />
              {stockLabel}
            </span>
          </div>

          {product.description.trim().length > 0 ? (
            <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
              {product.description}
            </p>
          ) : null}

          <ProductGroupBuys productId={product.id} />

          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">选择规格</span>
              {selectedSku === undefined ? null : (
                <span className="truncate text-xs text-muted-foreground">{`已选：${selectedSku.name}`}</span>
              )}
            </div>
            {product.skus.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border px-3.5 py-3 text-xs text-muted-foreground">
                该商品暂无可选规格，暂时无法加入购物车。
              </p>
            ) : (
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="商品规格">
                {product.skus.map((sku) => {
                  const selected = selectedSku !== undefined && sku.id === selectedSku.id
                  const soldOutSku = sku.available <= 0
                  return (
                    <button
                      key={sku.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={soldOutSku}
                      data-testid="product-sku-option"
                      data-sku-id={sku.id}
                      onClick={() => handleSelectSku(sku)}
                      className={cn(
                        "flex min-w-28 flex-col items-start gap-1 rounded-xl border px-3.5 py-2.5 text-left transition-all duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:border-dashed disabled:bg-muted/40 disabled:opacity-65",
                        selected
                          ? "border-[#2563EB] bg-[#3B82F6]/8 shadow-[0_0_0_3px_rgba(59,130,246,0.14)]"
                          : "border-border bg-background hover:border-[#3B82F6]/45 hover:bg-muted/40"
                      )}
                    >
                      <span
                        className={cn(
                          "text-sm font-medium",
                          selected ? "text-[#1D4ED8]" : "text-foreground"
                        )}
                      >
                        {sku.name}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums text-muted-foreground">
                        <span className="font-semibold text-foreground/80">
                          {formatCents(sku.priceCents, sku.currency)}
                        </span>
                        <span>{`可用 ${sku.available}`}</span>
                        {soldOutSku ? (
                          <span className="rounded bg-foreground/8 px-1 text-[10px] leading-4 text-muted-foreground">
                            缺货
                          </span>
                        ) : null}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-4 shadow-xs sm:p-5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium text-foreground">购买数量</span>
              <Stepper
                value={effectiveQty}
                min={1}
                max={maxQty}
                onChange={setQty}
                disabled={!purchasable || addToCartMutation.isPending}
              />
              <span className="text-xs text-muted-foreground">
                {purchasable ? `单次最多购买 ${maxQty} 件` : "该商品暂时缺货"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                size="lg"
                data-testid="product-add-to-cart"
                disabled={addToCartMutation.isPending || !purchasable}
                onClick={handleAddToCart}
                className="h-11 min-w-44 flex-1 rounded-full bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] px-6 text-[15px] text-white shadow-[0_14px_28px_-14px_rgba(59,130,246,0.85)] hover:opacity-90 sm:flex-none"
              >
                {addToCartMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.8} />
                    加入中…
                  </>
                ) : (
                  <>
                    <ShoppingCart className="size-4" strokeWidth={1.8} />
                    {purchasable ? "加入购物车" : "暂时缺货"}
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                data-testid="product-favorite-toggle"
                aria-pressed={favorited}
                disabled={favoriteMutation.isPending || favoritesBusy}
                onClick={handleToggleFavorite}
                className={cn(
                  "h-11 rounded-full px-5 transition-colors",
                  favorited &&
                    "border-rose-200 bg-rose-50 text-rose-600 hover:border-rose-300 hover:bg-rose-100 hover:text-rose-700"
                )}
              >
                <Heart className={cn("size-4", favorited && "fill-current")} strokeWidth={1.8} />
                {favorited ? "已收藏" : "收藏"}
              </Button>
            </div>
            {cartFeedback === undefined ? null : (
              <Alert tone={cartFeedback.tone} data-testid="product-add-feedback">
                <span>{cartFeedback.message}</span>
                {cartFeedback.tone === "success" ? (
                  <Link to="/cart" className="ml-auto shrink-0 font-medium underline underline-offset-4">
                    去购物车结算
                  </Link>
                ) : null}
              </Alert>
            )}
            {favoriteFeedback === undefined ? null : (
              <Alert tone={favoriteFeedback.tone} data-testid="product-favorite-feedback">
                {favoriteFeedback.message}
              </Alert>
            )}
          </div>

          <div className="rounded-2xl border border-border bg-card p-4 shadow-xs sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">店铺信息</h2>
              <Link
                to="/shops"
                className="text-xs text-muted-foreground transition-colors hover:text-foreground"
              >
                全部店铺
              </Link>
            </div>
            <div className="mt-3.5">
              <ShopHeader shop={product.shop} compact />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
              <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <Store className="size-3.5 shrink-0" strokeWidth={1.7} />
                入驻商户直供，品质与售后由店铺保障
              </p>
              <Button asChild variant="outline" size="sm" className="shrink-0 rounded-full">
                <Link to="/shops/$slug" params={{ slug: product.shop.slug }}>
                  进入店铺
                  <ArrowRight className="size-3.5" strokeWidth={1.8} />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </div>

      <section
        data-testid="product-reviews"
        className={cn(
          "flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-xs transition-opacity duration-200 sm:p-6",
          detailQuery.isPlaceholderData && "opacity-70"
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2 className="text-lg font-semibold tracking-[-0.01em] text-foreground">商品评价</h2>
            <Rating average={product.rating.average} count={product.rating.count} size="md" />
          </div>
        </div>

        {reviews.items.length === 0 ? (
          <EmptyState
            title="暂无评价"
            description="购买并完成订单后，就可以在这里留下你的真实使用感受。"
          />
        ) : (
          <ul className="flex flex-col divide-y divide-border/70">
            {reviews.items.map((review) => (
              <ReviewItem key={review.id} review={review} />
            ))}
          </ul>
        )}

        {reviews.total > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
            <span className="text-xs tabular-nums text-muted-foreground">
              {`共 ${reviews.total} 条评价 · 第 ${reviews.page} / ${reviewTotalPages} 页`}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-full px-4"
                disabled={reviews.page <= 1}
                onClick={() => goToReviewPage(reviews.page - 1)}
                data-testid="product-reviews-prev"
              >
                <ChevronLeft className="size-4" strokeWidth={1.8} />
                上一页
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-full px-4"
                disabled={reviews.page >= reviewTotalPages}
                onClick={() => goToReviewPage(reviews.page + 1)}
                data-testid="product-reviews-next"
              >
                下一页
                <ChevronRight className="size-4" strokeWidth={1.8} />
              </Button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
