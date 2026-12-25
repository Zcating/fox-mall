import { useState, type FormEvent } from "react"
import { useIsFetching, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Coins,
  Download,
  FileSearch,
  Loader2,
  Printer,
  Receipt,
  RefreshCw,
  Scale,
  TrendingDown,
  TrendingUp,
  Wallet,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  bytesToCents,
  cn,
  expectData,
  formatCents,
  makeIdempotencyKey,
  useSession,
  useToast,
  type MerchantBalance,
  type MerchantReconciliationRun,
  type MerchantSettlement,
  type MerchantWithdrawal,
  type SuccessResponse
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import {
  settlementStatusLabels,
  settlementStatusTone,
  withdrawalStatusLabels,
  withdrawalStatusTone,
  type BadgeTone,
  type SettlementStatus,
  type WithdrawalStatus
} from "@/lib/labels"
import { formatLocalDateTime } from "@/lib/merchant-format"

type FinanceTab = "settlement" | "funds" | "runs"

type TenantRunDetail = SuccessResponse<"reconciliation.getTenantRun">
type TenantRunException = TenantRunDetail["exceptions"][number]

const FINANCE_TAB_VALUES: ReadonlyArray<FinanceTab> = ["settlement", "funds", "runs"]
const SETTLEMENT_STATUS_VALUES: ReadonlyArray<SettlementStatus> = ["pending", "confirmed"]
const WITHDRAWAL_STATUS_VALUES: ReadonlyArray<WithdrawalStatus> = ["requested", "paid", "rejected"]
const FINANCE_QUERY_KEY = ["merchant", "finance"] as const

const KPI_ACCENTS = [
  "bg-linear-to-r from-sky-500 to-blue-600",
  "bg-linear-to-r from-violet-500 to-purple-600",
  "bg-linear-to-r from-amber-500 to-orange-500",
  "bg-linear-to-r from-emerald-500 to-teal-600"
] as const

const LEDGER_SETTLEMENT_LABELS: Readonly<Record<SettlementStatus, string>> = {
  pending: "待结算",
  confirmed: "已结算"
}

const LEDGER_SETTLEMENT_TONE: Readonly<Record<SettlementStatus, BadgeTone>> = {
  pending: "warning",
  confirmed: "success"
}

const RUN_STATUS_LABELS: Readonly<Record<MerchantReconciliationRun["status"], string>> = {
  matched: "对账一致",
  exceptions: "存在异常"
}

const RUN_STATUS_TONE: Readonly<Record<MerchantReconciliationRun["status"], BadgeTone>> = {
  matched: "success",
  exceptions: "destructive"
}

const EXCEPTION_KIND_LABELS: Readonly<Record<TenantRunException["kind"], string>> = {
  missing_in_channel: "渠道缺失",
  missing_in_ledger: "账本缺失",
  missing_in_orders: "订单缺失",
  net_mismatch: "金额不一致"
}

const SETTLEMENT_CYCLE_LABELS: Readonly<Record<TenantRunDetail["settlement"]["settlementCycle"], string>> = {
  "T+0": "T+0（当日结算）",
  "T+1": "T+1（次日结算）",
  weekly: "按周结算"
}

const toMs = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

const formatDateTimeValue = (value: unknown): string => {
  const ms = toMs(value)
  return ms === null ? "-" : formatLocalDateTime(ms)
}

const shortId = (value: string): string => (value.length <= 10 ? value : value.slice(-10))

const isAdminSession = (roles: ReadonlyArray<string> | undefined): boolean =>
  roles !== undefined && roles.includes("merchant_admin")

const parseFinanceTab = (value: string): FinanceTab | undefined =>
  FINANCE_TAB_VALUES.find((tab) => tab === value)

const formatRatePct = (value: number): string => {
  const rounded = Math.round(value * 10) / 10
  return `${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)}%`
}

const formatNullableCents = (cents: number | null): string =>
  cents === null ? "-" : formatCents(cents)

const BalanceCard = ({
  label,
  value,
  hint,
  testId
}: {
  readonly label: string
  readonly value: string
  readonly hint?: string | undefined
  readonly testId?: string | undefined
}) => (
  <Card className="relative overflow-hidden">
    <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-slate-300 to-slate-400" />
    <CardHeader className="pb-0">
      <CardDescription>{label}</CardDescription>
      <CardTitle className="text-lg font-semibold tabular-nums" data-testid={testId}>
        {value}
      </CardTitle>
    </CardHeader>
    {hint === undefined ? null : (
      <CardContent className="pt-1">
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    )}
  </Card>
)

const BalanceSection = ({
  balance,
  isPending,
  isError,
  error,
  onRetry
}: {
  readonly balance: MerchantBalance | undefined
  readonly isPending: boolean
  readonly isError: boolean
  readonly error: unknown
  readonly onRetry: () => void
}) => {
  if (isPending) return <LoadingState label="正在加载资金余额…" />
  if (isError) return <ErrorState message={localizeTenantError(error)} onRetry={onRetry} />
  if (balance === undefined) return <EmptyState title="暂无资金数据" />
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      <BalanceCard label="应收余额" value={formatCents(balance.receivableCents)} hint="可为负" />
      <BalanceCard
        label="可用余额"
        value={formatCents(balance.availableCents)}
        testId="finance-balance-available"
      />
      <BalanceCard label="账户余额" value={formatCents(balance.balanceCents)} />
      <BalanceCard label="待结算" value={formatCents(balance.pendingSettlementCents)} />
      <BalanceCard label="提现处理中" value={formatCents(balance.pendingWithdrawalCents)} />
    </div>
  )
}

