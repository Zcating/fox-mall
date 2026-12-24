import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Loader2, RefreshCw, Undo2 } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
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
  Textarea,
  expectData,
  formatCents,
  useSession,
  type MerchantRefundRequest
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { localizeTenantError } from "@/lib/error-text"
import {
  refundRequestStatusLabels,
  refundRequestStatusTone,
  type RefundRequestStatus
} from "@/lib/labels"
import { formatTimestamp } from "@/lib/time"

const REFUND_REQUEST_STATUS_VALUES: ReadonlyArray<RefundRequestStatus> = [
  "pending",
  "approved",
  "rejected"
]

interface Notice {
  readonly tone: "success" | "error"
  readonly message: string
}

interface DecisionTarget {
  readonly id: string
  readonly orderId: string
  readonly amountCents: number
  readonly reason: string
  readonly kind: "approve" | "reject"
}

const shortId = (value: string): string => (value.length <= 10 ? value : value.slice(-10))

const isAdminSession = (roles: ReadonlyArray<string> | undefined): boolean =>
  roles !== undefined && roles.includes("merchant_admin")

const DetailItem = ({ label, value }: { readonly label: string; readonly value: string }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="break-words text-sm font-medium text-foreground">{value}</dd>
  </div>
)

export const RefundRequestsPage = () => {
  const queryClient = useQueryClient()
  const { session } = useSession()
  const isAdmin = isAdminSession(session?.actor.roles)

  const [statusFilter, setStatusFilter] = useState<RefundRequestStatus | "">("")
  const [notice, setNotice] = useState<Notice | undefined>(undefined)
  const [detailId, setDetailId] = useState<string | undefined>(undefined)
  const [decision, setDecision] = useState<DecisionTarget | undefined>(undefined)
  const [decisionNote, setDecisionNote] = useState("")
  const [decisionFormError, setDecisionFormError] = useState<string | undefined>(undefined)

  const refundRequestsQuery = useQuery({
    queryKey: ["tenant", "refund-requests", statusFilter],
    queryFn: async () => {
      if (statusFilter === "") {
        return expectData(
          await api.GET("/merchant/refund-requests", { params: { query: { limit: "50" } } })
        ).refundRequests
      }
      return expectData(
        await api.GET("/merchant/refund-requests", {
          params: { query: { status: statusFilter, limit: "50" } }
        })
      ).refundRequests
    }
  })

  const detailQuery = useQuery({
    queryKey: ["tenant", "refund-request", detailId ?? ""],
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
      void queryClient.invalidateQueries({ queryKey: ["tenant", "refund-requests"] })
      void queryClient.invalidateQueries({ queryKey: ["tenant", "refund-request", result.id] })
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
      void queryClient.invalidateQueries({ queryKey: ["tenant", "refund-requests"] })
      void queryClient.invalidateQueries({ queryKey: ["tenant", "refund-request", result.id] })
    }
  })

  const refundRequests: ReadonlyArray<MerchantRefundRequest> = refundRequestsQuery.data ?? []
  const detail = detailQuery.data
  const detailRefund: MerchantRefundRequest | undefined =
    detail ?? refundRequests.find((item) => item.id === detailId)

  const decisionPending = approveMutation.isPending || rejectMutation.isPending
  const decisionErrorText =
    decisionFormError ??
    (decision?.kind === "approve" && approveMutation.isError
      ? localizeTenantError(approveMutation.error)
      : decision?.kind === "reject" && rejectMutation.isError
        ? localizeTenantError(rejectMutation.error)
        : undefined)

  const handleStatusChange = (value: string) => {
    const matched = REFUND_REQUEST_STATUS_VALUES.find((status) => status === value)
    setStatusFilter(matched ?? "")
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

  const closeDecision = () => {
    setDecision(undefined)
    setDecisionNote("")
    setDecisionFormError(undefined)
    approveMutation.reset()
    rejectMutation.reset()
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
            setNotice({
              tone: "success",
              message: `退款申请 ${shortId(result.id)} 已同意。`
            })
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
          setNotice({
            tone: "success",
            message: `退款申请 ${shortId(result.id)} 已拒绝。`
          })
        }
      }
    )
  }

  const handleDecisionNoteChange = (value: string) => {
    setDecisionNote(value)
    setDecisionFormError(undefined)
    if (approveMutation.isError) approveMutation.reset()
    if (rejectMutation.isError) rejectMutation.reset()
  }

  return (
    <div data-testid="refund-requests-page" className="flex flex-col gap-5">
      <PageHeader title="退款申请" description="审核消费者发起的退款申请，同意后按退款策略执行退款。" />

      {notice === undefined ? null : (
        <Alert tone={notice.tone} data-testid="refund-requests-notice">
          {notice.message}
        </Alert>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full max-w-52">
          <Field label="申请状态" htmlFor="refund-status-filter">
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
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">共 {refundRequests.length} 条申请</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refundRequestsQuery.refetch()}
            disabled={refundRequestsQuery.isFetching}
          >
            <RefreshCw
              className={refundRequestsQuery.isFetching ? "size-3.5 animate-spin" : "size-3.5"}
              strokeWidth={1.7}
            />
            刷新
          </Button>
        </div>
      </div>

      {refundRequestsQuery.isPending ? (
        <LoadingState label="正在加载退款申请…" />
      ) : refundRequestsQuery.isError ? (
        <ErrorState
          message={localizeTenantError(refundRequestsQuery.error)}
          onRetry={() => void refundRequestsQuery.refetch()}
        />
      ) : refundRequests.length === 0 ? (
        <EmptyState
          title={statusFilter === "" ? "暂无退款申请" : "该状态下暂无退款申请"}
          description={
            statusFilter === ""
              ? "消费者发起退款申请后将在此显示。"
              : "可切换申请状态筛选查看其他申请。"
          }
          action={
            statusFilter === "" ? undefined : (
              <Button type="button" variant="outline" size="sm" onClick={() => setStatusFilter("")}>
                清除筛选
              </Button>
            )
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {refundRequests.map((row) => (
            <Card key={row.id} data-testid="refund-request-row" data-refund-request-id={row.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base">退款申请 {shortId(row.id)}</CardTitle>
                      <Badge variant={refundRequestStatusTone[row.status]}>
                        {refundRequestStatusLabels[row.status]}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      申请时间：{formatTimestamp(row.createdAtMs)}
                    </p>
                  </div>
                  <span className="text-base font-semibold tabular-nums text-foreground">
                    {formatCents(row.amountCents)}
                  </span>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 pt-0">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <span className="text-muted-foreground">
                    订单：
                    <Link
                      to="/orders/$orderId"
                      params={{ orderId: row.orderId }}
                      className="font-medium text-primary underline-offset-4 hover:underline"
                    >
                      查看订单
                    </Link>
                  </span>
                  <span className="text-muted-foreground">
                    订单号：<span className="text-foreground">{row.orderId}</span>
                  </span>
                </div>
                <p className="whitespace-pre-line text-sm text-foreground">退款原因：{row.reason}</p>
                {row.status === "pending" ? null : (
                  <div className="flex flex-col gap-1 rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                    <span>处理备注：{row.decisionNote ?? "-"}</span>
                    <span>
                      处理时间：
                      {row.decidedAtMs === null ? "-" : formatTimestamp(row.decidedAtMs)}
                    </span>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="refund-detail-button"
                    onClick={() => setDetailId(row.id)}
                  >
                    <Undo2 className="size-3.5" strokeWidth={1.7} />
                    详情
                  </Button>
                  {row.status === "pending" && isAdmin ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        data-testid="refund-approve-button"
                        disabled={decisionPending}
                        onClick={() => openDecision(row, "approve")}
                      >
                        同意
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        data-testid="refund-reject-button"
                        disabled={decisionPending}
                        onClick={() => openDecision(row, "reject")}
                      >
                        拒绝
                      </Button>
                    </>
                  ) : null}
                  {row.status === "pending" && !isAdmin ? (
                    <span className="text-xs text-muted-foreground">仅商户管理员可操作</span>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={detailId !== undefined}
        onOpenChange={(open) => {
          if (!open) setDetailId(undefined)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>退款申请详情</DialogTitle>
            <DialogDescription>
              {detailRefund === undefined ? "" : `申请编号 ${detailRefund.id}`}
            </DialogDescription>
          </DialogHeader>
          {detailQuery.isPending && detail === undefined ? (
            <LoadingState label="正在加载退款申请详情…" />
          ) : detailQuery.isError && detail === undefined ? (
            <ErrorState
              message={localizeTenantError(detailQuery.error)}
              onRetry={() => void detailQuery.refetch()}
            />
          ) : detailRefund === undefined ? (
            <EmptyState title="未找到退款申请" description="退款申请可能不存在或无权访问。" />
          ) : (
            <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
              <DetailItem label="申请编号" value={detailRefund.id} />
              <DetailItem label="订单编号" value={detailRefund.orderId} />
              <DetailItem label="客户编号" value={detailRefund.customerId} />
              <DetailItem label="退款金额" value={formatCents(detailRefund.amountCents)} />
              <DetailItem label="退款原因" value={detailRefund.reason} />
              <DetailItem
                label="状态"
                value={refundRequestStatusLabels[detailRefund.status]}
              />
              <DetailItem label="处理备注" value={detailRefund.decisionNote ?? "-"} />
              <DetailItem label="处理人" value={detailRefund.decidedBy ?? "-"} />
              <DetailItem
                label="处理时间"
                value={
                  detailRefund.decidedAtMs === null ? "-" : formatTimestamp(detailRefund.decidedAtMs)
                }
              />
              <DetailItem label="退款单号" value={detailRefund.refundId ?? "-"} />
              <DetailItem label="幂等键" value={detailRefund.idempotencyKey} />
              <DetailItem
                label="创建时间"
                value={formatTimestamp(detailRefund.createdAtMs)}
              />
              <DetailItem
                label="更新时间"
                value={formatTimestamp(detailRefund.updatedAtMs)}
              />
            </dl>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={decision !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDecision()
        }}
      >
        <DialogContent>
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
