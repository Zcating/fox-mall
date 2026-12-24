import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { CalendarClock, ChevronRight, Flame } from "lucide-react"
import {
  ApiRequestError,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  expectData,
  formatDateTime,
  messageOfError,
  type StorefrontActivityDetail
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { ProductCard, Section } from "@/components"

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

const ActivityDetailContent = ({ data }: { readonly data: StorefrontActivityDetail }) => {
  const { section, products } = data
  const tag = section.tag.trim().length > 0 ? section.tag.trim() : "活动"
  const windowLabel = activityWindowLabel(section.startAtMs, section.endAtMs)
  const description = section.description.trim()
  return (
    <div data-testid="activity-detail-page" className="flex flex-col gap-6">
      <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Link to="/" className="transition-colors hover:text-foreground">
          首页
        </Link>
        <ChevronRight className="size-3.5 text-muted-foreground/60" strokeWidth={1.8} />
        <span className="text-muted-foreground">活动专区</span>
        <ChevronRight className="size-3.5 text-muted-foreground/60" strokeWidth={1.8} />
        <span aria-current="page" className="font-medium text-foreground">
          {section.title}
        </span>
      </nav>

      <section className="relative overflow-hidden rounded-3xl bg-[linear-gradient(120deg,#0B1F3A_0%,#123B63_48%,#0E6B6B_100%)] px-6 py-8 text-white shadow-[0_36px_90px_-52px_rgba(11,31,58,0.85)] sm:px-10 sm:py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-16 -top-24 size-72 rounded-full bg-[#3B82F6]/35 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 right-10 size-80 rounded-full bg-[#0E9F9B]/30 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.14] [background-image:radial-gradient(#ffffff_1px,transparent_1px)] [background-size:22px_22px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-6 top-1/2 hidden -translate-y-1/2 select-none text-[180px] font-bold leading-none text-white/[0.06] lg:block"
        >
          狐
        </span>
        <div className="relative flex max-w-2xl flex-col items-start gap-3.5">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-white backdrop-blur-sm">
            <Flame className="size-3.5" strokeWidth={1.9} />
            {tag}
          </span>
          <h1 className="text-2xl font-semibold leading-tight tracking-[-0.02em] sm:text-3xl">{section.title}</h1>
          {description.length > 0 ? (
            <p className="whitespace-pre-line text-sm leading-relaxed text-white/80 sm:text-base">
              {description}
            </p>
          ) : null}
          {windowLabel === undefined ? null : (
            <p className="inline-flex items-center gap-1.5 rounded-full bg-black/20 px-3 py-1 text-xs tabular-nums text-white/80 backdrop-blur-sm">
              <CalendarClock className="size-3.5 shrink-0" strokeWidth={1.7} />
              {windowLabel}
            </p>
          )}
        </div>
      </section>

      <Section title="活动商品" description={`共 ${products.length} 款活动好物`}>
        <div data-testid="activity-products">
          {products.length === 0 ? (
            <EmptyState
              title="该活动暂无商品"
              description="活动商品正在准备中，先去看看其他好物吧。"
              action={
                <Button asChild variant="outline" size="sm">
                  <Link to="/products">浏览全部商品</Link>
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

export const ActivityDetailPage = ({ activityId }: { readonly activityId: string }) => {
  const activityQuery = useQuery({
    queryKey: ["storefront", "activity", activityId],
    queryFn: async () =>
      expectData(await api.GET("/storefront/activities/{id}", { params: { path: { id: activityId } } }))
  })

  if (activityQuery.isPending) {
    return (
      <div data-testid="activity-detail-page" className="flex flex-col gap-6">
        <LoadingState label="正在加载活动详情…" className="py-28" />
      </div>
    )
  }

  if (activityQuery.isError || activityQuery.data === undefined) {
    const notFound = activityQuery.error instanceof ApiRequestError && activityQuery.error.status === 404
    return (
      <div data-testid="activity-detail-page" className="flex flex-col items-center gap-4 py-6">
        <ErrorState
          className="w-full"
          message={notFound ? "活动不存在或已结束，去商城首页看看其他活动吧。" : messageOfError(activityQuery.error)}
          onRetry={notFound ? undefined : () => void activityQuery.refetch()}
        />
        <Button asChild variant="outline" className="rounded-full">
          <Link to="/">返回商城首页</Link>
        </Button>
      </div>
    )
  }

  return <ActivityDetailContent data={activityQuery.data} />
}