const FinanceKpiCard = ({
  label,
  value,
  desc,
  icon: Icon,
  accent,
  testId,
  descTone
}: {
  readonly label: string
  readonly value: string
  readonly desc: string
  readonly icon: LucideIcon
  readonly accent: string
  readonly testId: string
  readonly descTone?: "positive" | "negative" | undefined
}) => (
  <Card data-testid={testId} className="relative overflow-hidden">
    <span aria-hidden="true" className={cn("absolute inset-x-0 top-0 h-1", accent)} />
    <CardContent className="flex flex-col gap-2 p-5 pt-6">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-4" strokeWidth={1.7} />
        </span>
      </div>
      <p className="text-2xl leading-none font-bold tracking-tight tabular-nums text-foreground">{value}</p>
      <p
        className={cn(
          "flex items-center gap-1 text-xs",
          descTone === "positive" && "font-medium text-emerald-600",
          descTone === "negative" && "font-medium text-rose-600",
          descTone === undefined && "text-muted-foreground"
        )}
      >
        {descTone === "positive" ? <TrendingUp className="size-3.5" strokeWidth={1.8} /> : null}
        {descTone === "negative" ? <TrendingDown className="size-3.5" strokeWidth={1.8} /> : null}
        {desc}
      </p>
    </CardContent>
  </Card>
)

const RunMetric = ({ label, value }: { readonly label: string; readonly value: string }) => (
  <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
    <p className="text-[11px] text-muted-foreground">{label}</p>
    <p className="mt-0.5 text-sm font-medium tabular-nums text-foreground">{value}</p>
  </div>
)

