import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  expectData,
  formatCents,
  messageOfError,
  todayUtcDate,
  type ExportBundle,
  type ReconciliationException
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { formatDateTimeValue } from "@/features/format"
import { NoticeAlert, errorNotice, successNotice, type Notice } from "@/features/notice"
import {
  exceptionKindLabels,
  reconciliationStatusLabels,
  reconciliationStatusTone
} from "@/lib/labels"

const Metric = ({ label, value }: { readonly label: string; readonly value: string }) => (
  <div className="rounded-lg border border-border bg-muted/30 px-3 py-2">
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className="mt-0.5 text-sm font-medium tabular-nums">{value}</p>
  </div>
)

const formatNullableCents = (cents: number | null): string =>
  cents === null ? "-" : formatCents(cents)

const parseDateStart = (date: string): number | undefined => {
  const trimmed = date.trim()
  if (trimmed === "") return undefined
  const ms = Date.parse(`${trimmed}T00:00:00Z`)
  return Number.isNaN(ms) ? undefined : ms
}

const exportSummary = (
  bundle: ExportBundle
): ReadonlyArray<{ readonly label: string; readonly count: number }> => [
  { label: "订单", count: bundle.orders.length },
  { label: "订单项", count: bundle.orderItems.length },
  { label: "支付", count: bundle.payments.length },
  { label: "退款", count: bundle.refunds.length },
  { label: "发货", count: bundle.shipments.length },
  { label: "账本交易", count: bundle.ledgerTransactions.length },
  { label: "账本分录", count: bundle.ledgerEntries.length },
  { label: "库存流水", count: bundle.inventoryMovements.length },
  { label: "渠道流水", count: bundle.channelTransactions.length }
]

const exceptionKindLabel = (exception: ReconciliationException): string =>
  exceptionKindLabels[exception.kind] ?? exception.kind

type ExportVariables = {
  readonly tenantId: string
  readonly fromMs: number | undefined
  readonly toMs: number | undefined
}

