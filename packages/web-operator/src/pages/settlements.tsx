import { useState } from "react"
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
  expectData,
  formatCents,
  messageOfError,
  useSession,
  type PlatformSettlement
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { formatDateTimeValue, shortId } from "@/features/format"
import { settlementStatusLabels, settlementStatusTone, type SettlementStatus } from "@/lib/labels"

type StatusFilter = SettlementStatus | ""

const STATUS_OPTIONS: ReadonlyArray<{ readonly value: StatusFilter; readonly label: string }> = [
  { value: "", label: "全部" },
  { value: "pending", label: "待确认" },
  { value: "confirmed", label: "已确认" }
]

export const SettlementsPage = () => {
  const queryClient = useQueryClient()
  const { session } = useSession()
  const canManage = session?.actor.roles.includes("platform_admin") ?? false

  const [status, setStatus] = useState<StatusFilter>("")
  const [tenantId, setTenantId] = useState("")
  const [confirmTarget, setConfirmTarget] = useState<PlatformSettlement | undefined>(undefined)
  const [dialogError, setDialogError] = useState<string | undefined>(undefined)

  const merchantsQuery = useQuery({
    queryKey: ["operator", "merchants"],
    queryFn: async () => expectData(await api.GET("/platform/merchants"))
  })

  const settlementsQuery = useQuery({
    queryKey: ["operator", "settlements", status, tenantId],
    queryFn: async () => {
      const query: { status?: string; tenantId?: string } = {}
      if (status !== "") query.status = status
      if (tenantId !== "") query.tenantId = tenantId
      return expectData(await api.GET("/platform/finance/settlements", { params: { query } }))
    }
  })

  const confirmMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(
        await api.POST("/platform/finance/settlements/{id}/confirm", {
          params: { path: { id } }
        })
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operator", "settlements"] })
      setConfirmTarget(undefined)
      setDialogError(undefined)
    },
    onError: (error) => setDialogError(messageOfError(error))
  })

  const merchants = merchantsQuery.data?.merchants ?? []
  const merchantNames = new Map(
    merchants.map((merchant) => [merchant.tenant.id, merchant.tenant.name])
  )
  const merchantName = (id: string): string => merchantNames.get(id) ?? id

  const settlements = settlementsQuery.data?.settlements ?? []

  const openConfirm = (settlement: PlatformSettlement) => {
    setConfirmTarget(settlement)
    setDialogError(undefined)
  }

  const closeConfirm = () => {
    if (confirmMutation.isPending) return
    setConfirmTarget(undefined)
    setDialogError(undefined)
  }

  const submitConfirm = () => {
    if (confirmTarget === undefined) return
    setDialogError(undefined)
    confirmMutation.mutate(confirmTarget.id)
  }

  return (
    <div data-testid="settlements-page" className="flex flex-col gap-4">
      <PageHeader title="结算管理" description="查看商户结算单并确认入账，确认操作幂等。" />

      {canManage ? null : (
        <Alert tone="info">仅平台管理员可操作：当前账号为只读权限，无法确认结算。</Alert>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Field label="结算状态" htmlFor="settlement-status-filter" className="w-44">
          <Select
            id="settlement-status-filter"
            data-testid="settlement-status-filter"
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
        <Field label="商户" htmlFor="settlement-tenant-filter" className="w-64">
          <Select
            id="settlement-tenant-filter"
            data-testid="settlement-tenant-filter"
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

      {settlementsQuery.isLoading ? (
        <LoadingState label="加载结算单…" />
      ) : settlementsQuery.isError ? (
        <ErrorState
          message={messageOfError(settlementsQuery.error)}
          onRetry={() => void settlementsQuery.refetch()}
        />
      ) : settlements.length === 0 ? (
        <EmptyState title="暂无结算单" description="当前筛选条件下没有结算单。" />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>商户</TableHead>
                <TableHead>业务日期</TableHead>
                <TableHead>结算金额</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead>确认信息</TableHead>
                <TableHead>对账批次</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {settlements.map((settlement) => {
                const confirming =
                  confirmMutation.isPending && confirmMutation.variables === settlement.id
                return (
                  <TableRow
                    key={settlement.id}
                    data-testid="settlement-row"
                    data-settlement-id={settlement.id}
                  >
                    <TableCell>
                      <p className="font-medium text-foreground">
                        {merchantName(settlement.tenantId)}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {settlement.tenantId}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{settlement.businessDate}</TableCell>
                    <TableCell className="tabular-nums">
                      {formatCents(settlement.amountCents)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={settlementStatusTone[settlement.status]}>
                        {settlementStatusLabels[settlement.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDateTimeValue(settlement.createdAtMs)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {settlement.status === "confirmed" ? (
                        <div className="flex flex-col gap-0.5">
                          <span className="whitespace-nowrap">
                            {settlement.confirmedAtMs === null
                              ? "-"
                              : formatDateTimeValue(settlement.confirmedAtMs)}
                          </span>
                          <span>{settlement.confirmedBy ?? "-"}</span>
                        </div>
                      ) : (
                        "-"
                      )}
                    </TableCell>
                    <TableCell
                      className="font-mono text-[11px] text-muted-foreground"
                      title={settlement.reconciliationRunId}
                    >
                      {shortId(settlement.reconciliationRunId)}
                    </TableCell>
                    <TableCell>
                      {settlement.status === "pending" ? (
                        <Button
                          type="button"
                          size="sm"
                          data-testid="settlement-confirm-button"
                          disabled={!canManage || confirming}
                          onClick={() => openConfirm(settlement)}
                        >
                          确认结算
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">已入账</span>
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
        open={confirmTarget !== undefined}
        onOpenChange={(open) => {
          if (!open) closeConfirm()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认结算</DialogTitle>
            <DialogDescription>
              确认后将把应收结转为商户余额并入账，操作幂等。
            </DialogDescription>
          </DialogHeader>
          {confirmTarget === undefined ? null : (
            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
              <p>
                <span className="text-muted-foreground">商户：</span>
                {merchantName(confirmTarget.tenantId)}
              </p>
              <p>
                <span className="text-muted-foreground">业务日期：</span>
                {confirmTarget.businessDate}
              </p>
              <p>
                <span className="text-muted-foreground">结算金额：</span>
                {formatCents(confirmTarget.amountCents)}
              </p>
            </div>
          )}
          {dialogError === undefined ? null : (
            <Alert tone="error" data-testid="settlement-error">
              {dialogError}
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={confirmMutation.isPending}
              onClick={closeConfirm}
            >
              取消
            </Button>
            <Button
              type="button"
              data-testid="settlement-confirm-submit"
              disabled={confirmMutation.isPending || confirmTarget === undefined || !canManage}
              onClick={submitConfirm}
            >
              {confirmMutation.isPending ? "确认中…" : "确认结算"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
