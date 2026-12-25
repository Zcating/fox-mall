import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowRight, ArrowUpRight, CalendarClock, Flame, HeartHandshake, LayoutGrid, ShieldCheck, Sparkles, Store } from "lucide-react"
import type { ReactNode } from "react"
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  cn,
  expectData,
  formatDateTime,
  messageOfError,
  type StorefrontActivity,
  type StorefrontCategory,
  type StorefrontHome,
  type StorefrontRecommendation
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { BannerCarousel, ProductCard, PromoHubSection, Section } from "@/components"

const Reveal = ({
  children,
  delayMs,
  className
}: {
  readonly children: ReactNode
  readonly delayMs?: number | undefined
  readonly className?: string | undefined
}) => (
  <div
    className={cn(
      "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-500 motion-safe:fill-mode-both",
      className
    )}
    style={delayMs === undefined ? undefined : { animationDelay: `${delayMs}ms` }}
  >
    {children}
  </div>
)

const optionalTimestampMs = (value: number | string | null): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

const activityWindowLabel = (startAtMs: number | string | null, endAtMs: number | string | null): string | undefined => {
  const start = optionalTimestampMs(startAtMs)
  const end = optionalTimestampMs(endAtMs)
  if (start !== undefined && end !== undefined) {
    return `活动时间：${formatDateTime(start)} 至 ${formatDateTime(end)}`
  }
  if (start !== undefined) return `开始时间：${formatDateTime(start)}`
  if (end !== undefined) return `截止时间：${formatDateTime(end)}`
  return undefined
}

const SERVICE_ITEMS = [
  { icon: Store, title: "多店好物", description: "入驻商户直供，风格各有专长" },
  { icon: ShieldCheck, title: "安心下单", description: "价格、库存与订单进度清晰可查" },
  { icon: HeartHandshake, title: "售后无忧", description: "符合条件的订单可申请退款" }
] as const

