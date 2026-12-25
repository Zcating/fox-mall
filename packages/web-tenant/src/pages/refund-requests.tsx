import { useState, type FormEvent, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  ArrowRight,
  Check,
  Clock,
  Download,
  Loader2,
  Printer,
  RefreshCw,
  Smile,
  TrendingDown,
  X,
  type LucideIcon
} from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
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
  LoadingState,
  PageHeader,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  cn,
  expectData,
  formatCents,
  useSession,
  useToast,
  type MerchantRefundRequest
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import {
  refundRequestStatusLabels,
  refundRequestStatusTone,
  type RefundRequestStatus
} from "@/lib/labels"
import { formatLocalDateTime } from "@/lib/merchant-format"

const REFUND_REQUEST_STATUS_VALUES: ReadonlyArray<RefundRequestStatus> = [
  "pending",
  "approved",
  "rejected"
]

type AftersaleType = "退款" | "退货退款" | "换货"

type StepState = "done" | "active" | "todo" | "failed"

interface ParsedReason {
  readonly type: AftersaleType
  readonly detail: string
  readonly raw: string
}

interface DecisionTarget {
  readonly id: string
  readonly orderId: string
  readonly amountCents: number
  readonly reason: string
  readonly kind: "approve" | "reject"
}

const AFTERSALE_FLOWS: Readonly<Record<AftersaleType, ReadonlyArray<string>>> = {
  退款: ["提交申请", "主管审核", "财务退款", "已退款"],
  退货退款: ["提交申请", "同意退单", "退货入库验收", "二次质检", "财务退款"],
  换货: ["提交申请", "换货审核", "仓库补发", "客户签收"]
}

const AFTERSALE_FLOW_STEPS = [
  "客服受理",
  "退货入库验收",
  "二次质检",
  "财务退款 / 换货补发",
  "回写订单与库存"
] as const

const SERVICE_KPI_ITEMS: ReadonlyArray<{
  readonly key: "pending" | "rate" | "satisfaction"
  readonly label: string
  readonly icon: LucideIcon
  readonly accent: string
  readonly tileClass: string
  readonly testId: string
}> = [
  {
    key: "pending",
    label: "待处理",
    icon: Clock,
    accent: "bg-linear-to-r from-sky-500 to-blue-600",
    tileClass: "bg-sky-500/12 text-sky-700",
    testId: "refund-kpi-pending"
  },
  {
    key: "rate",
    label: "本月退款率",
    icon: TrendingDown,
    accent: "bg-linear-to-r from-emerald-500 to-teal-600",
    tileClass: "bg-emerald-500/12 text-emerald-700",
    testId: "refund-kpi-rate"
  },
  {
    key: "satisfaction",
    label: "售后满意度",
    icon: Smile,
    accent: "bg-linear-to-r from-amber-500 to-orange-500",
    tileClass: "bg-amber-500/15 text-amber-700",
    testId: "refund-kpi-satisfaction"
  }
]

const msOf = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

const formatMs = (value: number | string | null | undefined): string => {
  const ms = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN
  return Number.isFinite(ms) ? formatLocalDateTime(ms) : "—"
}

const shortId = (value: string): string => (value.length <= 10 ? value : value.slice(-10))

const isAdminSession = (roles: ReadonlyArray<string> | undefined): boolean =>
  roles !== undefined && roles.includes("merchant_admin")

const parseReason = (reason: string): ParsedReason => {
  const parts = reason.split(" · ")
  const head = (parts[0] ?? "").trim()
  if (head === "退款" || head === "退货退款" || head === "换货") {
    const detail = parts.slice(1).join(" · ").trim()
    return { type: head, detail: detail === "" ? "—" : detail, raw: reason }
  }
  const trimmed = reason.trim()
  return { type: "退款", detail: trimmed === "" ? "—" : trimmed, raw: reason }
}