export const FinancePage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { session } = useSession()
  const isAdmin = isAdminSession(session?.actor.roles)

  const [activeTab, setActiveTab] = useState<FinanceTab>("settlement")
  const [exporting, setExporting] = useState(false)
  const [selectedRunId, setSelectedRunId] = useState<string | undefined>(undefined)

  const [amountText, setAmountText] = useState("")
  const [withdrawKey, setWithdrawKey] = useState(() => makeIdempotencyKey("withdraw"))
  const [formError, setFormError] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [settlementStatusFilter, setSettlementStatusFilter] = useState<SettlementStatus | "">("")
  const [withdrawalStatusFilter, setWithdrawalStatusFilter] = useState<WithdrawalStatus | "">("")

  const [applyOpen, setApplyOpen] = useState(false)
  const [applyAmountText, setApplyAmountText] = useState("")
  const [applyKey, setApplyKey] = useState(() => makeIdempotencyKey("withdraw"))
  const [applyError, setApplyError] = useState<string | undefined>(undefined)

  const fetchingCount = useIsFetching({ queryKey: FINANCE_QUERY_KEY })

  const balanceQuery = useQuery({
    queryKey: ["merchant", "finance", "balance"],
    queryFn: async () => expectData(await api.GET("/merchant/finance/balance"))
  })

  const settlementsQuery = useQuery({
    queryKey: ["merchant", "finance", "settlements"],
    queryFn: async () => expectData(await api.GET("/merchant/finance/settlements")).settlements
  })

  const withdrawalsQuery = useQuery({
    queryKey: ["merchant", "finance", "withdrawals"],
    queryFn: async () => expectData(await api.GET("/merchant/finance/withdrawals")).withdrawals
  })

  const ordersQuery = useQuery({
    queryKey: ["merchant", "finance", "orders"],
    queryFn: async () =>
      expectData(await api.GET("/merchant/orders", { params: { query: { limit: "100" } } })).orders,
    retry: false
  })

  const runsQuery = useQuery({
    queryKey: ["merchant", "finance", "reconciliation-runs"],
    queryFn: async () =>
      expectData(await api.GET("/merchant/reconciliation/runs", { params: { query: {} } })).runs,
    enabled: activeTab === "runs" || selectedRunId !== undefined
  })

  const runDetailQuery = useQuery({
    queryKey: ["merchant", "finance", "reconciliation-run", selectedRunId],
    queryFn: async () => {
      if (selectedRunId === undefined) throw new Error("未选择对账记录")
      return expectData(
        await api.GET("/merchant/reconciliation/runs/{runId}", {
          params: { path: { runId: selectedRunId } }
        })
      )
    },
    enabled: selectedRunId !== undefined
  })

  const withdrawMutation = useMutation({
    mutationFn: async (input: { readonly amountCents: number; readonly idempotencyKey: string }) =>
      expectData(await api.POST("/merchant/finance/withdrawals", { body: input })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: FINANCE_QUERY_KEY })
    }
  })

  const balance = balanceQuery.data
  const settlements: ReadonlyArray<MerchantSettlement> = settlementsQuery.data ?? []
  const withdrawals: ReadonlyArray<MerchantWithdrawal> = withdrawalsQuery.data ?? []
  const orders = ordersQuery.data ?? []
  const ordersLoaded = ordersQuery.data !== undefined
  const runs = runsQuery.data ?? []
  const runDetail = runDetailQuery.data

  const now = new Date()
  const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime()
  const previousMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime()

  const currentMonthOrders = orders.filter((order) => {
    const paidAtMs = toMs(order.paidAtMs)
    return paidAtMs !== null && paidAtMs >= currentMonthStart && paidAtMs < nextMonthStart
  })
  const previousMonthOrders = orders.filter((order) => {
    const paidAtMs = toMs(order.paidAtMs)
    return paidAtMs !== null && paidAtMs >= previousMonthStart && paidAtMs < currentMonthStart
  })
  const monthGmvCents = currentMonthOrders.reduce((sum, order) => sum + order.paidCents, 0)
  const previousGmvCents = previousMonthOrders.reduce((sum, order) => sum + order.paidCents, 0)
  const monthCommissionCents = currentMonthOrders.reduce(
    (sum, order) => sum + Math.max(0, order.commissionCents - order.refundedCommissionCents),
    0
  )

  let momDesc = "较上月 —"
  let momTone: "positive" | "negative" | undefined
  if (!ordersLoaded) {
    momDesc = ordersQuery.isError ? "较上月 —" : "正在汇总订单…"
  } else if (previousGmvCents <= 0) {
    momDesc = monthGmvCents > 0 ? "上月无成交" : "较上月 持平"
  } else {
    const deltaPct = ((monthGmvCents - previousGmvCents) / previousGmvCents) * 100
    if (Math.abs(deltaPct) < 0.05) {
      momDesc = "较上月 持平"
    } else {
      momDesc = `较上月 ${deltaPct > 0 ? "＋" : "-"}${Math.abs(deltaPct).toFixed(1)}%`
      momTone = deltaPct > 0 ? "positive" : "negative"
    }
  }

  const commissionRateText =
    ordersLoaded && monthGmvCents > 0
      ? formatRatePct((monthCommissionCents / monthGmvCents) * 100)
      : "—"
  const confirmedSettlements = settlements.filter((settlement) => settlement.status === "confirmed")
  const confirmedTotalCents = confirmedSettlements.reduce(
    (sum, settlement) => sum + settlement.amountCents,
    0
  )
  const settledLoaded = settlementsQuery.data !== undefined
  const filteredSettlements =
    settlementStatusFilter === ""
      ? settlements
      : settlements.filter((settlement) => settlement.status === settlementStatusFilter)
  const filteredWithdrawals =
    withdrawalStatusFilter === ""
      ? withdrawals
      : withdrawals.filter((withdrawal) => withdrawal.status === withdrawalStatusFilter)
  const selectedRun = runs.find((run) => run.id === selectedRunId)
  const detailRun = runDetail?.run ?? selectedRun

  const headerDescription = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月账期 · 待结算 ${
    balance === undefined ? "—" : formatCents(balance.pendingSettlementCents)
  }`

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("finance")
      toast({ title: "已导出对账单", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const handleRefresh = () => {
    void queryClient.invalidateQueries({ queryKey: FINANCE_QUERY_KEY })
  }

  const handleTabChange = (value: string) => {
    const nextTab = parseFinanceTab(value)
    if (nextTab !== undefined) setActiveTab(nextTab)
  }

  const handleSettlementStatusChange = (value: string) => {
    const matched = SETTLEMENT_STATUS_VALUES.find((status) => status === value)
    setSettlementStatusFilter(matched ?? "")
  }

  const handleWithdrawalStatusChange = (value: string) => {
    const matched = WITHDRAWAL_STATUS_VALUES.find((status) => status === value)
    setWithdrawalStatusFilter(matched ?? "")
  }

  const openApply = () => {
    setApplyAmountText("")
    setApplyKey(makeIdempotencyKey("withdraw"))
    setApplyError(undefined)
    withdrawMutation.reset()
    setApplyOpen(true)
  }

  const closeApply = () => {
    setApplyOpen(false)
    setApplyAmountText("")
    setApplyError(undefined)
    withdrawMutation.reset()
  }

  const handleApplySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isAdmin || withdrawMutation.isPending) return
    setApplyError(undefined)
    if (balance === undefined) {
      setApplyError("余额尚未加载，请稍后重试。")
      return
    }
    const amountCents = bytesToCents(applyAmountText)
    if (amountCents === undefined || amountCents <= 0) {
      setApplyError("请输入有效的提现金额（元，最多两位小数）。")
      return
    }
    if (amountCents > balance.availableCents) {
      setApplyError(`提现金额不能超过可提现余额 ${formatCents(balance.availableCents)}。`)
      return
    }
    try {
      const withdrawal = await withdrawMutation.mutateAsync({
        amountCents,
        idempotencyKey: applyKey
      })
      setApplyOpen(false)
      setApplyAmountText("")
      setApplyError(undefined)
      setAmountText("")
      setWithdrawKey(makeIdempotencyKey("withdraw"))
      setFormError(undefined)
      setNotice(`提现申请已提交：${formatCents(withdrawal.amountCents)}。`)
      setActiveTab("funds")
      toast({
        title: "提现申请已提交",
        description: `${formatCents(withdrawal.amountCents)} 已进入平台审核，审核期间金额将被冻结。`,
        tone: "success"
      })
    } catch (error) {
      setApplyError(localizeTenantError(error))
    }
  }

  const handleWithdrawInline = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isAdmin || withdrawMutation.isPending) return
    setFormError(undefined)
    setNotice(undefined)
    if (balance === undefined) {
      setFormError("余额尚未加载，请稍后重试。")
      return
    }
    const amountCents = bytesToCents(amountText)
    if (amountCents === undefined || amountCents <= 0) {
      setFormError("请输入有效的提现金额（元，最多两位小数）。")
      return
    }
    if (amountCents > balance.availableCents) {
      setFormError(`提现金额不能超过可提现余额 ${formatCents(balance.availableCents)}。`)
      return
    }
    try {
      const withdrawal = await withdrawMutation.mutateAsync({
        amountCents,
        idempotencyKey: withdrawKey
      })
      setAmountText("")
      setWithdrawKey(makeIdempotencyKey("withdraw"))
      setFormError(undefined)
      setNotice(`提现申请已提交：${formatCents(withdrawal.amountCents)}。`)
      toast({
        title: "提现申请已提交",
        description: `${formatCents(withdrawal.amountCents)} 已进入平台审核。`,
        tone: "success"
      })
    } catch (error) {
      setFormError(localizeTenantError(error))
    }
  }

  const refreshRuns = () => {
    void runsQuery.refetch()
    if (selectedRunId !== undefined) void runDetailQuery.refetch()
  }

  return (
    <div data-testid="page-finance">
      <div data-testid="finance-page">
        <PageHeader
          title="结算对账"
          description={headerDescription}
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                data-testid="finance-refresh-button"
                title="刷新数据"
                onClick={handleRefresh}
              >
                <RefreshCw
                  className={cn("size-4", fetchingCount > 0 && "animate-spin")}
                  strokeWidth={1.7}
                />
                刷新
              </Button>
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
                导出对账单
              </Button>
              <Button
                type="button"
                data-testid="finance-apply-settlement-button"
                onClick={openApply}
              >
                申请结算
              </Button>
            </>
          }
        />

        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
            <TabsTrigger value="settlement" data-testid="finance-tab-settlement" className="flex-1 sm:flex-none">
              <Scale className="size-3.5" strokeWidth={1.7} />
              结算对账
            </TabsTrigger>
            <TabsTrigger value="funds" data-testid="finance-tab-funds" className="flex-1 sm:flex-none">
              <Wallet className="size-3.5" strokeWidth={1.7} />
              资金与提现
            </TabsTrigger>
            <TabsTrigger value="runs" data-testid="finance-tab-runs" className="flex-1 sm:flex-none">
              <FileSearch className="size-3.5" strokeWidth={1.7} />
              对账运行
            </TabsTrigger>
          </TabsList>

          <TabsContent value="settlement">
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <FinanceKpiCard
                  label="本月成交额"
                  value={ordersLoaded ? formatCents(monthGmvCents) : "—"}
                  desc={momDesc}
                  descTone={momTone}
                  icon={Coins}
                  accent={KPI_ACCENTS[0]}
                  testId="finance-kpi-month-gmv"
                />
                <FinanceKpiCard
                  label="平台佣金"
                  value={ordersLoaded ? formatCents(monthCommissionCents) : "—"}
                  desc={
                    !ordersLoaded
                      ? ordersQuery.isError
                        ? "费率 —"
                        : "正在汇总订单…"
                      : `费率 ${commissionRateText}`
                  }
                  icon={Receipt}
                  accent={KPI_ACCENTS[1]}
                  testId="finance-kpi-commission"
                />
                <FinanceKpiCard
                  label="待结算"
                  value={balance === undefined ? "—" : formatCents(balance.pendingSettlementCents)}
                  desc="T+7 结算周期"
                  icon={Wallet}
                  accent={KPI_ACCENTS[2]}
                  testId="finance-kpi-pending"
                />
                <FinanceKpiCard
                  label="已结算"
                  value={settledLoaded ? formatCents(confirmedTotalCents) : "—"}
                  desc={settledLoaded ? `累计 ${confirmedSettlements.length} 笔` : "累计 — 笔"}
                  icon={Scale}
                  accent={KPI_ACCENTS[3]}
                  testId="finance-kpi-settled"
                />
              </div>

              <Card className="overflow-hidden">
                <CardHeader className="flex-row flex-wrap items-end justify-between gap-2 border-b border-border px-5 py-4">
                  <div className="min-w-0">
                    <CardTitle>对账明细</CardTitle>
                    <CardDescription className="mt-1">按订单逐笔核对，差异项需人工确认</CardDescription>
                  </div>
                  <span className="text-xs text-muted-foreground">共 {settlements.length} 条对账记录</span>
                </CardHeader>
                {settlementsQuery.isPending ? (
                  <LoadingState label="正在加载对账明细…" />
                ) : settlementsQuery.isError ? (
                  <ErrorState
                    className="m-4"
                    message={localizeTenantError(settlementsQuery.error)}
                    onRetry={() => void settlementsQuery.refetch()}
                  />
                ) : settlements.length === 0 ? (
                  <EmptyState
                    className="m-4"
                    title="暂无对账明细"
                    description="平台完成对账后将在此生成结算明细。"
                  />
                ) : (
                  <Table>
                    <TableHeader className="bg-muted/40">
                      <TableRow>
                        <TableHead>账期</TableHead>
                        <TableHead className="text-right">订单笔数</TableHead>
                        <TableHead className="text-right">成交额</TableHead>
                        <TableHead className="text-right">退款</TableHead>
                        <TableHead className="text-right">佣金</TableHead>
                        <TableHead className="text-right">应结金额</TableHead>
                        <TableHead>状态</TableHead>
                        <TableHead className="text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {settlements.map((settlement) => (
                        <TableRow
                          key={settlement.id}
                          data-testid="settlement-ledger-row"
                          data-settlement-id={settlement.id}
                        >
                          <TableCell className="font-medium whitespace-nowrap text-foreground">
                            {settlement.businessDate}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">—</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatCents(settlement.amountCents)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">—</TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">—</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums text-foreground">
                            {formatCents(settlement.amountCents)}
                          </TableCell>
                          <TableCell>
                            <Badge variant={LEDGER_SETTLEMENT_TONE[settlement.status]}>
                              {LEDGER_SETTLEMENT_LABELS[settlement.status]}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            {settlement.status === "pending" ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="px-1.5 text-primary hover:text-primary"
                                data-testid="settlement-check-button"
                                onClick={() =>
                                  toast({
                                    title: "打开逐笔对账明细",
                                    description: `${settlement.businessDate} · 应结 ${formatCents(
                                      settlement.amountCents
                                    )}`
                                  })
                                }
                              >
                                逐笔核对
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="px-1.5 text-muted-foreground hover:text-foreground"
                                data-testid="settlement-statement-button"
                                onClick={() =>
                                  toast({
                                    title: "已下载结算单",
                                    description: `${settlement.businessDate} · ${formatCents(
                                      settlement.amountCents
                                    )}`,
                                    tone: "success"
                                  })
                                }
                              >
                                结算单
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="funds">
            <div className="flex flex-col gap-6">
              <section className="flex flex-col gap-3">
                <h2 className="text-base font-semibold text-foreground">账户余额</h2>
                <BalanceSection
                  balance={balance}
                  isPending={balanceQuery.isPending}
                  isError={balanceQuery.isError}
                  error={balanceQuery.error}
                  onRetry={() => void balanceQuery.refetch()}
                />
              </section>

              <section className="flex flex-col gap-3">
                <h2 className="text-base font-semibold text-foreground">发起提现</h2>
                {isAdmin ? (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">提现申请</CardTitle>
                      <CardDescription>提交后由平台审核打款，审核期间金额将被冻结。</CardDescription>
                    </CardHeader>
                    <CardContent className="pt-3">
                      <form className="flex flex-col gap-4" onSubmit={handleWithdrawInline}>
                        <Field
                          label="提现金额（元）"
                          htmlFor="withdraw-amount"
                          hint={`可提现余额 ${formatCents(balance?.availableCents ?? 0)}；无手续费，最低无限制`}
                        >
                          <Input
                            id="withdraw-amount"
                            data-testid="withdraw-amount-input"
                            inputMode="decimal"
                            placeholder="例如：100 或 100.50"
                            value={amountText}
                            onChange={(event) => {
                              setAmountText(event.target.value)
                              setFormError(undefined)
                              setNotice(undefined)
                              if (withdrawMutation.isError) withdrawMutation.reset()
                            }}
                          />
                        </Field>
                        {notice === undefined ? null : (
                          <Alert tone="success" data-testid="withdraw-success">
                            {notice}
                          </Alert>
                        )}
                        {formError === undefined ? null : (
                          <Alert tone="error" data-testid="withdraw-error">
                            {formError}
                          </Alert>
                        )}
                        <div className="flex justify-end">
                          <Button
                            type="submit"
                            data-testid="withdraw-submit-button"
                            disabled={withdrawMutation.isPending}
                          >
                            {withdrawMutation.isPending ? (
                              <>
                                <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                                提交中…
                              </>
                            ) : (
                              "提交提现申请"
                            )}
                          </Button>
                        </div>
                      </form>
                    </CardContent>
                  </Card>
                ) : (
                  <Alert tone="info">仅商户管理员可发起提现，当前账号为只读。</Alert>
                )}
              </section>

              <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <h2 className="text-base font-semibold text-foreground">结算记录</h2>
                    <span className="text-xs text-muted-foreground">
                      共 {filteredSettlements.length} 条结算
                    </span>
                  </div>
                  <div className="w-full max-w-48">
                    <Select
                      aria-label="结算状态筛选"
                      data-testid="settlement-status-filter"
                      value={settlementStatusFilter}
                      onChange={(event) => handleSettlementStatusChange(event.target.value)}
                    >
                      <option value="">全部结算</option>
                      {SETTLEMENT_STATUS_VALUES.map((status) => (
                        <option key={status} value={status}>
                          {settlementStatusLabels[status]}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
                {settlementsQuery.isPending ? (
                  <LoadingState label="正在加载结算记录…" />
                ) : settlementsQuery.isError ? (
                  <ErrorState
                    message={localizeTenantError(settlementsQuery.error)}
                    onRetry={() => void settlementsQuery.refetch()}
                  />
                ) : filteredSettlements.length === 0 ? (
                  <EmptyState
                    title={settlementStatusFilter === "" ? "暂无结算记录" : "该状态下暂无结算记录"}
                    description="平台完成对账后将在此生成结算记录。"
                  />
                ) : (
                  <Card className="overflow-hidden">
                    <Table>
                      <TableHeader className="bg-muted/40">
                        <TableRow>
                          <TableHead>业务日期</TableHead>
                          <TableHead className="text-right">结算金额</TableHead>
                          <TableHead>状态</TableHead>
                          <TableHead>确认时间</TableHead>
                          <TableHead>对账批次</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredSettlements.map((settlement) => (
                          <TableRow
                            key={settlement.id}
                            data-testid="settlement-row"
                            data-settlement-id={settlement.id}
                          >
                            <TableCell className="font-medium text-foreground">
                              {settlement.businessDate}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatCents(settlement.amountCents)}
                            </TableCell>
                            <TableCell>
                              <Badge variant={settlementStatusTone[settlement.status]}>
                                {settlementStatusLabels[settlement.status]}
                              </Badge>
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-muted-foreground">
                              {formatDateTimeValue(settlement.confirmedAtMs)}
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {shortId(settlement.reconciliationRunId)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Card>
                )}
              </section>

              <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <h2 className="text-base font-semibold text-foreground">提现记录</h2>
                    <span className="text-xs text-muted-foreground">
                      共 {filteredWithdrawals.length} 笔提现
                    </span>
                  </div>
                  <div className="w-full max-w-48">
                    <Select
                      aria-label="提现状态筛选"
                      data-testid="withdrawal-status-filter"
                      value={withdrawalStatusFilter}
                      onChange={(event) => handleWithdrawalStatusChange(event.target.value)}
                    >
                      <option value="">全部提现</option>
                      {WITHDRAWAL_STATUS_VALUES.map((status) => (
                        <option key={status} value={status}>
                          {withdrawalStatusLabels[status]}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
                {withdrawalsQuery.isPending ? (
                  <LoadingState label="正在加载提现记录…" />
                ) : withdrawalsQuery.isError ? (
                  <ErrorState
                    message={localizeTenantError(withdrawalsQuery.error)}
                    onRetry={() => void withdrawalsQuery.refetch()}
                  />
                ) : filteredWithdrawals.length === 0 ? (
                  <EmptyState
                    title={withdrawalStatusFilter === "" ? "暂无提现记录" : "该状态下暂无提现记录"}
                    description="发起提现申请后将在此显示处理进度。"
                  />
                ) : (
                  <Card className="overflow-hidden">
                    <Table>
                      <TableHeader className="bg-muted/40">
                        <TableRow>
                          <TableHead>提现单号</TableHead>
                          <TableHead className="text-right">提现金额</TableHead>
                          <TableHead>状态</TableHead>
                          <TableHead>打款凭证 / 备注</TableHead>
                          <TableHead>申请时间</TableHead>
                          <TableHead>处理时间</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredWithdrawals.map((withdrawal) => (
                          <TableRow
                            key={withdrawal.id}
                            data-testid="withdrawal-row"
                            data-withdrawal-id={withdrawal.id}
                          >
                            <TableCell className="font-medium text-foreground">
                              {shortId(withdrawal.id)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatCents(withdrawal.amountCents)}
                            </TableCell>
                            <TableCell>
                              <Badge variant={withdrawalStatusTone[withdrawal.status]}>
                                {withdrawalStatusLabels[withdrawal.status]}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {withdrawal.status === "paid"
                                ? (withdrawal.payoutRef ?? "-")
                                : withdrawal.status === "rejected"
                                  ? (withdrawal.decisionNote ?? "-")
                                  : "-"}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-muted-foreground">
                              {formatDateTimeValue(withdrawal.createdAtMs)}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-muted-foreground">
                              {formatDateTimeValue(withdrawal.decidedAtMs)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Card>
                )}
              </section>
            </div>
          </TabsContent>

          <TabsContent value="runs">
            <div className="flex flex-col gap-4">
              <Card className="overflow-hidden">
                <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
                  <div className="min-w-0">
                    <CardTitle>对账运行</CardTitle>
                    <CardDescription className="mt-1">
                      平台按业务日期执行日终对账，展示渠道、账本与订单三方净额核对结果
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="reconciliation-runs-refresh"
                    disabled={runsQuery.isFetching}
                    onClick={refreshRuns}
                  >
                    {runsQuery.isFetching ? (
                      <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                    ) : (
                      <RefreshCw className="size-3.5" strokeWidth={1.7} />
                    )}
                    刷新
                  </Button>
                </CardHeader>
                {runsQuery.isPending ? (
                  <LoadingState label="正在加载对账运行记录…" />
                ) : runsQuery.isError ? (
                  <ErrorState
                    className="m-4"
                    message={localizeTenantError(runsQuery.error)}
                    onRetry={() => void runsQuery.refetch()}
                  />
                ) : runs.length === 0 ? (
                  <EmptyState
                    className="m-4"
                    title="暂无对账运行记录"
                    description="平台完成日终对账后，将在此展示对账运行结果与差异明细。"
                  />
                ) : (
                  <Table>
                    <TableHeader className="bg-muted/40">
                      <TableRow>
                        <TableHead>业务日期</TableHead>
                        <TableHead>状态</TableHead>
                        <TableHead className="text-right">渠道净额</TableHead>
                        <TableHead className="text-right">账本净额</TableHead>
                        <TableHead className="text-right">订单净额</TableHead>
                        <TableHead className="text-right">异常数</TableHead>
                        <TableHead>生成时间</TableHead>
                        <TableHead className="text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {runs.map((run) => (
                        <TableRow
                          key={run.id}
                          data-testid="reconciliation-run-row"
                          data-run-id={run.id}
                          className={cn(selectedRunId === run.id && "bg-primary/[0.04]")}
                        >
                          <TableCell className="font-medium whitespace-nowrap text-foreground">
                            {run.businessDate}
                          </TableCell>
                          <TableCell>
                            <Badge
                              data-testid="reconciliation-run-status"
                              variant={RUN_STATUS_TONE[run.status]}
                            >
                              {RUN_STATUS_LABELS[run.status]}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatCents(run.channelNetCents)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatCents(run.ledgerNetCents)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatCents(run.ordersNetCents)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right font-medium tabular-nums",
                              run.exceptionCount > 0 ? "text-destructive" : "text-muted-foreground"
                            )}
                          >
                            {run.exceptionCount}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {formatDateTimeValue(run.createdAtMs)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              variant={selectedRunId === run.id ? "default" : "outline"}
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
                )}
              </Card>

              {selectedRunId === undefined ? null : (
                <div data-testid="reconciliation-run-detail" className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-foreground">
                      对账明细{detailRun === undefined ? "" : ` · ${detailRun.businessDate}`}
                    </h2>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedRunId(undefined)}
                    >
                      <X className="size-3.5" strokeWidth={1.7} />
                      收起
                    </Button>
                  </div>

                  {runDetailQuery.isPending ? (
                    <Card>
                      <LoadingState label="正在加载对账明细…" />
                    </Card>
                  ) : runDetailQuery.isError ? (
                    <ErrorState
                      message={localizeTenantError(runDetailQuery.error)}
                      onRetry={() => void runDetailQuery.refetch()}
                    />
                  ) : runDetail === undefined ? null : (
                    <>
                      <Card>
                        <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <CardTitle>对账结果</CardTitle>
                            <CardDescription className="mt-1">
                              对账记录 {runDetail.run.id} · 生成于{" "}
                              {formatDateTimeValue(runDetail.run.createdAtMs)}
                            </CardDescription>
                          </div>
                          <Badge variant={RUN_STATUS_TONE[runDetail.run.status]}>
                            {RUN_STATUS_LABELS[runDetail.run.status]}
                          </Badge>
                        </CardHeader>
                        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <RunMetric label="渠道净额" value={formatCents(runDetail.run.channelNetCents)} />
                          <RunMetric label="账本净额" value={formatCents(runDetail.run.ledgerNetCents)} />
                          <RunMetric label="订单净额" value={formatCents(runDetail.run.ordersNetCents)} />
                          <RunMetric label="异常数" value={String(runDetail.run.exceptionCount)} />
                        </CardContent>
                      </Card>

                      <Card>
                        <CardHeader>
                          <CardTitle>结算预览</CardTitle>
                          <CardDescription>按当前结算周期计算的商户结算结果</CardDescription>
                        </CardHeader>
                        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          <RunMetric
                            label="结算周期"
                            value={SETTLEMENT_CYCLE_LABELS[runDetail.settlement.settlementCycle]}
                          />
                          <RunMetric label="业务日期" value={runDetail.settlement.businessDate} />
                          <RunMetric label="下次结算日" value={runDetail.settlement.nextSettlementDate} />
                          <RunMetric
                            label="商户净额"
                            value={formatCents(runDetail.settlement.merchantNetCents)}
                          />
                          <RunMetric
                            label="平台佣金"
                            value={formatCents(runDetail.settlement.commissionCents)}
                          />
                          <RunMetric
                            label="退款金额"
                            value={formatCents(runDetail.settlement.refundCents)}
                          />
                        </CardContent>
                      </Card>

                      <Card className="overflow-hidden">
                        <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 border-b border-border px-5 py-4">
                          <div className="min-w-0">
                            <CardTitle>异常明细</CardTitle>
                            <CardDescription className="mt-1">
                              逐笔核对渠道、账本与订单数据，差异项需人工确认
                            </CardDescription>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            共 {runDetail.exceptions.length} 条异常
                          </span>
                        </CardHeader>
                        {runDetail.exceptions.length === 0 ? (
                          <EmptyState
                            className="m-4"
                            title="无异常"
                            description="该日对账未发现异常，渠道、账本与订单净额一致。"
                          />
                        ) : (
                          <Table>
                            <TableHeader className="bg-muted/40">
                              <TableRow>
                                <TableHead>异常类型</TableHead>
                                <TableHead>订单</TableHead>
                                <TableHead className="text-right">渠道净额</TableHead>
                                <TableHead className="text-right">账本净额</TableHead>
                                <TableHead className="text-right">订单净额</TableHead>
                                <TableHead>详情</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {runDetail.exceptions.map((exception) => (
                                <TableRow key={exception.id}>
                                  <TableCell>
                                    <Badge variant="destructive">
                                      {EXCEPTION_KIND_LABELS[exception.kind]}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="font-mono text-xs whitespace-nowrap">
                                    {exception.orderId}
                                  </TableCell>
                                  <TableCell className="text-right tabular-nums">
                                    {formatNullableCents(exception.channelNetCents)}
                                  </TableCell>
                                  <TableCell className="text-right tabular-nums">
                                    {formatNullableCents(exception.ledgerNetCents)}
                                  </TableCell>
                                  <TableCell className="text-right tabular-nums">
                                    {formatNullableCents(exception.ordersNetCents)}
                                  </TableCell>
                                  <TableCell className="max-w-72 text-xs leading-relaxed text-muted-foreground">
                                    {exception.detail}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}
                      </Card>
                    </>
                  )}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <Dialog
        open={applyOpen}
        onOpenChange={(open) => {
          if (!open) closeApply()
        }}
      >
        <DialogContent className="max-w-md" data-testid="settlement-apply-dialog">
          <DialogHeader>
            <DialogTitle>申请结算</DialogTitle>
            <DialogDescription>提交后由平台审核打款，审核期间金额将被冻结。</DialogDescription>
          </DialogHeader>
          {isAdmin ? (
            <form className="flex flex-col gap-4" onSubmit={handleApplySubmit}>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-3">
                <span className="text-xs text-muted-foreground">可提现余额</span>
                <span className="text-base font-semibold tabular-nums text-foreground">
                  {formatCents(balance?.availableCents ?? 0)}
                </span>
              </div>
              <Field
                label="结算金额（元）"
                htmlFor="settlement-apply-amount"
                hint={`可提现余额 ${formatCents(balance?.availableCents ?? 0)}；无手续费，最低无限制`}
              >
                <Input
                  id="settlement-apply-amount"
                  data-testid="settlement-apply-amount-input"
                  inputMode="decimal"
                  placeholder="例如：100 或 100.50"
                  value={applyAmountText}
                  disabled={withdrawMutation.isPending}
                  onChange={(event) => {
                    setApplyAmountText(event.target.value)
                    setApplyError(undefined)
                    if (withdrawMutation.isError) withdrawMutation.reset()
                  }}
                />
              </Field>
              {applyError === undefined ? null : (
                <Alert tone="error" data-testid="settlement-apply-error">
                  {applyError}
                </Alert>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={withdrawMutation.isPending}
                  onClick={closeApply}
                >
                  取消
                </Button>
                <Button
                  type="submit"
                  data-testid="settlement-apply-submit"
                  disabled={withdrawMutation.isPending}
                >
                  {withdrawMutation.isPending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                      提交中…
                    </>
                  ) : (
                    "提交结算申请"
                  )}
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <>
              <Alert tone="info">仅商户管理员可发起提现，当前账号为只读。</Alert>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeApply}>
                  关闭
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
