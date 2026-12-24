import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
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
  messageOfError,
  type RequestResult
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import {
  orderStatusLabels,
  orderStatusTone,
  refundReasonLabels,
  refundStatusLabels,
  refundStatusTone,
  type RefundReason
} from "@/lib/labels"
import { formatTimestamp } from "@/lib/time"

interface Notice {
  readonly tone: "success" | "error"
  readonly message: string
}

const paymentStatusLabels: Readonly<Record<string, string>> = {
  initiated: "发起中",
  created: "已创建",
  paid: "已支付",
  captured: "已收款",
  refunded: "已退款"
}

const paymentStatusLabel = (status: string): string => paymentStatusLabels[status] ?? status

const shipmentStatusLabels: Readonly<Record<string, string>> = {
  pending: "待发货",
  shipped: "已发货",
  delivered: "已送达"
}

const shipmentStatusLabel = (status: string): string => shipmentStatusLabels[status] ?? status

const canRefundStatus = (status: string): boolean =>
  status === "paid" || status === "fulfilling" || status === "shipped" || status === "completed"

interface DeliverBody {
  readonly carrier: string
  readonly trackingNo: string
}

type DeliverPost = (
  path: "/merchant/orders/{id}/deliver",
  options: {
    readonly params: { readonly path: { readonly id: string } }
    readonly body: DeliverBody
  }
) => Promise<RequestResult<unknown>>

const postDeliver = api.POST as unknown as DeliverPost

const SummaryItem = ({ label, value }: { readonly label: string; readonly value: string }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="break-words text-sm font-medium tabular-nums text-foreground">{value}</dd>
  </div>
)

