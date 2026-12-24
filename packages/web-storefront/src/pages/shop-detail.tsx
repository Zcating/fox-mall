import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ChevronRight, Package, Store } from "lucide-react"
import {
  ApiRequestError,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  expectData,
  messageOfError,
  type StorefrontShopDetail
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { ProductCard, Section, ShopHeader } from "@/components"

const ShopDetailContent = ({ data }: { readonly data: StorefrontShopDetail }) => {
  const { shop, products } = data
  return (
    <div data-testid="shop-detail-page" className="flex flex-col gap-6">
      <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Link to="/" className="transition-colors hover:text-foreground">
          首页
        </Link>
        <ChevronRight className="size-3.5 text-muted-foreground/60" strokeWidth={1.8} />
        <Link to="/shops" className="transition-colors hover:text-foreground">
          店铺
        </Link>
        <ChevronRight className="size-3.5 text-muted-foreground/60" strokeWidth={1.8} />
        <span aria-current="page" className="font-medium text-foreground">
          {shop.displayName}
        </span>
      </nav>

      <section className="relative overflow-hidden rounded-3xl border border-border bg-card p-5 shadow-xs sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-[linear-gradient(110deg,rgba(59,130,246,0.10)_0%,rgba(14,159,155,0.10)_100%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-[#0E9F9B]/12 blur-3xl"
        />
        <div className="relative flex flex-col gap-5">
          <ShopHeader shop={shop} />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border/70 pt-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Package className="size-3.5" strokeWidth={1.7} />
              {`在售商品 ${shop.productCount} 件`}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Store className="size-3.5" strokeWidth={1.7} />
              {`店铺标识 ${shop.slug}`}
            </span>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="ml-auto rounded-full text-muted-foreground hover:text-foreground"
            >
              <Link to="/shops">返回全部店铺</Link>
            </Button>
          </div>
        </div>
      </section>

      <Section title="本店商品" description={`共 ${products.length} 件在售商品`}>
        <div data-testid="shop-products">
          {products.length === 0 ? (
            <EmptyState
              title="该店铺暂无在售商品"
              description="店铺正在上新，先去看看其他好店吧。"
              action={
                <Button asChild variant="outline" size="sm">
                  <Link to="/shops">浏览其他店铺</Link>
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </div>
      </Section>
    </div>
  )
}

export const ShopDetailPage = ({ slug }: { readonly slug: string }) => {
  const shopQuery = useQuery({
    queryKey: ["storefront", "shop", slug],
    queryFn: async () => expectData(await api.GET("/storefront/shops/{slug}", { params: { path: { slug } } }))
  })

  if (shopQuery.isPending) {
    return (
      <div data-testid="shop-detail-page" className="flex flex-col gap-6">
        <LoadingState label="正在加载店铺…" className="py-28" />
      </div>
    )
  }

  if (shopQuery.isError || shopQuery.data === undefined) {
    const notFound = shopQuery.error instanceof ApiRequestError && shopQuery.error.status === 404
    return (
      <div data-testid="shop-detail-page" className="flex flex-col items-center gap-4 py-6">
        <ErrorState
          className="w-full"
          message={notFound ? "店铺不存在或已暂停营业，去看看其他好店吧。" : messageOfError(shopQuery.error)}
          onRetry={notFound ? undefined : () => void shopQuery.refetch()}
        />
        <Button asChild variant="outline" className="rounded-full">
          <Link to="/shops">返回全部店铺</Link>
        </Button>
      </div>
    )
  }

  return <ShopDetailContent data={shopQuery.data} />
}