const ServiceStrip = () => (
  <div className="grid gap-3 sm:grid-cols-3">
    {SERVICE_ITEMS.map((item) => {
      const Icon = item.icon
      return (
        <div
          key={item.title}
          className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card/70 px-4 py-3"
        >
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-[#3B82F6]/10 to-[#0E9F9B]/14 text-[#1D4ED8]"
          >
            <Icon className="size-4" strokeWidth={1.8} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">{item.title}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.description}</p>
          </div>
        </div>
      )
    })}
  </div>
)

const HeroIntro = () => (
  <section className="relative overflow-hidden rounded-3xl bg-[linear-gradient(120deg,#0B1F3A_0%,#123B63_48%,#0E6B6B_100%)] px-6 py-12 text-white shadow-[0_36px_90px_-52px_rgba(11,31,58,0.85)] sm:px-10 sm:py-16">
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -left-16 -top-20 size-72 rounded-full bg-[#3B82F6]/35 blur-3xl"
    />
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -bottom-28 right-8 size-80 rounded-full bg-[#0E9F9B]/30 blur-3xl"
    />
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 opacity-[0.16] [background-image:radial-gradient(#ffffff_1px,transparent_1px)] [background-size:22px_22px]"
    />
    <span
      aria-hidden="true"
      className="pointer-events-none absolute right-6 top-1/2 hidden -translate-y-1/2 select-none text-[200px] font-bold leading-none text-white/[0.06] lg:block"
    >
      狐
    </span>
    <div className="relative flex max-w-xl flex-col items-start gap-4">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium tracking-[.08em] text-white/90 backdrop-blur-sm">
        <Sparkles className="size-3.5" strokeWidth={1.8} />
        fox-mall 品质商城
      </span>
      <h1 className="text-3xl font-semibold leading-tight tracking-[-0.02em] sm:text-4xl">
        好物精选，一站购齐
      </h1>
      <p className="text-sm leading-relaxed text-white/75 sm:text-base">
        多店好物、安心下单、售后无忧，一站完成购物全流程。
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2.5">
        <Button asChild size="lg" className="h-10 rounded-full bg-white px-5 text-[#0B1F3A] hover:bg-white/90">
          <Link to="/products">逛全部商品</Link>
        </Button>
        <Button
          asChild
          size="lg"
          variant="outline"
          className="h-10 rounded-full border-white/30 bg-white/5 px-5 text-white hover:border-white/40 hover:bg-white/15 hover:text-white"
        >
          <Link to="/shops">逛逛店铺</Link>
        </Button>
      </div>
    </div>
  </section>
)

const CategoryDirectory = ({ categories }: { readonly categories: ReadonlyArray<StorefrontCategory> }) => (
  <Section
    title="全部分类"
    description="按品类浏览，快速找到你想要的好物。"
    action={
      <Link
        to="/products"
        className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        浏览全部商品
        <ArrowRight className="size-3.5" strokeWidth={1.8} />
      </Link>
    }
  >
    <div data-testid="home-categories" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {categories.map((parent) => (
        <div
          key={parent.id}
          className="group/category flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[#3B82F6]/35 hover:shadow-[0_18px_40px_-28px_rgba(15,23,42,0.4)]"
        >
          <Link
            to="/products"
            search={{ category: parent.slug }}
            className="flex items-center justify-between gap-2 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-[#3B82F6]/12 to-[#0E9F9B]/16 text-[#1D4ED8]"
              >
                <LayoutGrid className="size-4" strokeWidth={1.8} />
              </span>
              <span className="truncate text-sm font-semibold text-foreground">{parent.name}</span>
            </span>
            <ArrowUpRight
              className="size-4 shrink-0 text-muted-foreground transition-all duration-200 group-hover/category:-translate-y-0.5 group-hover/category:translate-x-0.5 group-hover/category:text-foreground"
              strokeWidth={1.8}
            />
          </Link>
          {parent.children.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 border-t border-border/60 pt-3">
              {parent.children.map((child) => (
                <Link
                  key={child.id}
                  to="/products"
                  search={{ category: child.slug }}
                  className="rounded-full border border-border/80 bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground transition-colors duration-150 hover:border-[#0E9F9B]/40 hover:bg-[#0E9F9B]/10 hover:text-foreground"
                >
                  {child.name}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  </Section>
)

const RecommendationSection = ({ slot }: { readonly slot: StorefrontRecommendation }) => (
  <Section
    title={slot.title}
    action={
      <Link
        to="/products"
        className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        查看全部
        <ArrowRight className="size-3.5" strokeWidth={1.8} />
      </Link>
    }
  >
    {slot.products.length === 0 ? (
      <EmptyState title="栏目商品准备中" description="精选好物正在上新，稍后再来看看吧。" />
    ) : (
      <div className="grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
        {slot.products.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    )}
  </Section>
)

const ActivityCard = ({ activity }: { readonly activity: StorefrontActivity }) => {
  const tag = activity.tag.trim().length > 0 ? activity.tag.trim() : "活动"
  const windowLabel = activityWindowLabel(activity.startAtMs, activity.endAtMs)
  return (
    <Link
      to="/activities/$activityId"
      params={{ activityId: activity.id }}
      data-testid="activity-card"
      className="group relative flex flex-col gap-2.5 overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-xs transition-all duration-200 outline-none hover:-translate-y-0.5 hover:border-[#0E9F9B]/40 hover:shadow-[0_20px_44px_-28px_rgba(15,23,42,0.45)] focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-12 size-36 rounded-full bg-[#0E9F9B]/10 blur-2xl transition-colors duration-300 group-hover:bg-[#0E9F9B]/18"
      />
      <div className="relative flex items-center justify-between gap-2">
        <span className="inline-flex w-fit items-center gap-1 rounded-full bg-linear-to-r from-[#3B82F6]/12 to-[#0E9F9B]/14 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#0B5E7A]">
          <Flame className="size-3" strokeWidth={2} />
          {tag}
        </span>
        <span className="flex size-7 items-center justify-center rounded-full border border-border/70 bg-background/70 text-muted-foreground transition-all duration-200 group-hover:border-[#0E9F9B]/40 group-hover:text-foreground">
          <ArrowRight className="size-3.5" strokeWidth={1.8} />
        </span>
      </div>
      <h3 className="relative text-base font-semibold tracking-[-0.01em] text-foreground">{activity.title}</h3>
      {activity.description.trim().length > 0 ? (
        <p className="relative line-clamp-2 text-sm leading-relaxed text-muted-foreground">
          {activity.description}
        </p>
      ) : null}
      {windowLabel === undefined ? null : (
        <p className="relative mt-auto inline-flex items-center gap-1.5 pt-1 text-[11px] tabular-nums text-muted-foreground">
          <CalendarClock className="size-3.5 shrink-0" strokeWidth={1.7} />
          {windowLabel}
        </p>
      )}
    </Link>
  )
}

const ActivityShowcase = ({ activities }: { readonly activities: ReadonlyArray<StorefrontActivity> }) => (
  <Section title="活动专区" description="主题企划与限时精选，发现值得入手的好物。">
    <div data-testid="home-activities" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {activities.map((activity) => (
        <ActivityCard key={activity.id} activity={activity} />
      ))}
    </div>
  </Section>
)

const HomeContent = ({ home }: { readonly home: StorefrontHome }) => {
  const hasContent =
    home.banners.length > 0 ||
    home.categories.length > 0 ||
    home.recommendations.length > 0 ||
    home.activities.length > 0

  if (!hasContent) {
    return (
      <>
        <HeroIntro />
        <EmptyState
          title="商城正在上新"
          description="第一波好物正在准备中，稍后再来看看吧。"
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/products">先逛逛全部商品</Link>
            </Button>
          }
        />
        <PromoHubSection />
      </>
    )
  }

  return (
    <>
      <Reveal>{home.banners.length > 0 ? <BannerCarousel banners={home.banners} /> : <HeroIntro />}</Reveal>
      <Reveal delayMs={60}>
        <ServiceStrip />
      </Reveal>
      <PromoHubSection />
      {home.categories.length > 0 ? (
        <Reveal delayMs={110}>
          <CategoryDirectory categories={home.categories} />
        </Reveal>
      ) : null}
      {home.recommendations.length > 0 ? (
        <Reveal delayMs={160}>
          <div data-testid="home-recommendations" className="flex flex-col gap-10 sm:gap-12">
            {home.recommendations.map((slot) => (
              <RecommendationSection key={slot.key} slot={slot} />
            ))}
          </div>
        </Reveal>
      ) : null}
      {home.activities.length > 0 ? (
        <Reveal delayMs={210}>
          <ActivityShowcase activities={home.activities} />
        </Reveal>
      ) : null}
    </>
  )
}

export const HomePage = () => {
  const homeQuery = useQuery({
    queryKey: ["storefront", "home"],
    queryFn: async () => expectData(await api.GET("/storefront/home"))
  })

  return (
    <div data-testid="home-page" className="flex flex-col gap-10 sm:gap-12 lg:gap-14">
      {homeQuery.isPending ? (
        <LoadingState label="正在加载商城首页…" className="py-28" />
      ) : homeQuery.isError ? (
        <ErrorState
          message={messageOfError(homeQuery.error)}
          onRetry={() => void homeQuery.refetch()}
          className="py-20"
        />
      ) : homeQuery.data === undefined ? null : (
        <HomeContent home={homeQuery.data} />
      )}
    </div>
  )
}
