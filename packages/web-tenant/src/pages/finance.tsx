import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import {
  Alert,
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
  bytesToCents,
  expectData,
  formatCents,
  makeIdempotencyKey,
  useSession,
  type MerchantBalance,
  type MerchantSettlement,
  type MerchantWithdrawal
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { localizeTenantError } from "@/lib/error-text"
import {
  settlementStatusLabels,
  settlementStatusTone,
  withdrawalStatusLabels,
  withdrawalStatusTone,
  type SettlementStatus,
  type WithdrawalStatus
} from "@/lib/labels"
import { formatTimestamp } from "@/lib/time"

const SETTLEMENT_STATUS_VALUES: ReadonlyArray<SettlementStatus> = ["pending", "confirmed"]
const WITHDRAWAL_STATUS_VALUES: ReadonlyArray<WithdrawalStatus> = ["requested", "paid", "rejected"]

const shortId = (value: string): string => (value.length <= 10 ? value : value.slice(-10))

const isAdminSession = (roles: ReadonlyArray<string> | undefined): boolean =>
  roles !== undefined && roles.includes("merchant_admin")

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
  <Card>
    <CardHeader className="pb-0">
      <CardDescription>{label}</CardDescription>
      <CardTitle className="text-lg tabular-nums" data-testid={testId}>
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
      <BalanceCard
        label="应收余额"
        value={formatCents(balance.receivableCents)}
        hint="可为负"
      />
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

export const FinancePage = () => {
  const queryClient = useQueryClient()
  const { session } = useSession()
  const isAdmin = isAdminSession(session?.actor.roles)

  const [amountText, setAmountText] = useState("")
  const [withdrawKey, setWithdrawKey] = useState(() => makeIdempotencyKey("withdraw"))
  const [formError, setFormError] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [settlementStatusFilter, setSettlementStatusFilter] = useState<SettlementStatus | "">("")
  const [withdrawalStatusFilter, setWithdrawalStatusFilter] = useState<WithdrawalStatus | "">("")

  const balanceQuery = useQuery({
    queryKey: ["tenant", "finance", "balance"],
    queryFn: async () => expectData(await api.GET("/merchant/finance/balance"))
  })

  const settlementsQuery = useQuery({
    queryKey: ["tenant", "finance", "settlements", settlementStatusFilter],
    queryFn: async () => {
      if (settlementStatusFilter === "") {
        return expectData(await api.GET("/merchant/finance/settlements")).settlements
      }
      return expectData(
        await api.GET("/merchant/finance/settlements", {
          params: { query: { status: settlementStatusFilter } }
        })
      ).settlements
    }
  })

  const withdrawalsQuery = useQuery({
    queryKey: ["tenant", "finance", "withdrawals", withdrawalStatusFilter],
    queryFn: async () => {
      if (withdrawalStatusFilter === "") {
        return expectData(await api.GET("/merchant/finance/withdrawals")).withdrawals
      }
      return expectData(
        await api.GET("/merchant/finance/withdrawals", {
          params: { query: { status: withdrawalStatusFilter } }
        })
      ).withdrawals
    }
  })

  const withdrawMutation = useMutation({
    mutationFn: async (input: { amountCents: number; idempotencyKey: string }) =>
      expectData(await api.POST("/merchant/finance/withdrawals", { body: input })),
    onSuccess: (withdrawal) => {
      void queryClient.invalidateQueries({ queryKey: ["tenant", "finance"] })
      setAmountText("")
      setWithdrawKey(makeIdempotencyKey("withdraw"))
      setFormError(undefined)
      setNotice(`提现申请已提交：${formatCents(withdrawal.amountCents)}。`)
    }
  })

  const balance = balanceQuery.data
  const settlements: ReadonlyArray<MerchantSettlement> = settlementsQuery.data ?? []
  const withdrawals: ReadonlyArray<MerchantWithdrawal> = withdrawalsQuery.data ?? []
  const withdrawErrorText =
    formError ?? (withdrawMutation.isError ? localizeTenantError(withdrawMutation.error) : undefined)

  const handleSettlementStatusChange = (value: string) => {
    const matched = SETTLEMENT_STATUS_VALUES.find((status) => status === value)
    setSettlementStatusFilter(matched ?? "")
  }

  const handleWithdrawalStatusChange = (value: string) => {
    const matched = WITHDRAWAL_STATUS_VALUES.find((status) => status === value)
    setWithdrawalStatusFilter(matched ?? "")
  }

  const handleWithdraw = (event: FormEvent<HTMLFormElement>) => {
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
    withdrawMutation.mutate({ amountCents, idempotencyKey: withdrawKey })
  }

  return (
    <div data-testid="finance-page" className="flex flex-col gap-6">
      <PageHeader title="资金与提现" description="查看账户余额与结算记录，发起提现申请并追踪处理进度。" />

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
              <form className="flex flex-col gap-4" onSubmit={handleWithdraw}>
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
                {withdrawErrorText === undefined ? null : (
                  <Alert tone="error" data-testid="withdraw-error">
                    {withdrawErrorText}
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
            <span className="text-xs text-muted-foreground">共 {settlements.length} 条结算</span>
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
        ) : settlements.length === 0 ? (
          <EmptyState
            title={settlementStatusFilter === "" ? "暂无结算记录" : "该状态下暂无结算记录"}
            description="平台完成对账后将在此生成结算记录。"
          />
        ) : (
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>业务日期</TableHead>
                  <TableHead className="text-right">结算金额</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>确认时间</TableHead>
                  <TableHead>对账批次</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {settlements.map((settlement) => (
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
                    <TableCell className="text-muted-foreground">
                      {settlement.confirmedAtMs === null
                        ? "-"
                        : formatTimestamp(settlement.confirmedAtMs)}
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
            <span className="text-xs text-muted-foreground">共 {withdrawals.length} 笔提现</span>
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
        ) : withdrawals.length === 0 ? (
          <EmptyState
            title={withdrawalStatusFilter === "" ? "暂无提现记录" : "该状态下暂无提现记录"}
            description="发起提现申请后将在此显示处理进度。"
          />
        ) : (
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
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
                {withdrawals.map((withdrawal) => (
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
                    <TableCell className="text-muted-foreground">
                      {formatTimestamp(withdrawal.createdAtMs)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {withdrawal.decidedAtMs === null
                        ? "-"
                        : formatTimestamp(withdrawal.decidedAtMs)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </section>
    </div>
  )
}
