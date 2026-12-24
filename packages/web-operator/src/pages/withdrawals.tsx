import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Alert,
  Badge,
  Button,
  Card,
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
  expectData,
  formatCents,
  messageOfError,
  useSession,
  type PlatformWithdrawal
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { formatDateTimeValue, shortId } from "@/features/format"
import { withdrawalStatusLabels, withdrawalStatusTone, type WithdrawalStatus } from "@/lib/labels"

type StatusFilter = WithdrawalStatus | ""

const STATUS_OPTIONS: ReadonlyArray<{ readonly value: StatusFilter; readonly label: string }> = [
  { value: "", label: "全部" },
  { value: "requested", label: "处理中" },
  { value: "paid", label: "已打款" },
  { value: "rejected", label: "已拒绝" }
]

type DecisionMode = "approve" | "reject"

type DecisionState = {
  readonly mode: DecisionMode
  readonly withdrawal: PlatformWithdrawal
}

type DecisionVariables = {
  readonly mode: DecisionMode
  readonly id: string
  readonly note: string
}

export const WithdrawalsPage = () => {
  const queryClient = useQueryClient()
  const { session } = useSession()
  const canManage = session?.actor.roles.includes("platform_admin") ?? false

  const [status, setStatus] = useState<StatusFilter>("")
  const [tenantId, setTenantId] = useState("")
  const [decision, setDecision] = useState<DecisionState | undefined>(undefined)
  const [note, setNote] = useState("")
  const [dialogError, setDialogError] = useState<string | undefined>(undefined)

  const merchantsQuery = useQuery({
    queryKey: ["operator", "merchants"],
    queryFn: async () => expectData(await api.GET("/platform/merchants"))
  })

  const withdrawalsQuery = useQuery({
    queryKey: ["operator", "withdrawals", status, tenantId],
    queryFn: async () => {
      const query: { status?: string; tenantId?: string } = {}
      if (status !== "") query.status = status
      if (tenantId !== "") query.tenantId = tenantId
      return expectData(await api.GET("/platform/finance/withdrawals", { params: { query } }))
    }
  })

  const decisionMutation = useMutation({
    mutationFn: async (variables: DecisionVariables) => {
      if (variables.mode === "approve") {
        return expectData(
          await api.POST("/platform/finance/withdrawals/{id}/approve", {
            params: { path: { id: variables.id } },
            body: { note: variables.note === "" ? null : variables.note }
          })
        )
      }
      return expectData(
        await api.POST("/platform/finance/withdrawals/{id}/reject", {
          params: { path: { id: variables.id } },
          body: { note: variables.note }
        })
      )
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operator", "withdrawals"] })
      setDecision(undefined)
      setNote("")
      setDialogError(undefined)
    },
    onError: (error) => setDialogError(messageOfError(error))
  })

  const merchants = merchantsQuery.data?.merchants ?? []
  const merchantNames = new Map(
    merchants.map((merchant) => [merchant.tenant.id, merchant.tenant.name])
  )
  const merchantName = (id: string): string => merchantNames.get(id) ?? id

  const withdrawals = withdrawalsQuery.data?.withdrawals ?? []

  const openDecision = (mode: DecisionMode, withdrawal: PlatformWithdrawal) => {
    setDecision({ mode, withdrawal })
    setNote("")
    setDialogError(undefined)
  }

  const closeDecision = () => {
    if (decisionMutation.isPending) return
    setDecision(undefined)
    setNote("")
    setDialogError(undefined)
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (decision === undefined) return
    const trimmed = note.trim()
    if (decision.mode === "reject" && trimmed === "") {
      setDialogError("请填写拒绝原因。")
      return
    }
    setDialogError(undefined)
    decisionMutation.mutate({
      mode: decision.mode,
      id: decision.withdrawal.id,
      note: trimmed
    })
  }

  const pending = decisionMutation.isPending
  const trimming = note.trim()
  const submitDisabled = pending || decision === undefined || (decision.mode === "reject" && trimming === "")

  return (
    <div data-testid="withdrawals-page" className="flex flex-col gap-4">
      <PageHeader title="提现管理" description="审核商户提现申请，同意后按模拟打款出账，操作幂等。" />

      {canManage ? null : (
        <Alert tone="info">仅平台管理员可操作：当前账号为只读权限，无法同意或拒绝提现。</Alert>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Field label="提现状态" htmlFor="withdrawals-status-filter" className="w-44">
          <Select
            id="withdrawals-status-filter"
            data-testid="withdrawals-status-filter"
            value={status}
            onChange={(event) => {
              const next = STATUS_OPTIONS.find((option) => option.value === event.target.value)
              if (next !== undefined) setStatus(next.value)
            }}
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="商户" htmlFor="withdrawals-tenant-filter" className="w-64">
          <Select
            id="withdrawals-tenant-filter"
            data-testid="withdrawals-tenant-filter"
            value={tenantId}
            onChange={(event) => setTenantId(event.target.value)}
          >
            <option value="">全部商户</option>
            {merchants.map((merchant) => (
              <option key={merchant.tenant.id} value={merchant.tenant.id}>
                {merchant.tenant.name}（{merchant.tenant.slug}）
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {withdrawalsQuery.isLoading ? (
        <LoadingState label="加载提现申请…" />
      ) : withdrawalsQuery.isError ? (
        <ErrorState
          message={messageOfError(withdrawalsQuery.error)}
          onRetry={() => void withdrawalsQuery.refetch()}
        />
      ) : withdrawals.length === 0 ? (
        <EmptyState title="暂无提现申请" description="当前筛选条件下没有提现申请。" />
      ) : (
        <Card>
          <Table className="min-w-[1000px]">
            <TableHeader>
              <TableRow>
                <TableHead>商户</TableHead>
                <TableHead>提现金额</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>打款流水号</TableHead>
                <TableHead>申请信息</TableHead>
                <TableHead>处理结果</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {withdrawals.map((withdrawal) => {
                const deciding = pending && decisionMutation.variables?.id === withdrawal.id
                const decided = withdrawal.status === "paid" || withdrawal.status === "rejected"
                const merchantLabel = merchantName(withdrawal.tenantId)
                const payoutRef = withdrawal.payoutRef ?? ""
                const decidedAt =
                  withdrawal.decidedAtMs === null ? "-" : formatDateTimeValue(withdrawal.decidedAtMs)
                const decidedBy =
                  withdrawal.decidedBy === null || withdrawal.decidedBy.trim() === ""
                    ? "-"
                    : withdrawal.decidedBy.trim()
                const decisionNote =
                  withdrawal.decisionNote === null || withdrawal.decisionNote.trim() === ""
                    ? "无备注"
                    : withdrawal.decisionNote.trim()
                return (
                  <TableRow
                    key={withdrawal.id}
                    data-testid="withdrawal-row"
                    data-withdrawal-id={withdrawal.id}
                  >
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <span
                          className="max-w-44 truncate font-medium text-foreground"
                          title={merchantLabel}
                        >
                          {merchantLabel}
                        </span>
                        <span
                          className="font-mono text-[11px] text-muted-foreground"
                          title={withdrawal.tenantId}
                        >
                          {shortId(withdrawal.tenantId)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">
                      {formatCents(withdrawal.amountCents)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={withdrawalStatusTone[withdrawal.status]}>
                        {withdrawalStatusLabels[withdrawal.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {payoutRef === "" ? (
                        <span className="text-xs text-muted-foreground">-</span>
                      ) : (
                        <span
                          className="font-mono text-[11px] text-muted-foreground"
                          title={payoutRef}
                        >
                          {shortId(payoutRef, 14)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs tabular-nums text-foreground">
                          {formatDateTimeValue(withdrawal.createdAtMs)}
                        </span>
                        <span
                          className="font-mono text-[11px] text-muted-foreground"
                          title={withdrawal.requestedBy}
                        >
                          {shortId(withdrawal.requestedBy)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {decided ? (
                        <div className="flex flex-col gap-0.5 text-xs">
                          <span className="whitespace-nowrap text-foreground">
                            <span className="tabular-nums">{decidedAt}</span>
                            <span className="text-muted-foreground">{" · "}</span>
                            <span className="text-muted-foreground">{decidedBy}</span>
                          </span>
                          <span
                            className="line-clamp-2 max-w-44 text-muted-foreground"
                            title={decisionNote}
                          >
                            {decisionNote}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">-</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {withdrawal.status === "requested" ? (
                        <div className="flex flex-nowrap items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            className="whitespace-nowrap"
                            data-testid="withdrawal-approve-button"
                            disabled={!canManage || deciding}
                            onClick={() => openDecision("approve", withdrawal)}
                          >
                            同意打款
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            className="whitespace-nowrap"
                            data-testid="withdrawal-reject-button"
                            disabled={!canManage || deciding}
                            onClick={() => openDecision("reject", withdrawal)}
                          >
                            拒绝
                          </Button>
                        </div>
                      ) : (
                        <span className="whitespace-nowrap text-xs text-muted-foreground">已处理</span>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog
        open={decision !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDecision()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{decision?.mode === "reject" ? "拒绝提现" : "同意打款"}</DialogTitle>
            <DialogDescription>
              {decision?.mode === "reject"
                ? "拒绝后提现金额不会打款，请填写拒绝原因。"
                : "同意后按模拟打款处理并生成打款流水号（MOCK-PAYOUT-…），操作幂等。"}
            </DialogDescription>
          </DialogHeader>
          {decision === undefined ? null : (
            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
              <p>
                <span className="text-muted-foreground">商户：</span>
                {merchantName(decision.withdrawal.tenantId)}
              </p>
              <p>
                <span className="text-muted-foreground">提现金额：</span>
                {formatCents(decision.withdrawal.amountCents)}
              </p>
            </div>
          )}
          <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <Field
              label={decision?.mode === "reject" ? "拒绝原因（必填）" : "备注（可选）"}
              htmlFor="withdrawal-note"
              hint={
                decision?.mode === "reject"
                  ? "拒绝原因将记录在提现单中。"
                  : "可填写打款备注，留空则不记录备注。"
              }
            >
              <Textarea
                id="withdrawal-note"
                data-testid="withdrawal-note-input"
                placeholder={
                  decision?.mode === "reject" ? "填写拒绝原因" : "填写打款备注（可选）"
                }
                value={note}
                disabled={pending}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            {dialogError === undefined ? null : (
              <Alert tone="error" data-testid="withdrawal-error">
                {dialogError}
              </Alert>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={closeDecision}>
                取消
              </Button>
              <Button
                type="submit"
                variant={decision?.mode === "reject" ? "destructive" : "default"}
                data-testid="withdrawal-decision-submit"
                disabled={submitDisabled || !canManage}
              >
                {pending
                  ? "提交中…"
                  : decision?.mode === "reject"
                    ? "确认拒绝"
                    : "确认打款"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
