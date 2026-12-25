import { useRef, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, Loader2, Printer, Search, Settings2 } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  PageHeader,
  Progress,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  expectData,
  useToast,
  type ReviewItemView,
  type ReviewReasonStat,
  type ReviewsView
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import { formatLocalDateTime, initialsOf } from "@/lib/merchant-format"

type KpiItem = ReviewsView["kpis"][number]
type ReviewTab = "all" | "pending" | "replied"

const finiteNumber = (value: number | string | null | undefined): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

const KPI_ACCENTS = [
  "bg-linear-to-r from-sky-500 to-blue-600",
  "bg-linear-to-r from-emerald-500 to-teal-600",
  "bg-linear-to-r from-amber-500 to-orange-500",
  "bg-linear-to-r from-violet-500 to-purple-600"
]

const KpiCard = ({ metric, index }: { readonly metric: KpiItem; readonly index: number }) => (
  <Card className="relative overflow-hidden p-4">
    <span
      aria-hidden="true"
      className={`absolute inset-x-0 top-0 h-1 ${KPI_ACCENTS[index % KPI_ACCENTS.length] ?? "bg-primary"}`}
    />
    <p className="text-xs font-medium text-muted-foreground">{metric.label}</p>
    <p className="mt-2 text-[26px] leading-none font-semibold tracking-tight text-foreground tabular-nums">
      {metric.value}
    </p>
    <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">{metric.desc}</p>
  </Card>
)

const Stars = ({ rating }: { readonly rating: number }) => {
  const filled = Math.max(0, Math.min(5, Math.round(rating)))
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap" aria-label={`${rating} 星`} title={`${rating} 星`}>
      <span aria-hidden="true" className="text-sm tracking-tight text-amber-500">
        {"★".repeat(filled)}
      </span>
      <span aria-hidden="true" className="text-sm tracking-tight text-muted-foreground/40">
        {"★".repeat(5 - filled)}
      </span>
    </span>
  )
}

