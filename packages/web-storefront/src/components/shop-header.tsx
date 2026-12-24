import { useState } from "react"
import { Megaphone } from "lucide-react"
import { cn } from "@fox-mall/web-core"

export interface ShopHeaderShop {
  readonly displayName: string
  readonly name: string
  readonly logoUrl: string | null
  readonly announcement: string | null
}

export interface ShopHeaderProps {
  readonly shop: ShopHeaderShop
  readonly compact?: boolean | undefined
  readonly className?: string | undefined
}

const initialOf = (text: string): string => {
  const trimmed = text.trim()
  if (trimmed.length === 0) return "店"
  return Array.from(trimmed)[0] ?? "店"
}

const ShopLogo = ({
  url,
  label,
  compact
}: {
  readonly url: string
  readonly label: string
  readonly compact: boolean
}) => {
  const [failedUrl, setFailedUrl] = useState<string | undefined>(undefined)
  const showImage = url.length > 0 && failedUrl !== url
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden border border-border/70 bg-linear-to-br from-[#3B82F6]/14 to-[#0E9F9B]/16 font-semibold text-[#1E3A5F]",
        compact ? "size-9 rounded-[10px] text-sm" : "size-12 rounded-xl text-base"
      )}
    >
      {showImage ? (
        <img src={url} alt="" className="size-full object-cover" onError={() => setFailedUrl(url)} />
      ) : (
        <span className="select-none">{initialOf(label)}</span>
      )}
    </span>
  )
}

export const ShopHeader = ({ shop, compact = false, className }: ShopHeaderProps) => {
  const displayName = shop.displayName.trim().length > 0 ? shop.displayName.trim() : shop.name.trim()
  const subName = shop.name.trim()
  const showSubName = subName.length > 0 && subName !== displayName
  const announcement = shop.announcement?.trim() ?? ""
  const logoUrl = shop.logoUrl?.trim() ?? ""
  return (
    <div
      data-testid="shop-header"
      className={cn("flex min-w-0 flex-col", compact ? "gap-2" : "gap-2.5", className)}
    >
      <div className={cn("flex min-w-0 items-center", compact ? "gap-2.5" : "gap-3")}>
        <ShopLogo url={logoUrl} label={displayName} compact={compact} />
        <div className="min-w-0">
          <p
            className={cn(
              "truncate font-semibold leading-tight text-foreground",
              compact ? "text-sm" : "text-base"
            )}
          >
            {displayName.length > 0 ? displayName : "未命名店铺"}
          </p>
          {showSubName ? (
            <p className="mt-1 truncate text-xs leading-none text-muted-foreground">{subName}</p>
          ) : null}
        </div>
      </div>
      {announcement.length > 0 ? (
        <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
          <Megaphone className="mt-[3px] size-3.5 shrink-0 text-[#0E9F9B]" strokeWidth={1.7} />
          <span className="line-clamp-2">{announcement}</span>
        </p>
      ) : null}
    </div>
  )
}