export const ReconciliationPage = () => {
  const queryClient = useQueryClient()
  const [runDate, setRunDate] = useState(() => todayUtcDate())
  const [reconciliationNotice, setReconciliationNotice] = useState<Notice | undefined>(undefined)
  const [selectedRunId, setSelectedRunId] = useState<string | undefined>(undefined)
  const [selectedTenantId, setSelectedTenantId] = useState("")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")
  const [exportNotice, setExportNotice] = useState<Notice | undefined>(undefined)
  const [exportBundle, setExportBundle] = useState<ExportBundle | undefined>(undefined)

  const runsQuery = useQuery({
    queryKey: ["platform", "reconciliation", "runs"],
    queryFn: async () =>
      expectData(await api.GET("/platform/reconciliation/runs", { params: { query: {} } }))
  })

  const detailQuery = useQuery({
    queryKey: ["platform", "reconciliation", "runs", selectedRunId],
    queryFn: async () => {
      if (selectedRunId === undefined) throw new Error("未选择对账记录")
      return expectData(
        await api.GET("/platform/reconciliation/runs/{runId}", {
          params: { path: { runId: selectedRunId } }
        })
      )
    },
    enabled: selectedRunId !== undefined
  })

  const tenantsQuery = useQuery({
    queryKey: ["platform", "tenants"],
    queryFn: async () => expectData(await api.GET("/platform/tenants"))
  })

  useEffect(() => {
    const list = tenantsQuery.data?.tenants
    if (list === undefined || list.length === 0) return
    setSelectedTenantId((previous) => {
      if (list.some((tenant) => tenant.id === previous)) return previous
      return list[0]?.id ?? ""
    })
  }, [tenantsQuery.data])

  const runMutation = useMutation({
    mutationFn: async (date: string) =>
      expectData(await api.POST("/platform/reconciliation/run", { body: { date } })),
    onSuccess: (data, date) => {
      const exceptionRuns = data.runs.filter((run) => run.status === "exceptions").length
      const suffix = exceptionRuns > 0 ? `，其中 ${exceptionRuns} 条存在异常` : ""
      setReconciliationNotice(
        successNotice(`已完成 ${date} 日终对账，生成 ${data.runs.length} 条对账记录${suffix}`)
      )
      void queryClient.invalidateQueries({ queryKey: ["platform", "reconciliation"] })
    },
    onError: (error) => setReconciliationNotice(errorNotice(messageOfError(error)))
  })

  const exportMutation = useMutation({
    mutationFn: async ({ tenantId, fromMs, toMs }: ExportVariables) => {
      const query: { from?: string; to?: string } = {}
      if (fromMs !== undefined) query.from = String(fromMs)
      if (toMs !== undefined) query.to = String(toMs)
      return expectData(
        await api.GET("/platform/tenants/{tenantId}/export", {
          params: { path: { tenantId }, query }
        })
      )
    },
    onSuccess: (data) => {
      setExportBundle(data)
      setExportNotice(successNotice(`已生成租户 ${data.tenantId} 的数据导出。`))
    },
    onError: (error) => setExportNotice(errorNotice(messageOfError(error)))
  })

  const runs = runsQuery.data?.runs ?? []
  const tenants = tenantsQuery.data?.tenants ?? []
  const detail = detailQuery.data

  const handleRun = () => {
    setReconciliationNotice(undefined)
    if (runDate.trim() === "") {
      setReconciliationNotice(errorNotice("请选择对账日期。"))
      return
    }
    if (parseDateStart(runDate) === undefined) {
      setReconciliationNotice(errorNotice("对账日期格式无效。"))
      return
    }
    runMutation.mutate(runDate.trim())
  }

  const handleExport = () => {
    setExportNotice(undefined)
    if (selectedTenantId === "") {
      setExportNotice(errorNotice("请选择要导出的租户。"))
      return
    }
    const fromMs = parseDateStart(fromDate)
    if (fromDate.trim() !== "" && fromMs === undefined) {
      setExportNotice(errorNotice("开始日期格式无效。"))
      return
    }
    const toMs = parseDateStart(toDate)
    if (toDate.trim() !== "" && toMs === undefined) {
      setExportNotice(errorNotice("结束日期格式无效。"))
      return
    }
    if (fromMs !== undefined && toMs !== undefined && fromMs > toMs) {
      setExportNotice(errorNotice("开始日期不能晚于结束日期。"))
      return
    }
    exportMutation.mutate({ tenantId: selectedTenantId, fromMs, toMs })
  }

  const handleDownload = () => {
    if (exportBundle === undefined) return
    const blob = new Blob([JSON.stringify(exportBundle, null, 2)], {
      type: "application/json"
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = `export-${exportBundle.tenantId}.json`
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="对账与导出" description="运行日终对账、查看差异明细并导出商户数据。" />

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">对账</h2>
            <p className="text-xs text-muted-foreground">
              按业务日期运行日终对账，同一天重复运行保持幂等。
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="对账日期" htmlFor="reconciliation-date-input">
              <Input
                id="reconciliation-date-input"
                type="date"
                data-testid="reconciliation-date-input"
                value={runDate}
                disabled={runMutation.isPending}
                onChange={(event) => setRunDate(event.target.value)}
              />
            </Field>
            <Button
              type="button"
              data-testid="reconciliation-run-button"
              disabled={runMutation.isPending}
              onClick={handleRun}
            >
              {runMutation.isPending ? "运行中…" : "运行日终对账"}
            </Button>
          </div>
        </div>
        <NoticeAlert notice={reconciliationNotice} />
        {runsQuery.isLoading ? (
          <LoadingState label="加载对账记录…" />
        ) : runsQuery.isError ? (
          <ErrorState
            message={messageOfError(runsQuery.error)}
            onRetry={() => void runsQuery.refetch()}
          />
        ) : runs.length === 0 ? (
          <EmptyState title="暂无对账记录" description="选择日期后运行日终对账以生成记录。" />
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>业务日期</TableHead>
                    <TableHead>租户</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>渠道净额</TableHead>
                    <TableHead>账本净额</TableHead>
                    <TableHead>订单净额</TableHead>
                    <TableHead>异常数</TableHead>
                    <TableHead>生成时间</TableHead>
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runs.map((run) => (
                    <TableRow
                      key={run.id}
                      data-testid="reconciliation-run-row"
                      data-run-id={run.id}
                    >
                      <TableCell className="whitespace-nowrap">{run.businessDate}</TableCell>
                      <TableCell className="font-mono text-xs">{run.tenantId}</TableCell>
                      <TableCell>
                        <Badge
                          data-testid="reconciliation-run-status"
                          variant={reconciliationStatusTone[run.status]}
                        >
                          {reconciliationStatusLabels[run.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatCents(run.channelNetCents)}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatCents(run.ledgerNetCents)}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatCents(run.ordersNetCents)}
                      </TableCell>
                      <TableCell className="tabular-nums">{run.exceptionCount}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTimeValue(run.createdAtMs)}
                      </TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="reconciliation-run-detail-button"
                          onClick={() => setSelectedRunId(run.id)}
                        >
                          查看明细
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {selectedRunId === undefined ? null : (
          <div data-testid="reconciliation-run-detail" className="flex flex-col gap-4">
            {detailQuery.isLoading ? (
              <LoadingState label="加载对账明细…" />
            ) : detailQuery.isError ? (
              <ErrorState
                message={messageOfError(detailQuery.error)}
                onRetry={() => void detailQuery.refetch()}
              />
            ) : detail === undefined ? null : (
              <>
                <Card>
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle>对账明细 · {detail.run.businessDate}</CardTitle>
                      <Badge variant={reconciliationStatusTone[detail.run.status]}>
                        {reconciliationStatusLabels[detail.run.status]}
                      </Badge>
                    </div>
                    <CardDescription>
                      租户 {detail.run.tenantId} · 对账记录 {detail.run.id} · 生成于{" "}
                      {formatDateTimeValue(detail.run.createdAtMs)}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Metric label="渠道净额" value={formatCents(detail.run.channelNetCents)} />
                    <Metric label="账本净额" value={formatCents(detail.run.ledgerNetCents)} />
                    <Metric label="订单净额" value={formatCents(detail.run.ordersNetCents)} />
                    <Metric label="异常数" value={String(detail.run.exceptionCount)} />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>结算预览</CardTitle>
                    <CardDescription>按当前结算周期计算的商户结算结果。</CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <Metric label="结算周期" value={detail.settlement.settlementCycle} />
                    <Metric label="业务日期" value={detail.settlement.businessDate} />
                    <Metric label="下次结算日" value={detail.settlement.nextSettlementDate} />
                    <Metric
                      label="商户净额"
                      value={formatCents(detail.settlement.merchantNetCents)}
                    />
                    <Metric
                      label="平台佣金"
                      value={formatCents(detail.settlement.commissionCents)}
                    />
                    <Metric
                      label="退款金额"
                      value={formatCents(detail.settlement.refundCents)}
                    />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>异常明细</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {detail.exceptions.length === 0 ? (
                      <EmptyState title="无异常" description="该日对账未发现异常。" />
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>异常类型</TableHead>
                            <TableHead>订单</TableHead>
                            <TableHead>渠道净额</TableHead>
                            <TableHead>账本净额</TableHead>
                            <TableHead>订单净额</TableHead>
                            <TableHead>详情</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {detail.exceptions.map((exception) => (
                            <TableRow key={exception.id}>
                              <TableCell>
                                <Badge variant="destructive">{exceptionKindLabel(exception)}</Badge>
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {exception.orderId}
                              </TableCell>
                              <TableCell className="tabular-nums">
                                {formatNullableCents(exception.channelNetCents)}
                              </TableCell>
                              <TableCell className="tabular-nums">
                                {formatNullableCents(exception.ledgerNetCents)}
                              </TableCell>
                              <TableCell className="tabular-nums">
                                {formatNullableCents(exception.ordersNetCents)}
                              </TableCell>
                              <TableCell className="max-w-72 text-xs text-muted-foreground">
                                {exception.detail}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-base font-semibold">数据导出</h2>
          <p className="text-xs text-muted-foreground">
            按租户与时间范围导出订单、支付、退款、履约、账本、库存与渠道流水。
          </p>
        </div>
        {tenantsQuery.isLoading ? (
          <LoadingState label="加载租户列表…" />
        ) : tenantsQuery.isError ? (
          <ErrorState
            message={messageOfError(tenantsQuery.error)}
            onRetry={() => void tenantsQuery.refetch()}
          />
        ) : tenants.length === 0 ? (
          <EmptyState title="暂无租户" description="没有可导出的租户。" />
        ) : (
          <>
            <Card>
              <CardContent className="flex flex-col gap-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="租户" htmlFor="export-tenant-select">
                    <Select
                      id="export-tenant-select"
                      data-testid="export-tenant-select"
                      value={selectedTenantId}
                      disabled={exportMutation.isPending}
                      onChange={(event) => setSelectedTenantId(event.target.value)}
                    >
                      {tenants.map((tenant) => (
                        <option key={tenant.id} value={tenant.id}>
                          {tenant.name}（{tenant.slug}）
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="开始日期（可选）" htmlFor="export-from-input">
                    <Input
                      id="export-from-input"
                      type="date"
                      data-testid="export-from-input"
                      value={fromDate}
                      disabled={exportMutation.isPending}
                      onChange={(event) => setFromDate(event.target.value)}
                    />
                  </Field>
                  <Field label="结束日期（可选）" htmlFor="export-to-input">
                    <Input
                      id="export-to-input"
                      type="date"
                      data-testid="export-to-input"
                      value={toDate}
                      disabled={exportMutation.isPending}
                      onChange={(event) => setToDate(event.target.value)}
                    />
                  </Field>
                </div>
                <div>
                  <Button
                    type="button"
                    data-testid="export-run-button"
                    disabled={exportMutation.isPending}
                    onClick={handleExport}
                  >
                    {exportMutation.isPending ? "生成中…" : "生成导出"}
                  </Button>
                </div>
              </CardContent>
            </Card>
            <NoticeAlert notice={exportNotice} />
            {exportBundle === undefined ? null : (
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>导出结果 · {exportBundle.tenantId}</CardTitle>
                      <CardDescription>
                        生成时间 {formatDateTimeValue(exportBundle.generatedAtMs)}
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      data-testid="export-download-button"
                      onClick={handleDownload}
                    >
                      下载 JSON
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {exportSummary(exportBundle).map((item) => (
                    <Metric key={item.label} label={item.label} value={String(item.count)} />
                  ))}
                </CardContent>
              </Card>
            )}
          </>
        )}
      </section>
    </div>
  )
}