const DistributionCard = ({
  title,
  subtitle,
  rows,
  indicatorClassName,
  testId
}: {
  readonly title: string
  readonly subtitle: string
  readonly rows: ReadonlyArray<ReviewReasonStat>
  readonly indicatorClassName: string
  readonly testId: string
}) => (
  <Card className="overflow-hidden" data-testid={testId}>
    <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
      <div className="min-w-0">
        <CardTitle>{title}</CardTitle>
        <CardDescription className="mt-1">{subtitle}</CardDescription>
      </div>
    </CardHeader>
    <div className="px-5 py-3">
      {rows.length === 0 ? (
        <p className="py-4 text-xs text-muted-foreground">暂无分布数据。</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <li key={row.label} className="flex flex-col gap-1.5 py-3 first:pt-1 last:pb-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-foreground">{row.label}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{row.count} 条</span>
              </div>
              <Progress value={row.pct} className="h-1.5" indicatorClassName={indicatorClassName} />
              <span className="text-xs text-muted-foreground tabular-nums">占比 {row.pct}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  </Card>
)

export const ReviewsPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const settingsRef = useRef<HTMLDivElement>(null)

  const [tab, setTab] = useState<ReviewTab>("all")
  const [search, setSearch] = useState("")
  const [exporting, setExporting] = useState(false)

  const [autoReplyDraft, setAutoReplyDraft] = useState<boolean | undefined>(undefined)
  const [templateDraft, setTemplateDraft] = useState<string | undefined>(undefined)
  const [settingsError, setSettingsError] = useState<string | undefined>(undefined)

  const [replyTargetId, setReplyTargetId] = useState<string | undefined>(undefined)
  const [replyText, setReplyText] = useState("")
  const [replyError, setReplyError] = useState<string | undefined>(undefined)

  const reviewsQuery = useQuery({
    queryKey: ["merchant", "reviews"],
    queryFn: async () => expectData(await api.GET("/merchant/ops/reviews"))
  })

  const replyMutation = useMutation({
    mutationFn: async (input: { readonly id: string; readonly content: string }) =>
      expectData(
        await api.POST("/merchant/ops/reviews/{id}/reply", {
          params: { path: { id: input.id } },
          body: { content: input.content }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["merchant", "reviews"], data)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "reviews"] })
    }
  })

  const settingsMutation = useMutation({
    mutationFn: async (input: { readonly autoReply: boolean; readonly autoReplyTemplate: string }) =>
      expectData(
        await api.PUT("/merchant/ops/reviews/settings", {
          body: { autoReply: input.autoReply, autoReplyTemplate: input.autoReplyTemplate }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["merchant", "reviews"], data)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "reviews"] })
    }
  })

  const view = reviewsQuery.data
  const kpis = view?.kpis ?? []
  const reviews = view?.reviews ?? []
  const ratingDistribution = view?.ratingDistribution ?? []
  const negativeReasons = view?.negativeReasons ?? []
  const settings = view?.settings

  const autoReplyValue = autoReplyDraft ?? settings?.autoReply ?? false
  const templateValue = templateDraft ?? settings?.autoReplyTemplate ?? ""

  const pendingCount = reviews.filter((review) => review.status === "pending").length
  const repliedCount = reviews.filter((review) => review.status === "replied").length
  const keyword = search.trim()
  const filteredReviews = reviews.filter((review) => {
    if (tab === "pending" && review.status !== "pending") return false
    if (tab === "replied" && review.status !== "replied") return false
    if (keyword === "") return true
    const lower = keyword.toLowerCase()
    return [review.customerName, review.content, review.productName].some((text) =>
      text.toLowerCase().includes(lower)
    )
  })
  const replyTarget = replyTargetId === undefined ? undefined : reviews.find((review) => review.id === replyTargetId)
  const ratingTotal = ratingDistribution.reduce((sum, row) => sum + row.count, 0)
  const settingsUpdatedAtMs = finiteNumber(settings?.updatedAtMs)

  const ratingKpi = kpis.find((item) => item.label === "综合评分")
  const positiveKpi = kpis.find((item) => item.label === "好评率")
  const pendingKpi = kpis.find((item) => item.label === "待回复")
  const headerDescription =
    view === undefined
      ? "用户评价、评分分布与自动回复设置"
      : `综合评分 ${ratingKpi?.value ?? "—"} · 好评率 ${positiveKpi?.value ?? "—"} · 待回复 ${pendingKpi?.value ?? "—"} 条`

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("reviews")
      toast({ title: "已导出评价数据", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const handleScrollToSettings = () => {
    settingsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    toast({ title: "自动回复设置", description: "可在下方开启自动回复并维护回复模板。" })
  }

  const handleTabChange = (value: string) => {
    if (value === "all" || value === "pending" || value === "replied") setTab(value)
  }

  const handleClearFilters = () => {
    setTab("all")
    setSearch("")
  }

  const handleCallback = (review: ReviewItemView) => {
    toast({
      title: "已发起售后回访",
      description: `已通知客服回访 ${review.customerName}，建议 24 小时内完成跟进。`,
      tone: "success"
    })
  }

  const openReply = (review: ReviewItemView) => {
    setReplyTargetId(review.id)
    setReplyText(review.reply ?? "")
    setReplyError(undefined)
    replyMutation.reset()
  }

  const closeReply = () => {
    setReplyTargetId(undefined)
    setReplyText("")
    setReplyError(undefined)
    replyMutation.reset()
  }

  const handleReplySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (replyTarget === undefined || replyMutation.isPending) return
    setReplyError(undefined)
    const content = replyText.trim()
    if (content.length === 0) {
      setReplyError("请填写回复内容。")
      return
    }
    try {
      await replyMutation.mutateAsync({ id: replyTarget.id, content })
      const customerName = replyTarget.customerName
      closeReply()
      toast({
        title: "评价回复已提交",
        description: `已回复 ${customerName} 的评价，回复内容将在 C 端商品评价中展示。`,
        tone: "success"
      })
    } catch (error) {
      setReplyError(localizeTenantError(error))
    }
  }

  const handleSettingsSave = async () => {
    if (settings === undefined || settingsMutation.isPending) return
    setSettingsError(undefined)
    const template = templateValue.trim()
    if (template.length === 0) {
      setSettingsError("请填写回复模板后再保存。")
      return
    }
    const autoReply = autoReplyValue
    try {
      await settingsMutation.mutateAsync({ autoReply, autoReplyTemplate: template })
      setAutoReplyDraft(undefined)
      setTemplateDraft(undefined)
      toast({
        title: "评价设置已保存",
        description: autoReply ? "已开启自动回复模板，新评价将自动套用。" : "自动回复已关闭，新评价需手动回复。",
        tone: "success"
      })
    } catch (error) {
      setSettingsError(localizeTenantError(error))
    }
  }

  return (
    <div data-testid="page-reviews" className="flex flex-col gap-5">
      <PageHeader
        title="评价管理"
        description={headerDescription}
        actions={
          <>
            <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
              <Printer className="size-4" strokeWidth={1.7} />
              打印
            </Button>
            <Button
              type="button"
              variant="outline"
              data-testid="export-csv"
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              {exporting ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
              ) : (
                <Download className="size-4" strokeWidth={1.7} />
              )}
              导出
            </Button>
            <Button type="button" data-testid="reviews-settings-button" onClick={handleScrollToSettings}>
              <Settings2 className="size-4" strokeWidth={1.7} />
              自动回复设置
            </Button>
          </>
        }
      />

      {reviewsQuery.isPending ? (
        <LoadingState label="正在加载评价数据…" />
      ) : reviewsQuery.isError ? (
        <ErrorState message={localizeTenantError(reviewsQuery.error)} onRetry={() => void reviewsQuery.refetch()} />
      ) : (
        <>
          {kpis.length === 0 ? null : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {kpis.map((metric, index) => (
                <KpiCard key={`${metric.label}-${index}`} metric={metric} index={index} />
              ))}
            </div>
          )}

          <Card className="overflow-hidden">
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <CardTitle>评价列表</CardTitle>
                <CardDescription className="mt-1">回复用户评价，维护商家口碑；已回复评价会展示回复内容与时间</CardDescription>
              </div>
              <div className="relative w-full max-w-64">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.7}
                />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="搜索客户 / 评价内容 / 商品"
                  aria-label="搜索评价"
                  data-testid="review-search"
                  className="pl-8"
                />
              </div>
            </CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
              <Tabs value={tab} onValueChange={handleTabChange}>
                <TabsList>
                  <TabsTrigger value="all" data-testid="review-filter-all">
                    全部 {reviews.length}
                  </TabsTrigger>
                  <TabsTrigger value="pending" data-testid="review-filter-pending">
                    待回复 {pendingCount}
                  </TabsTrigger>
                  <TabsTrigger value="replied" data-testid="review-filter-replied">
                    已回复 {repliedCount}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <span className="text-xs text-muted-foreground tabular-nums">共 {filteredReviews.length} 条评价</span>
            </div>
            {reviews.length === 0 ? (
              <EmptyState
                title="暂无评价"
                description="消费者完成订单并评价后，会在这里展示真实评价内容。"
                className="m-4"
              />
            ) : filteredReviews.length === 0 ? (
              <EmptyState
                title="没有匹配的评价"
                description="可切换评价状态或清空搜索关键词查看全部评价。"
                className="m-4"
                action={
                  <Button type="button" variant="outline" size="sm" onClick={handleClearFilters}>
                    清除筛选
                  </Button>
                }
              />
            ) : (
              <Table className="min-w-[920px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>客户</TableHead>
                    <TableHead>评分</TableHead>
                    <TableHead>评价内容</TableHead>
                    <TableHead>商品</TableHead>
                    <TableHead>时间</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredReviews.map((review) => (
                    <TableRow
                      key={review.id}
                      data-testid="review-row"
                      data-review-id={review.id}
                      data-review-status={review.status}
                    >
                      <TableCell className="align-top">
                        <div className="flex items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                          >
                            {initialsOf(review.customerName)}
                          </span>
                          <span className="font-medium whitespace-nowrap text-foreground">{review.customerName}</span>
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        <Stars rating={review.rating} />
                      </TableCell>
                      <TableCell className="max-w-[420px] min-w-[240px] align-top">
                        <p className="text-sm leading-relaxed text-foreground">{review.content}</p>
                        {review.reply === null ? null : (
                          <div className="mt-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
                            <p className="text-xs leading-relaxed text-foreground">
                              <span className="font-medium text-primary">商家回复：</span>
                              {review.reply}
                            </p>
                            {review.repliedAtMs === null ? null : (
                              <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                                回复时间 {formatLocalDateTime(finiteNumber(review.repliedAtMs))}
                              </p>
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="align-top text-sm text-muted-foreground">{review.productName}</TableCell>
                      <TableCell className="align-top text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {review.timeLabel}
                      </TableCell>
                      <TableCell className="align-top">
                        {review.status === "replied" ? (
                          <Badge variant="success">已回复</Badge>
                        ) : (
                          <Badge variant="warning">待回复</Badge>
                        )}
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="flex flex-col items-start gap-0.5 whitespace-nowrap">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="px-1.5 text-primary hover:text-primary"
                            data-testid="review-reply-button"
                            onClick={() => openReply(review)}
                          >
                            回复
                          </Button>
                          {review.rating <= 3 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-muted-foreground hover:text-foreground"
                              data-testid="review-callback-button"
                              onClick={() => handleCallback(review)}
                            >
                              回访
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <DistributionCard
              title="评分分布"
              subtitle={`全部评价 · 共 ${ratingTotal} 条`}
              rows={ratingDistribution}
              indicatorClassName="bg-linear-to-r from-amber-400 to-orange-500"
              testId="review-rating-distribution"
            />
            <DistributionCard
              title="差评原因分布"
              subtitle="近 90 天"
              rows={negativeReasons}
              indicatorClassName="bg-linear-to-r from-rose-400 to-orange-500"
              testId="review-negative-reasons"
            />
          </div>

          <div ref={settingsRef} className="scroll-mt-20">
            <Card className="overflow-hidden" data-testid="review-settings-card">
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
                <div className="min-w-0">
                  <CardTitle>自动回复设置</CardTitle>
                  <CardDescription className="mt-1">开启后，新评价将自动套用回复模板；保存后立即生效。</CardDescription>
                </div>
                <Badge variant={autoReplyValue ? "success" : "secondary"}>{autoReplyValue ? "已开启" : "未开启"}</Badge>
              </CardHeader>
              <div className="flex flex-col gap-4 px-5 py-4">
                <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-muted/30 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">自动回复</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {autoReplyValue
                        ? "已开启：新评价将自动套用下方模板进行回复。"
                        : "未开启：新评价需在评价列表中手动回复。"}
                    </p>
                  </div>
                  <Switch
                    checked={autoReplyValue}
                    disabled={settings === undefined || settingsMutation.isPending}
                    aria-label="自动回复"
                    data-testid="review-auto-reply-switch"
                    onCheckedChange={(checked) => {
                      setAutoReplyDraft(checked)
                      setSettingsError(undefined)
                    }}
                  />
                </div>
                <Field
                  label="回复模板"
                  htmlFor="review-auto-reply-template"
                  hint="模板仅在开启自动回复后生效，模板内容不能为空。"
                >
                  <Textarea
                    id="review-auto-reply-template"
                    data-testid="review-auto-reply-template"
                    rows={3}
                    value={templateValue}
                    disabled={settings === undefined || settingsMutation.isPending}
                    placeholder="例如：感谢您的评价，我们会继续用心服务！"
                    onChange={(event) => {
                      setTemplateDraft(event.target.value)
                      setSettingsError(undefined)
                    }}
                  />
                </Field>
                {settingsError === undefined ? null : (
                  <Alert tone="error" data-testid="review-settings-error">
                    {settingsError}
                  </Alert>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {settingsUpdatedAtMs !== undefined && settingsUpdatedAtMs > 0
                      ? `最近保存：${formatLocalDateTime(settingsUpdatedAtMs)}`
                      : "尚未保存过自动回复设置"}
                  </p>
                  <Button
                    type="button"
                    data-testid="review-settings-save"
                    disabled={settings === undefined || settingsMutation.isPending}
                    onClick={() => void handleSettingsSave()}
                  >
                    {settingsMutation.isPending ? (
                      <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    ) : null}
                    {settingsMutation.isPending ? "保存中…" : "保存设置"}
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </>
      )}

      <Dialog
        open={replyTarget !== undefined}
        onOpenChange={(open) => {
          if (!open && !replyMutation.isPending) closeReply()
        }}
      >
        <DialogContent data-testid="review-reply-dialog" className="max-w-xl">
          {replyTarget === undefined ? null : (
            <form className="flex flex-col gap-4" onSubmit={(event) => void handleReplySubmit(event)}>
              <DialogHeader>
                <DialogTitle>{replyTarget.status === "replied" ? "修改回复" : "回复评价"}</DialogTitle>
                <DialogDescription>
                  {replyTarget.status === "replied"
                    ? "更新商家回复后，C 端展示的回复内容与回复时间将同步刷新。"
                    : "回复提交后将在 C 端商品评价中展示，并记录回复时间。"}
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">{replyTarget.customerName}</span>
                    <Stars rating={replyTarget.rating} />
                  </div>
                  <span className="text-xs text-muted-foreground tabular-nums">{replyTarget.timeLabel}</span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-foreground">{replyTarget.content}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">{replyTarget.productName}</p>
              </div>
              <Field label="回复内容" htmlFor="review-reply-content">
                <Textarea
                  id="review-reply-content"
                  data-testid="review-reply-input"
                  rows={4}
                  value={replyText}
                  onChange={(event) => {
                    setReplyText(event.target.value)
                    setReplyError(undefined)
                  }}
                  placeholder="例如：感谢您的反馈，我们已安排客服核实并改进包装。"
                />
              </Field>
              {replyError === undefined ? null : (
                <Alert tone="error" data-testid="review-reply-error">
                  {replyError}
                </Alert>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeReply} disabled={replyMutation.isPending}>
                  取消
                </Button>
                <Button type="submit" data-testid="review-reply-submit" disabled={replyMutation.isPending}>
                  {replyMutation.isPending ? (
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                  ) : null}
                  {replyMutation.isPending ? "提交中…" : replyTarget.status === "replied" ? "更新回复" : "提交回复"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
