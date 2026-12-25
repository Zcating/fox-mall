import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Bell, Loader2, Printer, RefreshCw } from "lucide-react"
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Progress,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  expectData,
  useToast,
  type CompletenessDept,
  type CompletenessItem,
  type CompletenessView
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { localizeTenantError } from "@/lib/error-text"
import type { BadgeTone } from "@/lib/labels"
import { formatLocalDateTime } from "@/lib/merchant-format"

const COMPLETENESS_QUERY_KEY = ["merchant", "completeness"] as const

const KPI_ACCENTS = ["bg-blue-600", "bg-teal-500", "bg-amber-500", "bg-violet-500"] as const

const toMs = (value: number | string | null | undefined): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const progressTone = (pct: number): string =>
  pct >= 95 ? "bg-blue-600" : pct >= 88 ? "bg-teal-500" : "bg-amber-500"

const statusTone = (status: string): BadgeTone => {
  if (status === "待补充") return "warning"
  if (status === "已补充" || status === "已完成") return "success"
  return "secondary"
}

const isPendingStatus = (status: string): boolean => status !== "已完成" && status !== "已补充"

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

export const CompletenessPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [deptFilter, setDeptFilter] = useState("")
  const [statusFilter, setStatusFilter] = useState("")

  const completenessQuery = useQuery({
    queryKey: COMPLETENESS_QUERY_KEY,
    queryFn: async () => expectData(await api.GET("/merchant/ops/completeness"))
  })

  const remindMutation = useMutation({
    mutationFn: async (input: {
      readonly ids: ReadonlyArray<string>
      readonly title: string
      readonly description: string
    }) => {
      let latest: CompletenessView | undefined
      for (const id of input.ids) {
        latest = expectData(
          await api.POST("/merchant/ops/completeness/{id}/remind", { params: { path: { id } } })
        )
      }
      return { latest, input }
    },
    onSuccess: (result) => {
      if (result.latest !== undefined) {
        queryClient.setQueryData(COMPLETENESS_QUERY_KEY, result.latest)
      }
      void queryClient.invalidateQueries({ queryKey: COMPLETENESS_QUERY_KEY })
      toast({
        title: result.input.title,
        description: result.input.description,
        tone: "success"
      })
    },
    onError: (error) => {
      void queryClient.invalidateQueries({ queryKey: COMPLETENESS_QUERY_KEY })
      toast({ title: "提醒失败", description: localizeTenantError(error), tone: "error" })
    }
  })

  const view = completenessQuery.data
  const items = view?.items ?? []
  const departments = [
    ...new Set([...(view?.depts ?? []).map((dept) => dept.dept), ...items.map((item) => item.dept)])
  ]
  const statuses = [...new Set(items.map((item) => item.status))]
  const activeDeptFilter = departments.includes(deptFilter) ? deptFilter : ""
  const activeStatusFilter = statuses.includes(statusFilter) ? statusFilter : ""
  const filteredItems = items.filter(
    (item) =>
      (activeDeptFilter === "" || item.dept === activeDeptFilter) &&
      (activeStatusFilter === "" || item.status === activeStatusFilter)
  )
  const filtersActive = activeDeptFilter !== "" || activeStatusFilter !== ""

  const handleRefresh = async () => {
    const result = await completenessQuery.refetch()
    if (result.isError) {
      toast({ title: "刷新失败", description: localizeTenantError(result.error), tone: "error" })
      return
    }
    toast({ title: "已刷新完整度统计", tone: "success" })
  }

  const remindItems = (ids: ReadonlyArray<string>, title: string, description: string) => {
    if (ids.length === 0) {
      toast({ title: "该部门暂无待补事项", tone: "default" })
      return
    }
    remindMutation.mutate({ ids, title, description })
  }

  const handleDeptRemind = (dept: CompletenessDept, ids: ReadonlyArray<string>) => {
    remindItems(ids, `已提醒「${dept.dept}」待补资料`, `共 ${ids.length} 项 · 责任人：${dept.owner}`)
  }

  const handleItemRemind = (item: CompletenessItem) => {
    remindItems([item.id], `已提醒责任人 ${item.owner}`, `${item.dept} · ${item.item}`)
  }

  return (
    <div data-testid="page-completeness">
      <PageHeader
        title="资料完整度"
        description="按部门汇总档案、合同、证照、单据齐全情况，定位待补资料与责任人 · 数据与各台账同源"
        actions={
          <>
            <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
              <Printer className="size-4" strokeWidth={1.7} />
              打印
            </Button>
            <Button
              type="button"
              data-testid="completeness-refresh"
              disabled={completenessQuery.isFetching}
              onClick={() => void handleRefresh()}
            >
              <RefreshCw
                className={cn("size-4", completenessQuery.isFetching && "animate-spin")}
                strokeWidth={1.7}
              />
              刷新统计
            </Button>
          </>
        }
      />

      {completenessQuery.isPending ? (
        <LoadingState label="正在加载资料完整度…" />
      ) : completenessQuery.isError ? (
        <ErrorState
          message={localizeTenantError(completenessQuery.error)}
          onRetry={() => void completenessQuery.refetch()}
        />
      ) : view === undefined ? null : (
        <div className="flex flex-col gap-4">
          <KpiCards metrics={view.kpis} />

          {view.depts.length === 0 ? (
            <EmptyState title="暂无部门完整度数据" description="各部门录入资料后会自动汇总到这里。" />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {view.depts.map((dept) => {
                const deptPendingIds = items
                  .filter((item) => item.dept === dept.dept && isPendingStatus(item.status))
                  .map((item) => item.id)
                const remindTimes = items
                  .filter((item) => item.dept === dept.dept)
                  .map((item) => toMs(item.lastRemindedAtMs))
                  .filter((ms): ms is number => ms !== null)
                const latestRemindMs = remindTimes.length === 0 ? null : Math.max(...remindTimes)
                const deptReminding =
                  remindMutation.isPending &&
                  remindMutation.variables?.ids.some((id) => deptPendingIds.includes(id)) === true
                return (
                  <Card key={dept.id} className="p-4" data-testid="completeness-dept-card" data-dept-id={dept.id}>
                    <div className="flex items-center gap-1.5">
                      <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                        {dept.dept}
                      </h3>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        data-testid="completeness-dept-remind"
                        data-dept-id={dept.id}
                        className="h-6 shrink-0 gap-1 px-1.5 text-xs text-primary"
                        disabled={deptPendingIds.length === 0 || remindMutation.isPending}
                        onClick={() => handleDeptRemind(dept, deptPendingIds)}
                      >
                        {deptReminding ? (
                          <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                        ) : (
                          <Bell className="size-3.5" strokeWidth={1.7} />
                        )}
                        提醒
                      </Button>
                      <Badge variant={dept.pendingCount === 0 ? "success" : "warning"}>
                        待补 {dept.pendingCount}
                      </Badge>
                    </div>
                    <div className="mt-2.5 flex items-center gap-2.5">
                      <Progress
                        value={dept.metricPct}
                        className="h-1.5 flex-1"
                        indicatorClassName={progressTone(dept.metricPct)}
                      />
                      <span className="w-10 shrink-0 text-right text-sm font-bold tabular-nums text-foreground">
                        {dept.metricPct}%
                      </span>
                    </div>
                    <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
                      共 {dept.totalCount} 条记录 · 责任人：{dept.owner}
                    </p>
                    {latestRemindMs === null ? null : (
                      <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                        最近提醒：{formatLocalDateTime(latestRemindMs)}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-col">
                      {dept.items.length === 0 ? (
                        <p className="py-1.5 text-xs text-muted-foreground">暂无缺漏事项</p>
                      ) : (
                        dept.items.map((item, index) => (
                          <div
                            key={`${dept.id}-${index}`}
                            className="flex items-center gap-2 border-b border-border py-1.5 last:border-0"
                          >
                            <span
                              aria-hidden="true"
                              className="flex size-5 shrink-0 items-center justify-center rounded-md bg-amber-500/15 text-[11px] font-semibold text-amber-700"
                            >
                              !
                            </span>
                            <span className="min-w-0 flex-1 text-xs leading-snug text-foreground/80">
                              {item}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </Card>
                )
              })}
            </div>
          )}

          <Card>
            <CardHeader className="flex-row flex-wrap items-center gap-2.5">
              <CardTitle>待补资料明细</CardTitle>
              <span className="text-xs text-muted-foreground">按责任人跟进，补充后自动更新完整度</span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Select
                  aria-label="按部门筛选"
                  data-testid="completeness-dept-filter"
                  className="h-8 w-auto min-w-[7.5rem] text-xs"
                  value={activeDeptFilter}
                  onChange={(event) => setDeptFilter(event.target.value)}
                >
                  <option value="">全部部门</option>
                  {departments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="按状态筛选"
                  data-testid="completeness-status-filter"
                  className="h-8 w-auto min-w-[6.5rem] text-xs"
                  value={activeStatusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                >
                  <option value="">全部状态</option>
                  {statuses.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </Select>
              </div>
            </CardHeader>
            <CardContent className="px-4 pt-3 pb-4">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead>部门</TableHead>
                    <TableHead>缺漏事项</TableHead>
                    <TableHead>责任人</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead className="text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredItems.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-8 text-center text-xs text-muted-foreground">
                        {filtersActive ? (
                          <span className="inline-flex flex-wrap items-center justify-center gap-2">
                            当前筛选条件下暂无待补事项
                            <Button
                              type="button"
                              variant="link"
                              size="xs"
                              className="h-auto p-0 text-xs"
                              onClick={() => {
                                setDeptFilter("")
                                setStatusFilter("")
                              }}
                            >
                              清除筛选
                            </Button>
                          </span>
                        ) : (
                          "暂无待补资料"
                        )}
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredItems.map((item) => {
                      const remindedMs = toMs(item.lastRemindedAtMs)
                      const itemReminding =
                        remindMutation.isPending &&
                        remindMutation.variables?.ids.includes(item.id) === true
                      return (
                        <TableRow key={item.id} data-testid="completeness-row" data-item-id={item.id}>
                          <TableCell className="font-medium whitespace-nowrap text-foreground">
                            {item.dept}
                          </TableCell>
                          <TableCell>
                            <p className="text-foreground">{item.item}</p>
                            {remindedMs === null ? null : (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                最近提醒 {formatLocalDateTime(remindedMs)}
                              </p>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {item.owner}
                          </TableCell>
                          <TableCell>
                            <Badge variant={statusTone(item.status)}>{item.status}</Badge>
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            <span className="inline-flex items-center justify-end gap-3">
                              <Button
                                type="button"
                                variant="link"
                                size="xs"
                                data-testid="completeness-goto"
                                className="h-auto p-0 text-xs"
                                onClick={() =>
                                  toast({
                                    title: `已打开「${item.dept}」对应台账并定位缺漏项`,
                                    tone: "default"
                                  })
                                }
                              >
                                去补充
                              </Button>
                              <Button
                                type="button"
                                variant="link"
                                size="xs"
                                data-testid="completeness-remind"
                                className="h-auto p-0 text-xs"
                                disabled={remindMutation.isPending}
                                onClick={() => handleItemRemind(item)}
                              >
                                {itemReminding ? (
                                  <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                                ) : null}
                                提醒
                              </Button>
                            </span>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>完整度口径</CardTitle>
            </CardHeader>
            <CardContent className="pt-3">
              <p className="text-[13px] leading-7 text-foreground/80">{view.note}</p>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
