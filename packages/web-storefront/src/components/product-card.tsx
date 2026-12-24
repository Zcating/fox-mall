import { Link } from "@tanstack/react-router"
import { Store } from "lucide-react"
import { cn, type StorefrontProduct } from "@fox-mall/web-core"
import { Price, ProductImage, Rating } from "./primitives"

export interface ProductCardProps {
  readonly product: StorefrontProduct
  readonly className?: string | undefined
}

export const ProductCard = ({ product, className }: ProductCardProps) => {
  const soldOut = !product.inStock
  return (
    <Link
      to="/products/$productId"
      params={{ productId: product.id }}
      data-testid="product-card"
      data-product-id={product.id}
      className={cn(
        "group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-all duration-200 outline-none hover:-translate-y-0.5 hover:border-[#3B82F6]/35 hover:shadow-[0_20px_44px_-28px_rgba(15,23,42,0.45)] focus-visible:ring-3 focus-visible:ring-ring/50",
        className
      )}
    >
      <div className="relative aspect-[4/3] overflow-hidden">
        <ProductImage
          title={product.title}
          className={cn(
            "size-full transition-transform duration-500 ease-out group-hover:scale-[1.04]",
            soldOut && "opacity-75 saturate-50"
          )}
        />
        {soldOut ? (
          <span className="absolute left-3 top-3 rounded-full bg-foreground/85 px-2.5 py-1 text-[11px] font-medium text-background backdrop-blur-sm">
            已售罄
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3.5 sm:p-4">
        <h3 className="line-clamp-2 min-h-10 text-sm font-semibold leading-snug text-foreground">
          {product.title}
        </h3>
        <Price
          cents={product.priceMinCents}
          maxCents={product.priceMaxCents}
          currency={product.currency}
          size="md"
        />
        <Rating average={product.rating.average} count={product.rating.count} size="sm" />
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1">
            <Store className="size-3.5 shrink-0" strokeWidth={1.7} />
            <span className="truncate">{product.shop.displayName}</span>
          </span>
          <span className="shrink-0 tabular-nums">已售 {product.salesCount} 件</span>
        </div>
      </div>
    </Link>
  )
}
