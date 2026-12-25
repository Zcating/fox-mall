import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { Download, Loader2, Printer } from "lucide-react"
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  expectData,
  formatCents,
  useToast,
  type DashboardView
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import type { BadgeTone } from "@/lib/labels"

const DASHBOARD_QUERY_KEY = ["merchant", "dashboard"] as const

const KPI_ACCENTS = ["bg-blue-600", "bg-teal-500", "bg-amber-500", "bg-violet-500"] as const

const TODO_ICON_TONES: Readonly<Record<string, string>> = {
  "!": "bg-amber-500/15 text-amber-700",
  "退": "bg-destructive/12 text-destructive",
  "签": "bg-blue-500/12 text-blue-700",
  "券": "bg-emerald-500/12 text-emerald-700"
}

const hotProductStatusTone = (status: string): BadgeTone => {
  if (status === "在售") return "success"
  if (status === "缺货") return "warning"
  if (status === "已下架") return "secondary"
  return "info"
}

const buildSubtitle = (view: DashboardView | undefined): string | undefined => {
  if (view === undefined) return undefined
  const statusSuffix = `店铺${view.storeStatus}`
  return view.dateLabel.includes(statusSuffix) ? view.dateLabel : `${view.dateLabel} · ${statusSuffix}`
}

interface KpiCardItem {
  readonly label: string
  readonly value: string
  readonly desc: string
}

const KpiCards = ({ metrics }: { readonly metrics: ReadonlyArray<KpiCardItem> }) => (
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {metrics.map((metric, index) => (
      <Card key={`${metric.label}-${index}`} className="relative overflow-hidden">
        <span
          aria-hidden="true"
          className={cn("absolute inset-y-0 left-0 w-[3px]", KPI_ACCENTS[index % KPI_ACCENTS.length])}
        />
        <CardContent className="px-4 py-3.5">
          <p className="text-xs text-muted-foreground">{metric.label}</p>
          <p className="mt-1.5 text-2xl leading-tight font-bold tracking-tight tabular-nums text-foreground">
            {metric.value}
          </p>
          <p className="mt-1 text-[11.5px] leading-snug text-muted-foreground">{metric.desc}</p>
        </CardContent>
      </Card>
    ))}
  </div>
)

