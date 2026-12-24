import { useEffect, useState, type ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react"
import { cn, type StorefrontBanner } from "@fox-mall/web-core"
import { bannerHref } from "@/lib/labels"

export interface BannerCarouselProps {
  readonly banners: ReadonlyArray<StorefrontBanner>
  readonly className?: string | undefined
}

const AUTO_ADVANCE_MS = 5000

const BannerSlideLink = ({
  banner,
  children
}: {
  readonly banner: StorefrontBanner
  readonly children: ReactNode
}) => {
  if (bannerHref(banner) === undefined) {
    return <div className="block h-full w-full">{children}</div>
  }
  const target = banner.linkTarget?.trim() ?? ""
  switch (banner.linkType) {
    case "category":
      return (
        <Link to="/products" search={{ category: target }} className="block h-full w-full">
          {children}
        </Link>
      )
    case "product":
      return (
        <Link to="/products/$productId" params={{ productId: target }} className="block h-full w-full">
          {children}
        </Link>
      )
    case "shop":
      return (
        <Link to="/shops/$slug" params={{ slug: target }} className="block h-full w-full">
          {children}
        </Link>
      )
    case "search":
      return (
        <Link to="/products" search={{ q: target }} className="block h-full w-full">
          {children}
        </Link>
      )
    case "none":
      return <div className="block h-full w-full">{children}</div>
  }
}

export const BannerCarousel = ({ banners, className }: BannerCarouselProps) => {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [brokenKeys, setBrokenKeys] = useState<ReadonlySet<string>>(() => new Set())

  const count = banners.length

  useEffect(() => {
    if (paused || banners.length <= 1) return undefined
    const timer = window.setInterval(() => {
      setIndex((previous) => (previous + 1) % banners.length)
    }, AUTO_ADVANCE_MS)
    return () => window.clearInterval(timer)
  }, [banners.length, paused])

  if (count === 0) return null

  const activeIndex = index % count
  const goTo = (next: number): void => {
    setIndex(((next % count) + count) % count)
  }
  const markBroken = (key: string): void => {
    setBrokenKeys((previous) => {
      if (previous.has(key)) return previous
      const next = new Set(previous)
      next.add(key)
      return next
    })
  }

  return (
    <div
      data-testid="banner-carousel"
      role="region"
      aria-roledescription="carousel"
      aria-label="精选推荐"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cn(
        "group/banner relative aspect-[4/3] w-full overflow-hidden rounded-3xl bg-[#0B1F3A] shadow-[0_36px_90px_-52px_rgba(11,31,58,0.85)] sm:aspect-[16/7] lg:aspect-[16/6]",
        className
      )}
    >
      <div
        className="flex h-full transition-transform duration-500 ease-out"
        style={{ transform: `translateX(-${activeIndex * 100}%)` }}
      >
        {banners.map((banner, slideIndex) => {
          const title = banner.title.trim()
          const imageKey = `${banner.id}|${banner.imageUrl}`
          const hasImage = banner.imageUrl.trim().length > 0 && !brokenKeys.has(imageKey)
          const hasLink = bannerHref(banner) !== undefined
          const active = slideIndex === activeIndex
          return (
            <div
              key={banner.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${slideIndex + 1} / ${count}`}
              aria-hidden={!active}
              inert={!active}
              className="relative h-full w-full shrink-0 grow-0 basis-full"
            >
              <BannerSlideLink banner={banner}>
                <div className="relative h-full w-full overflow-hidden">
                  <div className="absolute inset-0 bg-[linear-gradient(120deg,#0B1F3A_0%,#123B63_48%,#0E6B6B_100%)]">
                    <div className="absolute -left-16 top-0 size-72 rounded-full bg-[#3B82F6]/30 blur-3xl" />
                    <div className="absolute -bottom-24 right-10 size-80 rounded-full bg-[#0E9F9B]/28 blur-3xl" />
                    <span className="absolute right-8 top-1/2 hidden -translate-y-1/2 select-none text-[140px] font-bold leading-none text-white/6 md:block">
                      狐
                    </span>
                  </div>
                  {hasImage ? (
                    <img
                      src={banner.imageUrl}
                      alt={title}
                      loading={slideIndex === 0 ? "eager" : "lazy"}
                      onError={() => markBroken(imageKey)}
                      className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-out group-hover/banner:scale-[1.02]"
                    />
                  ) : null}
                  <div className="absolute inset-0 bg-[linear-gradient(to_top,rgba(4,10,22,0.78)_0%,rgba(4,10,22,0.28)_42%,rgba(4,10,22,0.04)_100%)]" />
                  <div className="absolute inset-x-0 bottom-0 flex flex-col items-start gap-2.5 p-5 pb-10 sm:p-8 sm:pb-11 lg:p-10 lg:pb-12">
                    {title.length > 0 ? (
                      <h2 className="max-w-2xl text-xl font-semibold leading-tight tracking-[-0.01em] text-white drop-shadow-sm sm:text-2xl lg:text-[32px]">
                        {title}
                      </h2>
                    ) : null}
                    {hasLink ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/92 px-3.5 py-1.5 text-xs font-medium text-[#0B1F3A] shadow-sm transition-all duration-200 group-hover/banner:gap-1.5 group-hover/banner:bg-white">
                        立即查看
                        <ArrowRight className="size-3.5" strokeWidth={1.9} />
                      </span>
                    ) : null}
                  </div>
                </div>
              </BannerSlideLink>
            </div>
          )
        })}
      </div>

      {count > 1 ? (
        <>
          <button
            type="button"
            aria-label="上一张"
            onClick={() => goTo(activeIndex - 1)}
            className="absolute left-3 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/25 text-white backdrop-blur-md transition-all duration-200 outline-none hover:bg-black/45 focus-visible:ring-3 focus-visible:ring-white/50 sm:left-5 sm:size-10"
          >
            <ChevronLeft className="size-5" strokeWidth={1.8} />
          </button>
          <button
            type="button"
            aria-label="下一张"
            onClick={() => goTo(activeIndex + 1)}
            className="absolute right-3 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/25 text-white backdrop-blur-md transition-all duration-200 outline-none hover:bg-black/45 focus-visible:ring-3 focus-visible:ring-white/50 sm:right-5 sm:size-10"
          >
            <ChevronRight className="size-5" strokeWidth={1.8} />
          </button>
          <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1.5 sm:bottom-5">
            {banners.map((banner, dotIndex) => {
              const selected = dotIndex === activeIndex
              return (
                <button
                  key={banner.id}
                  type="button"
                  aria-label={`第 ${dotIndex + 1} 张`}
                  aria-current={selected ? "true" : undefined}
                  onClick={() => goTo(dotIndex)}
                  className={cn(
                    "h-1.5 rounded-full transition-all duration-300 outline-none focus-visible:ring-3 focus-visible:ring-white/60",
                    selected ? "w-6 bg-white" : "w-1.5 bg-white/50 hover:bg-white/80"
                  )}
                />
              )
            })}
          </div>
        </>
      ) : null}
    </div>
  )
}