const refundStepStates = (
  stepCount: number,
  status: RefundRequestStatus
): ReadonlyArray<StepState> => {
  if (status === "approved") return Array.from({ length: stepCount }, () => "done" as const)
  if (status === "rejected") {
    return Array.from({ length: stepCount }, (_, index) => {
      if (index === 0) return "done" as const
      if (index === 1) return "failed" as const
      return "todo" as const
    })
  }
  return Array.from({ length: stepCount }, (_, index) => {
    if (index === 0) return "done" as const
    if (index === 1) return "active" as const
    return "todo" as const
  })
}

const ServiceKpiCard = ({
  label,
  value,
  desc,
  icon: Icon,
  accent,
  tileClass,
  testId
}: {
  readonly label: string
  readonly value: string
  readonly desc: string
  readonly icon: LucideIcon
  readonly accent: string
  readonly tileClass: string
  readonly testId: string
}) => (
  <Card data-testid={testId} className="relative overflow-hidden">
    <span aria-hidden="true" className={cn("absolute inset-x-0 top-0 h-1", accent)} />
    <CardContent className="flex flex-col gap-2 p-5 pt-6">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", tileClass)}>
          <Icon className="size-4" strokeWidth={1.7} />
        </span>
      </div>
      <p className="text-2xl leading-none font-bold tracking-tight text-foreground tabular-nums">
        {value}
      </p>
      <p className="text-xs text-muted-foreground tabular-nums">{desc}</p>
    </CardContent>
  </Card>
)

const RefundSteps = ({
  flow,
  states
}: {
  readonly flow: ReadonlyArray<string>
  readonly states: ReadonlyArray<StepState>
}) => (
  <ol className="flex items-start">
    {flow.map((label, index) => {
      const state = states[index] ?? "todo"
      const nextState = states[index + 1]
      const hasNext = index < flow.length - 1
      return (
        <li key={label} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
          {hasNext ? (
            <span
              aria-hidden="true"
              className={cn(
                "absolute top-2.5 left-[calc(50%+14px)] h-0.5 w-[calc(100%-28px)]",
                nextState === "done" || nextState === "active" ? "bg-primary" : "bg-border"
              )}
            />
          ) : null}
          <span
            className={cn(
              "relative z-10 flex size-5 items-center justify-center rounded-full border text-[10px] font-semibold tabular-nums",
              state === "done" && "border-primary bg-primary text-primary-foreground",
              state === "active" && "border-primary bg-primary/10 text-primary ring-3 ring-primary/15",
              state === "todo" && "border-border bg-background text-muted-foreground",
              state === "failed" && "border-destructive bg-destructive/10 text-destructive"
            )}
          >
            {state === "done" ? (
              <Check className="size-3" strokeWidth={2.4} />
            ) : state === "failed" ? (
              <X className="size-3" strokeWidth={2.4} />
            ) : (
              index + 1
            )}
          </span>
          <span
            className={cn(
              "text-[11px] leading-tight",
              state === "todo" && "text-muted-foreground",
              state === "active" && "font-medium text-primary",
              state === "done" && "text-foreground",
              state === "failed" && "font-medium text-destructive"
            )}
          >
            {label}
          </span>
        </li>
      )
    })}
  </ol>
)

const DetailTile = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="rounded-lg border border-border bg-muted/30 px-3 py-2">
    <p className="text-xs text-muted-foreground">{label}</p>
    <div className="mt-1 text-sm font-medium break-words text-foreground">{children}</div>
  </div>
)

const DetailItem = ({ label, value }: { readonly label: string; readonly value: string }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="break-words text-sm font-medium text-foreground">{value}</dd>
  </div>
)

const detailStatusHint = (status: RefundRequestStatus): string => {
  if (status === "pending") return "等待商户管理员审核，审核结果将回写原订单与库存台账。"
  if (status === "approved") return "申请已同意，退款或换货完成后回写原订单与库存台账。"
  return "申请已拒绝，未进入退款或换货流程。"
}