export const OrderDetailPage = ({ orderId }: { readonly orderId: string }) => {
  const queryClient = useQueryClient()

  const [notice, setNotice] = useState<Notice | undefined>(undefined)
  const [refundReason, setRefundReason] = useState<RefundReason>("full")
  const [refundAmount, setRefundAmount] = useState("")
  const [refundFormError, setRefundFormError] = useState<string | undefined>(undefined)
  const [refundKey, setRefundKey] = useState(() => makeIdempotencyKey("refund"))
  const [deliverCarrier, setDeliverCarrier] = useState("SF Express")
  const [deliverTrackingNo, setDeliverTrackingNo] = useState(() => `SF${Date.now()}`)

  const orderQuery = useQuery({
    queryKey: ["tenant", "order", orderId],
    queryFn: async () =>
      expectData(await api.GET("/merchant/orders/{id}", { params: { path: { id: orderId } } }))
  })

  const deliverMutation = useMutation({
    mutationFn: async (input: { orderId: string; carrier: string; trackingNo: string }) =>
      expectData(
        await postDeliver("/merchant/orders/{id}/deliver", {
          params: { path: { id: input.orderId } },
          body: { carrier: input.carrier, trackingNo: input.trackingNo }
        })
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenant", "order", orderId] })
      void queryClient.invalidateQueries({ queryKey: ["tenant", "orders"] })
    }
  })

  const refundMutation = useMutation({
    mutationFn: async (input: {
      orderId: string
      reason: RefundReason
      amountCents: number | null
      idempotencyKey: string
    }) =>
      expectData(
        await api.POST("/merchant/orders/{id}/refund", {
          params: { path: { id: input.orderId } },
          body: {
            reason: input.reason,
            amountCents: input.amountCents,
            idempotencyKey: input.idempotencyKey
          }
        })
      ),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["tenant", "order", orderId] })
      void queryClient.invalidateQueries({ queryKey: ["tenant", "orders"] })
      setRefundKey(makeIdempotencyKey("refund"))
      setRefundAmount("")
      setRefundFormError(undefined)
      setNotice({
        tone: "success",
        message: `退款已提交：${refundReasonLabels[result.refund.reason]} ${formatCents(result.refund.amountCents, result.order.currency)}。`
      })
    }
  })

  const view = orderQuery.data

  const handleDeliver = () => {
    if (deliverMutation.isPending) return
    const carrier = deliverCarrier.trim()
    const trackingNo = deliverTrackingNo.trim()
    if (carrier.length === 0 || trackingNo.length === 0) {
      setNotice({ tone: "error", message: "请填写物流公司与物流单号。" })
      return
    }
    setNotice(undefined)
    deliverMutation.mutate(
      { orderId, carrier, trackingNo },
      {
        onSuccess: () => {
          setNotice({ tone: "success", message: "已发货，等待消费者确认收货。" })
        },
        onError: (error) => {
          setNotice({ tone: "error", message: messageOfError(error) })
        }
      }
    )
  }

  const handleRefundReasonChange = (value: string) => {
    if (value === "full" || value === "partial" || value === "timeout") {
      setRefundReason(value)
      setRefundFormError(undefined)
      refundMutation.reset()
    }
  }

  const handleRefund = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (refundMutation.isPending) return
    setRefundFormError(undefined)
    setNotice(undefined)
    let amountCents: number | null = null
    if (refundReason === "partial") {
      const parsed = bytesToCents(refundAmount)
      if (parsed === undefined || parsed <= 0) {
        setRefundFormError("请输入有效的部分退款金额（元，最多两位小数）。")
        return
      }
      amountCents = parsed
    }
    refundMutation.mutate({
      orderId,
      reason: refundReason,
      amountCents,
      idempotencyKey: refundKey
    })
  }

  const refundErrorText =
    refundFormError ?? (refundMutation.isError ? messageOfError(refundMutation.error) : undefined)
  const canRefund = view !== undefined && canRefundStatus(view.order.status)

  return (
    <div data-testid="order-detail-page" className="flex flex-col gap-5">
      <PageHeader
        title="订单详情"
        description={view === undefined ? `订单 ${orderId}` : `订单号 ${view.order.orderNo}`}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/orders">返回订单列表</Link>
          </Button>
        }
      />

      {notice === undefined ? null : (
        <Alert tone={notice.tone} data-testid="order-detail-notice">
          {notice.message}
        </Alert>
      )}

      {orderQuery.isPending ? (
        <LoadingState label="正在加载订单详情…" />
      ) : orderQuery.isError ? (
        <ErrorState message={messageOfError(orderQuery.error)} onRetry={() => void orderQuery.refetch()} />
      ) : view === undefined ? (
        <EmptyState title="未找到订单" description="订单可能不存在或无权访问。" />
      ) : (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">订单信息</CardTitle>
                  <Badge
                    variant={orderStatusTone[view.order.status]}
                    data-testid="order-detail-status"
                    data-status={view.order.status}
                  >
                    {orderStatusLabels[view.order.status]}
                  </Badge>
                </div>
                {view.order.status === "fulfilling" ? (
                  <Button
                    type="button"
                    onClick={handleDeliver}
                    disabled={deliverMutation.isPending}
                    data-testid="order-deliver-button"
                  >
                    {deliverMutation.isPending ? (
                      <>
                        <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                        发货中…
                      </>
                    ) : (
                      "发货"
                    )}
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-3">
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                <SummaryItem label="订单号" value={view.order.orderNo} />
                <SummaryItem
                  label="商品金额"
                  value={formatCents(view.order.subtotalCents, view.order.currency)}
                />
                <SummaryItem
                  label="优惠金额"
                  value={formatCents(view.order.discountCents, view.order.currency)}
                />
                <SummaryItem
                  label="应付金额"
                  value={formatCents(view.order.payableCents, view.order.currency)}
                />
                <SummaryItem
                  label="实付金额"
                  value={formatCents(view.order.paidCents, view.order.currency)}
                />
                <SummaryItem
                  label="平台佣金"
                  value={formatCents(view.order.commissionCents, view.order.currency)}
                />
                <SummaryItem
                  label="已退款金额"
                  value={formatCents(view.order.refundedCents, view.order.currency)}
                />
                <SummaryItem label="优惠券" value={view.order.couponCode ?? "未使用"} />
                <SummaryItem label="下单时间" value={formatTimestamp(view.order.createdAtMs)} />
                <SummaryItem
                  label="支付时间"
                  value={view.order.paidAtMs === null ? "-" : formatTimestamp(view.order.paidAtMs)}
                />
              </dl>
              {view.order.cancelReason === null ? null : (
                <Alert tone="warning">取消原因：{view.order.cancelReason}</Alert>
              )}
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle className="text-base">订单商品</CardTitle>
              <CardDescription>共 {view.items.length} 个明细</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pt-2 pb-0">
              {view.items.length === 0 ? (
                <EmptyState className="mx-5 mb-5" title="暂无商品明细" />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>商品</TableHead>
                      <TableHead>SKU</TableHead>
                      <TableHead className="text-right">数量</TableHead>
                      <TableHead className="text-right">单价</TableHead>
                      <TableHead>库存回补</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="font-medium text-foreground">{item.productTitle}</TableCell>
                        <TableCell>{item.skuName}</TableCell>
                        <TableCell className="text-right tabular-nums">{item.qty}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCents(item.unitPriceCents, view.order.currency)}
                        </TableCell>
                        <TableCell>{item.restocked ? "已回补" : "未回补"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">支付信息</CardTitle>
              </CardHeader>
              <CardContent className="pt-3">
                {view.payment === null ? (
                  <p className="text-sm text-muted-foreground">暂无支付信息。</p>
                ) : (
                  <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                    <SummaryItem label="支付渠道" value={view.payment.provider} />
                    <SummaryItem label="渠道支付单号" value={view.payment.providerPaymentId} />
                    <SummaryItem label="支付状态" value={paymentStatusLabel(view.payment.status)} />
                    <SummaryItem
                      label="支付金额"
                      value={formatCents(view.payment.amountCents, view.order.currency)}
                    />
                  </dl>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">物流信息</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 pt-3">
                {view.order.status === "fulfilling" ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="物流公司" htmlFor="order-deliver-carrier">
                      <Input
                        id="order-deliver-carrier"
                        data-testid="order-deliver-carrier-input"
                        value={deliverCarrier}
                        onChange={(event) => setDeliverCarrier(event.target.value)}
                      />
                    </Field>
                    <Field label="物流单号" htmlFor="order-deliver-tracking-no">
                      <Input
                        id="order-deliver-tracking-no"
                        data-testid="order-deliver-tracking-input"
                        value={deliverTrackingNo}
                        onChange={(event) => setDeliverTrackingNo(event.target.value)}
                      />
                    </Field>
                  </div>
                ) : null}
                {view.shipment === null ? (
                  <p className="text-sm text-muted-foreground">暂无发货信息。</p>
                ) : (
                  <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                    <SummaryItem label="发货单号" value={view.shipment.id} />
                    <SummaryItem
                      label="物流状态"
                      value={shipmentStatusLabel(view.shipment.status)}
                    />
                    <SummaryItem label="创建时间" value={formatTimestamp(view.shipment.createdAtMs)} />
                    <SummaryItem label="更新时间" value={formatTimestamp(view.shipment.updatedAtMs)} />
                  </dl>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle className="text-base">退款记录</CardTitle>
              <CardDescription>共 {view.refunds.length} 条退款记录</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pt-2 pb-0">
              {view.refunds.length === 0 ? (
                <EmptyState
                  className="mx-5 mb-5"
                  title="暂无退款记录"
                  description="发起退款后将在此显示退款进度。"
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>退款原因</TableHead>
                      <TableHead className="text-right">退款金额</TableHead>
                      <TableHead>状态</TableHead>
                      <TableHead>申请时间</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.refunds.map((refund) => (
                      <TableRow key={refund.id}>
                        <TableCell className="font-medium text-foreground">
                          {refundReasonLabels[refund.reason]}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCents(refund.amountCents, view.order.currency)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={refundStatusTone[refund.status]}>
                            {refundStatusLabels[refund.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {formatTimestamp(refund.createdAtMs)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {canRefund ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">发起退款</CardTitle>
                <CardDescription>支持全额退款、部分退款与超时退款；部分退款需填写退款金额。</CardDescription>
              </CardHeader>
              <CardContent className="pt-3">
                <form className="flex flex-col gap-4" onSubmit={handleRefund}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="退款类型" htmlFor="refund-reason">
                      <Select
                        id="refund-reason"
                        data-testid="refund-reason-select"
                        value={refundReason}
                        onChange={(event) => handleRefundReasonChange(event.target.value)}
                      >
                        <option value="full">{refundReasonLabels.full}</option>
                        <option value="partial">{refundReasonLabels.partial}</option>
                        <option value="timeout">{refundReasonLabels.timeout}</option>
                      </Select>
                    </Field>
                    {refundReason === "partial" ? (
                      <Field label="退款金额（元）" htmlFor="refund-amount" hint="最多两位小数，金额需大于 0">
                        <Input
                          id="refund-amount"
                          data-testid="refund-amount-input"
                          inputMode="decimal"
                          placeholder="例如：20 或 20.50"
                          value={refundAmount}
                          onChange={(event) => {
                            setRefundAmount(event.target.value)
                            setRefundFormError(undefined)
                            if (refundMutation.isError) refundMutation.reset()
                          }}
                        />
                      </Field>
                    ) : null}
                  </div>
                  {refundErrorText === undefined ? null : <Alert tone="error">{refundErrorText}</Alert>}
                  <div className="flex justify-end">
                    <Button type="submit" data-testid="refund-submit-button" disabled={refundMutation.isPending}>
                      {refundMutation.isPending ? (
                        <>
                          <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                          提交中…
                        </>
                      ) : (
                        "发起退款"
                      )}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  )
}
