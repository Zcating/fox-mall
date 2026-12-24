import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowRight, Package } from "lucide-react"
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  expectData,
  messageOfError,
  type StorefrontShop
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { ShopHeader } from "@/components"

const ShopCard = ({ shop }: { readonly shop: StorefrontShop }) => (
  <Link
    to="/shops/$slug"
    params={{ slug: shop.slug }}
    data-testid="shop-card"
    className="group relative flex flex-col gap-4 overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-xs transition-all duration-200 outline-none hover:-translate-y-0.5 hover:border-[#3B82F6]/35 hover:shadow-[0_20px_44px_-28px_rgba(15,23,42,0.45)] focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    <span
      aria-hidden="true"
      className="pointer-events-none absolute -right-14 -top-14 size-36 rounded-full bg-[#3B82F6]/8 blur-2xl transition-colors duration-300 group-hover:bg-[#3B82F6]/14"
    />
    <div className="relative">
      <ShopHeader shop={shop} />
    </div>
    <div className="relative mt-auto flex items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <Package className="size-3.5" strokeWidth={1.7} />
        {`在售商品 ${shop.productCount} 件`}
      </span>
      <span className="inline-flex items-center gap-1 font-medium text-foreground transition-colors group-hover:text-[#1D4ED8]">
        进入店铺
        <ArrowRight
          className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
          strokeWidth={1.8}
        />
      </span>
    </div>
  </Link>
)

export const ShopsPage = () => {
  const shopsQuery = useQuery({
    queryKey: ["storefront", "shops"],
    queryFn: async () => expectData(await api.GET("/storefront/shops")).shops
  })
  const shops = shopsQuery.data ?? []

  return (
    <div data-testid="shops-page" className="flex flex-col gap-6">
      <PageHeader
        title="全部店铺"
        description="逛逛平台上的每一家好店，发现各自的精选好物。"
        className="mb-0"
      />
      {shopsQuery.isPending ? (
        <LoadingState label="正在加载店铺…" className="py-20" />
      ) : shopsQuery.isError ? (
        <ErrorState message={messageOfError(shopsQuery.error)} onRetry={() => void shopsQuery.refetch()} />
      ) : shops.length === 0 ? (
        <EmptyState title="暂无店铺" description="还没有商户开设店铺，稍后再来看看吧。" />
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{`共 ${shops.length} 家店铺`}</p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shops.map((shop) => (
              <ShopCard key={shop.slug} shop={shop} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