export const DashboardPage = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [exporting, setExporting] = useState(false)

  const dashboardQuery = useQuery({
    queryKey: DASHBOARD_QUERY_KEY,
    queryFn: async () => expectData(await api.GET("/merchant/ops/dashboard"))
  })

  const toggleTodoMutation = useMutation({
    mutationFn: async (input: { readonly id: string; readonly done: boolean }) =>
      expectData(
        await api.POST("/merchant/ops/todos/{id}", {
          params: { path: { id: input.id } },
          body: { done: input.done }
        })
      ),
    onSuccess: (todo) => {
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEY })
      toast({
        title: todo.done ? "待办已完成" : "待办已恢复",
        description: todo.title,
        tone: "success"
      })
    },
    onError: (error) => {
      toast({ title: "待办更新失败", description: localizeTenantError(error), tone: "error" })
    }
  })

  const dashboard = dashboardQuery.data
  const maxTrendCents =
    dashboard === undefined
      ? 0
      : dashboard.trend.reduce((max, point) => Math.max(max, point.amountCents), 0)

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      await exportMerchantCsv("dashboard")
      toast({ title: "已导出今日经营报表", tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div data-testid="page-dashboard">
      <PageHeader
        title="工作台"
        description={buildSubtitle(dashboard)}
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
              导出报表
            </Button>
            <Button
              type="button"
              data-testid="dashboard-add-product"
              onClick={() => void navigate({ to: "/products" })}
            >
              ＋ 新增商品
            </Button>
          </>
        }
      />

      {dashboardQuery.isPending ? (
        <LoadingState label="正在加载工作台…" />
      ) : dashboardQuery.isError ? (
        <ErrorState
          message={localizeTenantError(dashboardQuery.error)}
          onRetry={() => void dashboardQuery.refetch()}
        />
      ) : dashboard === undefined ? null : (
        <div className="flex flex-col gap-4">
          <KpiCards metrics={dashboard.metrics} />

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <Card>
              <CardHeader className="flex-row items-center gap-2.5">
                <CardTitle>近 7 日成交趋势</CardTitle>
                <span className="text-xs text-muted-foreground">单位：元</span>
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  data-testid="trend-monthly-view"
                  className="ml-auto h-auto p-0 text-xs"
                  onClick={() => toast({ title: "切换到月度视图" })}
                >
                  月度视图 ›
                </Button>
              </CardHeader>
              <CardContent className="pt-3">
                {dashboard.trend.length === 0 ? (
                  <EmptyState title="暂无成交数据" description="近 7 日暂无成交记录。" className="py-8" />
                ) : (
                  <div className="overflow-x-auto pb-1">
                    <div className="flex min-w-[540px] items-stretch gap-2 sm:gap-3" data-testid="trend-chart">
                      {dashboard.trend.map((point, index) => {
                        const last = index === dashboard.trend.length - 1
                        const ratio = maxTrendCents > 0 ? point.amountCents / maxTrendCents : 0
                        const heightPct = Math.max(ratio * 82, 2)
                        return (
                          <div
                            key={`${point.dateLabel}-${index}`}
                            className="flex min-w-0 flex-1 flex-col items-center gap-1.5"
                          >
                            <div className="relative h-52 w-full">
                              <span
                                className={cn(
                                  "absolute inset-x-0 text-center text-[10.5px] leading-none tabular-nums whitespace-nowrap",
                                  last ? "font-semibold text-teal-700" : "text-muted-foreground"
                                )}
                                style={{ bottom: `calc(${heightPct}% + 6px)` }}
                              >
                                {formatCents(point.amountCents)}
                              </span>
                              <div
                                data-testid="trend-bar"
                                title={`${point.dateLabel} ${formatCents(point.amountCents)}`}
                                className={cn(
                                  "absolute inset-x-0 bottom-0 mx-auto w-full max-w-9 rounded-t-md transition-[height] duration-500",
                                  last
                                    ? "bg-linear-to-b from-teal-300 to-teal-600"
                                    : "bg-linear-to-b from-blue-300 to-blue-600"
                                )}
                                style={{ height: `${heightPct}%` }}
                              />
                            </div>
                            <span
                              className={cn(
                                "text-[11px] leading-none tabular-nums",
                                last ? "font-semibold text-foreground" : "text-muted-foreground"
                              )}
                            >
                              {point.dateLabel}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center gap-2.5">
                <CardTitle>今日待办</CardTitle>
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  data-testid="todos-view-all"
                  className="ml-auto h-auto p-0 text-xs"
                  onClick={() => toast({ title: "查看全部待办" })}
                >
                  全部 ›
                </Button>
              </CardHeader>
              <CardContent className="pt-1">
                {dashboard.todos.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">今日暂无待办</p>
                ) : (
                  <div className="flex flex-col">
                    {dashboard.todos.map((todo) => {
                      const pending =
                        toggleTodoMutation.isPending && toggleTodoMutation.variables?.id === todo.id
                      return (
                        <div
                          key={todo.id}
                          data-testid="todo-row"
                          data-todo-id={todo.id}
                          className={cn(
                            "flex items-center gap-2.5 border-b border-border py-2.5 last:border-0",
                            todo.done && "opacity-60"
                          )}
                        >
                          <Checkbox
                            checked={todo.done}
                            disabled={pending}
                            aria-label={todo.done ? `恢复待办：${todo.title}` : `完成待办：${todo.title}`}
                            data-testid="todo-checkbox"
                            onCheckedChange={(checked) =>
                              toggleTodoMutation.mutate({ id: todo.id, done: checked })
                            }
                          />
                          <button
                            type="button"
                            disabled={pending}
                            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed"
                            onClick={() =>
                              toggleTodoMutation.mutate({ id: todo.id, done: !todo.done })
                            }
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                "flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
                                todo.done
                                  ? "bg-muted text-muted-foreground"
                                  : (TODO_ICON_TONES[todo.icon] ?? "bg-muted text-muted-foreground")
                              )}
                            >
                              {todo.icon}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  "block truncate text-sm font-medium",
                                  todo.done ? "text-muted-foreground line-through" : "text-foreground"
                                )}
                              >
                                {todo.title}
                              </span>
                              <span
                                className={cn(
                                  "mt-0.5 block truncate text-xs text-muted-foreground",
                                  todo.done && "line-through"
                                )}
                              >
                                {todo.detail}
                              </span>
                            </span>
                          </button>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            {todo.timeLabel}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex-row items-center gap-2.5">
              <CardTitle>热销商品</CardTitle>
              <Button
                type="button"
                variant="link"
                size="xs"
                data-testid="hot-products-manage"
                className="ml-auto h-auto p-0 text-xs"
                onClick={() => void navigate({ to: "/products" })}
              >
                商品管理 ›
              </Button>
            </CardHeader>
            <CardContent className="px-4 pt-2 pb-4">
              {dashboard.hotProducts.length === 0 ? (
                <EmptyState title="暂无热销商品" description="商品上架并产生销量后会显示在这里。" />
              ) : (
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead>商品</TableHead>
                      <TableHead>类目</TableHead>
                      <TableHead className="text-right">今日销量</TableHead>
                      <TableHead className="text-right">库存</TableHead>
                      <TableHead>状态</TableHead>
                      <TableHead className="text-right">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dashboard.hotProducts.map((product) => (
                      <TableRow
                        key={product.id}
                        data-testid="hot-product-row"
                        data-product-id={product.id}
                      >
                        <TableCell>
                          <p className="font-medium text-foreground">{product.name}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{product.skuLabel}</p>
                        </TableCell>
                        <TableCell>{product.category}</TableCell>
                        <TableCell className="text-right tabular-nums">{product.todaySales}</TableCell>
                        <TableCell className="text-right tabular-nums">{product.stockLabel}</TableCell>
                        <TableCell>
                          <Badge variant={hotProductStatusTone(product.status)}>{product.status}</Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="link"
                            size="xs"
                            data-testid="hot-product-edit"
                            className="h-auto p-0 text-xs"
                            onClick={() => void navigate({ to: "/products" })}
                          >
                            编辑
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