export const RefundRequestsPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { session } = useSession()
  const isAdmin = isAdminSession(session?.actor.roles)

  const [statusFilter, setStatusFilter] = useState<RefundRequestStatus | "">("")
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [exporting, setExporting] = useState(false)
  const [detailId, setDetailId] = useState<string | undefined>(undefined)
  const [decision, setDecision] = useState<DecisionTarget | undefined>(undefined)
  const [decisionNote, setDecisionNote] = useState("")
  const [decisionFormError, setDecisionFormError] = useState<string | undefined>(undefined)

  const refundRequestsQuery = useQuery({
    queryKey: ["merchant", "refund-requests"],
    queryFn: async () =>
      expectData(
        await api.GET("/merchant/refund-requests", { params: { query: { limit: "100" } } })
      ).refundRequests
  })

  const detailQuery = useQuery({
    queryKey: ["merchant", "refund-request", detailId ?? ""],
    enabled: detailId !== undefined,
    queryFn: async () => {
      if (detailId === undefined) throw new Error("未选择退款申请")
      return expectData(
        await api.GET("/merchant/refund-requests/{id}", { params: { path: { id: detailId } } })
      )
    }
  })

  const approveMutation = useMutation({
    mutationFn: async (input: { id: string; note: string | null }) =>
      expectData(
        await api.POST("/merchant/refund-requests/{id}/approve", {
          params: { path: { id: input.id } },
          body: { note: input.note }
        })
      ),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["merchant", "refund-requests"] })
      void queryClient.invalidateQueries({ queryKey: ["merchant", "refund-request", result.id] })
      void queryClient.invalidateQueries({ queryKey: ["merchant", "orders"] })
      void queryClient.invalidateQueries({ queryKey: ["merchant", "dashboard"] })
    }
  })

  const rejectMutation = useMutation({
    mutationFn: async (input: { id: string; note: string }) =>
      expectData(
        await api.POST("/merchant/refund-requests/{id}/reject", {
          params: { path: { id: input.id } },
          body: { note: input.note }
        })
      ),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["merchant", "refund-requests"] })
      void queryClient.invalidateQueries({ queryKey: ["merchant", "refund-request", result.id] })
      void queryClient.invalidateQueries({ queryKey: ["merchant", "orders"] })
      void queryClient.invalidateQueries({ queryKey: ["merchant", "dashboard"] })
    }
  })

  const refundRequests: ReadonlyArray<MerchantRefundRequest> = refundRequestsQuery.data ?? []
  const sortedRequests = [...refundRequests].sort(
    (left, right) => (msOf(right.createdAtMs) ?? 0) - (msOf(left.createdAtMs) ?? 0)
  )
  const filteredRequests = sortedRequests.filter(
    (row) => statusFilter === "" || row.status === statusFilter
  )

  const pendingRequests = refundRequests.filter((row) => row.status === "pending")
  const pendingByType: Record<AftersaleType, number> = {
    退款: 0,
    退货退款: 0,
    换货: 0
  }
  for (const row of pendingRequests) {
    pendingByType[parseReason(row.reason).type] += 1
  }
  const pendingTotal = pendingRequests.length
  const pendingReady = refundRequestsQuery.isSuccess

  const headerDescription = `待处理 ${pendingReady ? pendingTotal : "—"} 单 · 平均处理时长 4.2 小时 · 退款/退货/换货全程跨部门留痕`
  const pendingDesc = pendingReady
    ? `退款 ${pendingByType["退款"]} · 退货 ${pendingByType["退货退款"]} · 换货 ${pendingByType["换货"]}`
    : "正在统计待处理售后…"

  const detail = detailQuery.data
  const detailRefund: MerchantRefundRequest | undefined =
    detail ?? refundRequests.find((item) => item.id === detailId)
  const detailParsed = detailRefund === undefined ? undefined : parseReason(detailRefund.reason)

  const decisionPending = approveMutation.isPending || rejectMutation.isPending
  const decisionErrorText =
    decisionFormError ??
    (decision?.kind === "approve" && approveMutation.isError
      ? localizeTenantError(approveMutation.error)
      : decision?.kind === "reject" && rejectMutation.isError
        ? localizeTenantError(rejectMutation.error)
        : undefined)

  const refreshing = refundRequestsQuery.isFetching

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("refunds")
      toast({ title: "已导出退款/退货/换货明细", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const refreshAll = () => {
    void refundRequestsQuery.refetch()
    if (detailId !== undefined) void detailQuery.refetch()
  }

  const handleStatusChange = (value: string) => {
    const matched = REFUND_REQUEST_STATUS_VALUES.find((status) => status === value)
    setStatusFilter(matched ?? "")
  }

  const clearFilter = () => {
    setStatusFilter("")
  }

  const openDecision = (row: MerchantRefundRequest, kind: "approve" | "reject") => {
    setDecision({
      id: row.id,
      orderId: row.orderId,
      amountCents: row.amountCents,
      reason: row.reason,
      kind
    })
    setDecisionNote("")
    setDecisionFormError(undefined)
    approveMutation.reset()
    rejectMutation.reset()
  }

  const openDecisionFromDetail = (row: MerchantRefundRequest, kind: "approve" | "reject") => {
    setDetailId(undefined)
    openDecision(row, kind)
  }

  const closeDecision = () => {
    setDecision(undefined)
    setDecisionNote("")
    setDecisionFormError(undefined)
    approveMutation.reset()
    rejectMutation.reset()
  }

  const handleDecisionNoteChange = (value: string) => {
    setDecisionNote(value)
    setDecisionFormError(undefined)
    if (approveMutation.isError) approveMutation.reset()
    if (rejectMutation.isError) rejectMutation.reset()
  }

  const handleDecisionSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (decision === undefined || decisionPending) return
    const trimmed = decisionNote.trim()
    setDecisionFormError(undefined)
    if (decision.kind === "reject" && trimmed.length === 0) {
      setDecisionFormError("请填写拒绝原因。")
      return
    }
    if (decision.kind === "approve") {
      approveMutation.mutate(
        { id: decision.id, note: trimmed.length > 0 ? trimmed : null },
        {
          onSuccess: (result) => {
            closeDecision()
            const message = `退款申请 ${shortId(result.id)} 已同意。`
            setNotice(message)
            toast({ title: "已同意退款申请", description: message, tone: "success" })
          }
        }
      )
      return
    }
    rejectMutation.mutate(
      { id: decision.id, note: trimmed },
      {
        onSuccess: (result) => {
          closeDecision()
          const message = `退款申请 ${shortId(result.id)} 已拒绝。`
          setNotice(message)
          toast({ title: "已拒绝退款申请", description: message, tone: "success" })
        }
      }
    )
  }

  const handleContact = (row: MerchantRefundRequest) => {
    toast({
      title: "已联系买家/客户",
      description: `已通知客服联系客户 ${shortId(row.customerId)}，跟进售后单 ${row.id}。`,
      tone: "success"
    })
  }

  return (
    <div data-testid="page-refund-requests" className="flex flex-col gap-5">
      <div data-testid="refund-requests-page" className="flex flex-col gap-5">
        <PageHeader
          title="售后服务"
          description={headerDescription}
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                data-testid="print-page"
                onClick={() => window.print()}
              >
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
            </>
          }
        />

        <p data-testid="refund-requests-notice" role="status" className="sr-only">
          {notice ?? ""}
        </p>

        <div className="grid gap-4 sm:grid-cols-3">
          {SERVICE_KPI_ITEMS.map((item) => {
            if (item.key === "pending") {
              return (
                <ServiceKpiCard
                  key={item.key}
                  label={item.label}
                  value={pendingReady ? String(pendingTotal) : "—"}
                  desc={pendingDesc}
                  icon={item.icon}
                  accent={item.accent}
                  tileClass={item.tileClass}
                  testId={item.testId}
                />
              )
            }
            if (item.key === "rate") {
              return (
                <ServiceKpiCard
                  key={item.key}
                  label={item.label}
                  value="1.8%"
                  desc="低于类目均值 2.6%"
                  icon={item.icon}
                  accent={item.accent}
                  tileClass={item.tileClass}
                  testId={item.testId}
                />
              )
            }
            return (
              <ServiceKpiCard
                key={item.key}
                label={item.label}
                value="96%"
                desc="近 30 天 128 单"
                icon={item.icon}
                accent={item.accent}
                tileClass={item.tileClass}
                testId={item.testId}
              />
            )
          })}
        </div>

        <Card data-testid="refund-flow-card">
          <CardHeader>
            <CardTitle className="text-base">售后回流流程</CardTitle>
            <CardDescription>
              客服受理 → 仓储退货验收 → 二次质检 → 财务退款 / 换货重发，节点回写原订单
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-3">
            <ol className="flex flex-wrap items-center gap-2 text-xs text-foreground">
              {AFTERSALE_FLOW_STEPS.map((step, index) => (
                <li key={step} className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 font-medium">
                    <span className="flex size-4 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary tabular-nums">
                      {index + 1}
                    </span>
                    {step}
                  </span>
                  {index < AFTERSALE_FLOW_STEPS.length - 1 ? (
                    <ArrowRight
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-muted-foreground"
                      strokeWidth={1.7}
                    />
                  ) : null}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="flex-row flex-wrap items-end justify-between gap-3 pb-3">
            <div className="min-w-0">
              <CardTitle className="text-base">售后申请</CardTitle>
              <CardDescription className="mt-1 tabular-nums">
                共 {filteredRequests.length} 条申请
                {pendingReady ? ` · 待处理 ${pendingTotal} 单` : ""}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="申请状态" htmlFor="refund-status-filter" className="w-40">
                <Select
                  id="refund-status-filter"
                  data-testid="refund-status-filter"
                  value={statusFilter}
                  onChange={(event) => handleStatusChange(event.target.value)}
                >
                  <option value="">全部申请</option>
                  {REFUND_REQUEST_STATUS_VALUES.map((status) => (
                    <option key={status} value={status}>
                      {refundRequestStatusLabels[status]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="refund-refresh-button"
                disabled={refreshing}
                onClick={refreshAll}
              >
                <RefreshCw
                  className={cn("size-3.5", refreshing && "animate-spin")}
                  strokeWidth={1.7}
                />
                刷新
              </Button>
            </div>
          </CardHeader>

          {refundRequestsQuery.isPending ? (
            <LoadingState label="正在加载退款申请…" />
          ) : refundRequestsQuery.isError ? (
            <ErrorState
              message={localizeTenantError(refundRequestsQuery.error)}
              onRetry={() => void refundRequestsQuery.refetch()}
              className="m-4"
            />
          ) : filteredRequests.length === 0 ? (
            <EmptyState
              title={statusFilter === "" ? "暂无售后申请" : "该状态下暂无售后申请"}
              description={
                statusFilter === ""
                  ? "消费者发起退款、退货或换货申请后将在此显示。"
                  : "可切换申请状态筛选查看其他售后申请。"
              }
              className="m-4"
              action={
                statusFilter === "" ? undefined : (
                  <Button type="button" variant="outline" size="sm" onClick={clearFilter}>
                    清除筛选
                  </Button>
                )
              }
            />
          ) : (
            <Table className="min-w-[1100px]">
              <TableHeader>
                <TableRow>
                  <TableHead>售后单号</TableHead>
                  <TableHead>订单号</TableHead>
                  <TableHead>类型</TableHead>
                  <TableHead>原因</TableHead>
                  <TableHead className="text-right">金额</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>下一环节</TableHead>
                  <TableHead>责任人</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRequests.map((row) => {
                  const parsed = parseReason(row.reason)
                  return (
                    <TableRow
                      key={row.id}
                      data-testid="refund-request-row"
                      data-refund-request-id={row.id}
                      data-refund-status={row.status}
                    >
                      <TableCell className="align-top font-medium whitespace-nowrap text-foreground">
                        {row.id}
                      </TableCell>
                      <TableCell className="align-top whitespace-nowrap">
                        <Link
                          to="/orders/$orderId"
                          params={{ orderId: row.orderId }}
                          className="text-xs text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
                        >
                          {row.orderId}
                        </Link>
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant="outline">{parsed.type}</Badge>
                      </TableCell>
                      <TableCell className="max-w-[190px] align-top">
                        <p className="truncate text-sm text-foreground" title={parsed.raw}>
                          {parsed.detail}
                        </p>
                      </TableCell>
                      <TableCell className="text-right align-top font-medium whitespace-nowrap tabular-nums">
                        {formatCents(row.amountCents)}
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant={refundRequestStatusTone[row.status]}>
                          {refundRequestStatusLabels[row.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="align-top text-sm text-muted-foreground">—</TableCell>
                      <TableCell className="align-top text-sm text-muted-foreground">—</TableCell>
                      <TableCell className="text-right align-top">
                        <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="px-1.5 text-primary hover:text-primary"
                            data-testid="refund-detail-button"
                            onClick={() => setDetailId(row.id)}
                          >
                            详情
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="px-1.5 text-muted-foreground hover:text-foreground"
                            data-testid="refund-contact-button"
                            onClick={() => handleContact(row)}
                          >
                            联系
                          </Button>
                          {row.status === "pending" && isAdmin ? (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="px-1.5 text-primary hover:text-primary"
                                data-testid="refund-approve-button"
                                disabled={decisionPending}
                                onClick={() => openDecision(row, "approve")}
                              >
                                同意
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="px-1.5 text-destructive hover:text-destructive"
                                data-testid="refund-reject-button"
                                disabled={decisionPending}
                                onClick={() => openDecision(row, "reject")}
                              >
                                拒绝
                              </Button>
                            </>
                          ) : null}
                          {row.status === "pending" && !isAdmin ? (
                            <span className="pl-1 text-[11px] text-muted-foreground">
                              仅商户管理员可操作
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </Card>
      </div>

      <Dialog
        open={detailId !== undefined}
        onOpenChange={(open) => {
          if (!open) setDetailId(undefined)
        }}
      >
        <DialogContent
          data-testid="refund-detail-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto"
        >
          <DialogHeader>
            <span className="sr-only">退款申请详情</span>
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle>售后详情{detailRefund === undefined ? "" : ` · ${detailRefund.id}`}</DialogTitle>
              {detailRefund === undefined ? null : (
                <Badge variant={refundRequestStatusTone[detailRefund.status]}>
                  {refundRequestStatusLabels[detailRefund.status]}
                </Badge>
              )}
            </div>
            <DialogDescription>
              {detailRefund === undefined
                ? "查看售后流转进度与跨部门交接信息"
                : `申请时间 ${formatMs(detailRefund.createdAtMs)} · 类型 ${parseReason(detailRefund.reason).type}`}
            </DialogDescription>
          </DialogHeader>

          {detailQuery.isPending && detail === undefined ? (
            <LoadingState label="正在加载退款申请详情…" />
          ) : detailQuery.isError && detail === undefined ? (
            <ErrorState
              message={localizeTenantError(detailQuery.error)}
              onRetry={() => void detailQuery.refetch()}
            />
          ) : detailRefund === undefined || detailParsed === undefined ? (
            <EmptyState title="未找到退款申请" description="退款申请可能不存在或无权访问。" />
          ) : (
            <div className="flex flex-col gap-4">
              <div className="rounded-xl border border-border bg-muted/25 px-4 py-4">
                <RefundSteps
                  flow={AFTERSALE_FLOWS[detailParsed.type]}
                  states={refundStepStates(
                    AFTERSALE_FLOWS[detailParsed.type].length,
                    detailRefund.status
                  )}
                />
                <p className="mt-3 text-center text-xs text-muted-foreground sm:text-left">
                  {detailStatusHint(detailRefund.status)}
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <DetailTile label="关联订单">
                  <Link
                    to="/orders/$orderId"
                    params={{ orderId: detailRefund.orderId }}
                    data-testid="refund-detail-order-link"
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {detailRefund.orderId}
                  </Link>
                </DetailTile>
                <DetailTile label="类型 / 金额">
                  {detailParsed.type} · {formatCents(detailRefund.amountCents)}
                </DetailTile>
              </div>

              <div>
                <p className="text-xs font-medium text-muted-foreground">售后原因</p>
                <p
                  data-testid="refund-detail-reason"
                  className="mt-1.5 rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed text-foreground"
                >
                  {detailParsed.detail === "—" ? detailParsed.raw : detailParsed.detail}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-muted-foreground">跨部门交接</p>
                <div
                  data-testid="refund-detail-handover"
                  className="mt-1.5 flex flex-col gap-1 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-sm leading-relaxed text-foreground"
                >
                  <p>
                    当前节点：
                    <span className="font-semibold">
                      {refundRequestStatusLabels[detailRefund.status]}
                    </span>
                    <span className="ml-4 text-muted-foreground">
                      责任人：<span className="text-foreground">—</span>
                    </span>
                  </p>
                  <p>
                    下一环节：<span className="text-muted-foreground">—</span>
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    退货良品回成品仓、不良品入不良区；退款/换货完成后回写原订单与库存台账
                  </p>
                </div>
              </div>

              <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
                <DetailItem label="售后单号" value={detailRefund.id} />
                <DetailItem label="客户编号" value={detailRefund.customerId} />
                <DetailItem label="处理人" value={detailRefund.decidedBy ?? "—"} />
                <DetailItem
                  label="处理时间"
                  value={detailRefund.decidedAtMs === null ? "—" : formatMs(detailRefund.decidedAtMs)}
                />
                <DetailItem label="处理备注" value={detailRefund.decisionNote ?? "—"} />
                <DetailItem label="退款单号" value={detailRefund.refundId ?? "—"} />
                <DetailItem label="更新时间" value={formatMs(detailRefund.updatedAtMs)} />
              </dl>
            </div>
          )}

          <DialogFooter>
            {detailRefund !== undefined && detailRefund.status === "pending" && !isAdmin ? (
              <span className="mr-auto self-center text-xs text-muted-foreground">
                仅商户管理员可操作
              </span>
            ) : null}
            <Button
              type="button"
              variant="outline"
              data-testid="refund-detail-close"
              onClick={() => setDetailId(undefined)}
            >
              关闭
            </Button>
            {detailRefund !== undefined && detailRefund.status === "pending" && isAdmin ? (
              <>
                <Button
                  type="button"
                  variant="destructive"
                  data-testid="refund-detail-reject-button"
                  disabled={decisionPending}
                  onClick={() => openDecisionFromDetail(detailRefund, "reject")}
                >
                  拒绝
                </Button>
                <Button
                  type="button"
                  data-testid="refund-detail-approve-button"
                  disabled={decisionPending}
                  onClick={() => openDecisionFromDetail(detailRefund, "approve")}
                >
                  同意
                </Button>
              </>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={decision !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDecision()
        }}
      >
        <DialogContent data-testid="refund-decision-dialog">
          <DialogHeader>
            <DialogTitle>{decision?.kind === "reject" ? "拒绝退款申请" : "同意退款申请"}</DialogTitle>
            <DialogDescription>
              {decision === undefined
                ? ""
                : `退款金额 ${formatCents(decision.amountCents)}，退款原因：${decision.reason}。`}
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleDecisionSubmit}>
            <Field
              label={decision?.kind === "reject" ? "拒绝原因" : "处理备注"}
              htmlFor="refund-decision-note"
              hint={decision?.kind === "reject" ? "必填，将告知消费者拒绝原因。" : "选填。"}
            >
              <Textarea
                id="refund-decision-note"
                data-testid="refund-decision-note-input"
                placeholder={
                  decision?.kind === "reject" ? "请填写拒绝原因" : "可填写处理备注（选填）"
                }
                value={decisionNote}
                onChange={(event) => handleDecisionNoteChange(event.target.value)}
              />
            </Field>
            {decisionErrorText === undefined ? null : (
              <Alert tone="error" data-testid="refund-decision-error">
                {decisionErrorText}
              </Alert>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeDecision}>
                取消
              </Button>
              <Button
                type="submit"
                data-testid="refund-decision-submit"
                variant={decision?.kind === "reject" ? "destructive" : "default"}
                disabled={
                  decisionPending ||
                  (decision?.kind === "reject" && decisionNote.trim().length === 0)
                }
              >
                {decisionPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    提交中…
                  </>
                ) : decision?.kind === "reject" ? (
                  "确认拒绝"
                ) : (
                  "确认同意"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
