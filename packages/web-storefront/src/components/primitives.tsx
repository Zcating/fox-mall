import { Package, Star } from "lucide-react"
import { Badge, cn, formatCents } from "@fox-mall/web-core"
import { orderStatusLabels, orderStatusTone, type OrderStatus } from "@/lib/labels"

export interface PriceProps {
  readonly cents: number
  readonly maxCents?: number | undefined
  readonly currency?: string | undefined
  readonly size?: "sm" | "md" | "lg" | undefined
  readonly className?: string | undefined
}

const PRICE_SIZE_CLASS: Readonly<Record<NonNullable<PriceProps["size"]>, string>> = {
  sm: "text-sm",
  md: "text-base",
  lg: "text-2xl sm:text-[28px]"
}

export const Price = ({ cents, maxCents, currency, size = "md", className }: PriceProps) => {
  const isRange = maxCents !== undefined && maxCents > cents
  const text = isRange
    ? `${formatCents(cents, currency)} - ${formatCents(maxCents, currency)}`
    : formatCents(cents, currency)
  return (
    <span
      className={cn(
        "inline-flex items-baseline font-semibold tracking-[-0.01em] tabular-nums text-foreground",
        PRICE_SIZE_CLASS[size],
        className
      )}
    >
      {text}
    </span>
  )
}

export interface RatingProps {
  readonly average: number | string | null
  readonly count?: number | undefined
  readonly size?: "sm" | "md" | undefined
  readonly className?: string | undefined
}

const STAR_KEYS = [0, 1, 2, 3, 4] as const

const normalizeAverage = (value: number | string | null): number | null => {
  const numeric = typeof value === "number" ? value : typeof value === "string" && value.trim().length > 0 ? Number(value) : Number.NaN
  return Number.isFinite(numeric) ? numeric : null
}

const StarRow = ({ average, size }: { readonly average: number | null; readonly size: "sm" | "md" }) => {
  const ratio = average !== null && Number.isFinite(average) ? Math.max(0, Math.min(5, average)) / 5 : 0
  const starClass = size === "sm" ? "size-3.5" : "size-4"
  return (
    <span aria-hidden="true" className="relative inline-flex w-fit shrink-0">
      <span className="flex gap-0.5 text-muted-foreground/25">
        {STAR_KEYS.map((star) => (
          <Star key={star} className={cn(starClass, "fill-current")} strokeWidth={0} />
        ))}
      </span>
      <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${ratio * 100}%` }}>
        <span className="flex w-max gap-0.5 text-amber-400">
          {STAR_KEYS.map((star) => (
            <Star key={star} className={cn(starClass, "fill-current")} strokeWidth={0} />
          ))}
        </span>
      </span>
    </span>
  )
}

export const Rating = ({ average, count, size = "sm", className }: RatingProps) => {
  const safeAverage = normalizeAverage(average)
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5", className)}>
      <StarRow average={safeAverage} size={size} />
      <span
        className={cn(
          "font-semibold tabular-nums text-foreground",
          size === "sm" ? "text-xs" : "text-sm"
        )}
      >
        {safeAverage === null ? "-" : safeAverage.toFixed(1)}
      </span>
      {count === undefined ? null : (
        <span className="text-[11px] leading-4 text-muted-foreground">
          {count === 0 ? "暂无评价" : `${count} 条评价`}
        </span>
      )}
    </span>
  )
}

export interface RatingInputProps {
  readonly value: number
  readonly onChange: (value: number) => void
  readonly disabled?: boolean | undefined
  readonly className?: string | undefined
}

const STAR_VALUES = [1, 2, 3, 4, 5] as const

export const RatingInput = ({ value, onChange, disabled = false, className }: RatingInputProps) => (
  <div
    role="group"
    aria-label="评分"
    data-testid="rating-input"
    className={cn("inline-flex items-center gap-1", className)}
  >
    {STAR_VALUES.map((star) => {
      const active = star <= value
      return (
        <button
          key={star}
          type="button"
          aria-label={`${star} 星`}
          aria-pressed={active}
          data-testid={`rating-star-${star}`}
          disabled={disabled}
          onClick={() => onChange(star)}
          className={cn(
            "flex size-8 items-center justify-center rounded-lg transition-all duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
            active ? "text-amber-500" : "text-muted-foreground/35 hover:text-amber-400",
            !disabled && "hover:scale-110 active:scale-95"
          )}
        >
          <Star className={cn("size-5", active && "fill-current")} strokeWidth={active ? 0 : 1.8} />
        </button>
      )
    })}
  </div>
)

export interface ProductImageProps {
  readonly title: string
  readonly className?: string | undefined
}

const firstGlyph = (text: string, fallback: string): string => {
  const trimmed = text.trim()
  if (trimmed.length === 0) return fallback
  return Array.from(trimmed)[0] ?? fallback
}

export const ProductImage = ({ title, className }: ProductImageProps) => (
  <div
    aria-hidden="true"
    className={cn(
      "@container relative flex items-center justify-center overflow-hidden bg-[linear-gradient(140deg,#E8F0FF_0%,#E2F5F2_52%,#EFEDFF_100%)]",
      className
    )}
  >
    <div className="absolute -left-8 -top-10 size-36 rounded-full bg-[#3B82F6]/15 blur-2xl" />
    <div className="absolute -bottom-12 -right-6 size-40 rounded-full bg-[#0E9F9B]/18 blur-2xl" />
    <div className="absolute inset-0 opacity-45 [background-image:radial-gradient(rgba(15,23,42,0.10)_1px,transparent_1px)] [background-size:14px_14px]" />
    <div className="relative flex size-12 items-center justify-center rounded-2xl border border-white/80 bg-white/70 text-xl font-semibold text-[#1E3A5F]/75 shadow-[0_12px_30px_-16px_rgba(30,64,175,0.5)] backdrop-blur-sm @min-[13rem]:size-16 @min-[13rem]:text-2xl @min-[24rem]:size-24 @min-[24rem]:text-4xl">
      {firstGlyph(title, "狐")}
    </div>
    <Package
      className="absolute bottom-3 right-3 hidden size-4 text-[#1E3A5F]/25 @min-[13rem]:block @min-[24rem]:size-5"
      strokeWidth={1.6}
    />
  </div>
)

export interface OrderStatusBadgeProps {
  readonly status: OrderStatus
  readonly className?: string | undefined
}

export const OrderStatusBadge = ({ status, className }: OrderStatusBadgeProps) => (
  <Badge variant={orderStatusTone[status]} className={className} data-testid="order-status-badge">
    {orderStatusLabels[status]}
  </Badge>
)
