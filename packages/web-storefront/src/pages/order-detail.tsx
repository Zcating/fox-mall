import { useState, type FormEvent, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import {
  ChevronLeft,
  CreditCard,
  Loader2,
  MapPin,
  PackageCheck,
  RotateCcw,
  Star,
  Truck,
  Wallet,
  XCircle
} from "lucide-react"
import {
  Alert,
  ApiRequestError,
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
  ErrorState,
  Field,
  Input,
  LoadingState,
  Textarea,
  bytesToCents,
  cn,
  expectData,
  formatCents,
  formatDateTime,
  makeIdempotencyKey,
  messageOfError,
  type CustomerOrder,
  type CustomerOrderItem
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { OrderStatusBadge, Price, ProductImage, Rating, RatingInput } from "@/components"
import {
  canCancelOrder,
  canConfirmReceipt,
  canPayOrder,
  canRequestRefund,
  formatAddress,
  refundRequestStatusLabels,
  refundRequestStatusTone,
  shipmentStatusLabels,
  type BadgeTone,
  type ShipmentStatus
} from "@/lib/labels"

interface OrderDetailPageProps {
  readonly tenantId: string
  readonly orderId: string
}

interface Notice {
  readonly tone: "success" | "error"
  readonly message: string
}

type CustomerRefund = CustomerOrder["refunds"][number]

const paymentStatusLabels: Readonly<Record<string, string>> = {
  initiated: "发起中",
  created: "已创建",
  paid: "已支付",
  captured: "已收款",
  refunded: "已退款"
}

const paymentStatusLabel = (status: string): string => paymentStatusLabels[status] ?? status

const refundReasonLabels: Readonly<Record<CustomerRefund["reason"], string>> = {
  full: "全额退款",
  partial: "部分退款",
  timeout: "超时退款"
}

const refundStatusLabels: Readonly<Record<CustomerRefund["status"], string>> = {
  requested: "退款处理中",
  succeeded: "退款成功",
  failed: "退款失败"
}

const refundStatusTone: Readonly<Record<CustomerRefund["status"], BadgeTone>> = {
  requested: "warning",
  succeeded: "success",
  failed: "destructive"
}

const shipmentStatusTone: Readonly<Record<ShipmentStatus, BadgeTone>> = {
  pending: "warning",
  shipped: "info",
  delivered: "success"
}

const formatTime = (value: number | string | null | undefined): string =>
  typeof value === "number" ? formatDateTime(value) : "-"

const describeOrderError = (error: unknown): string => {
  if (error instanceof ApiRequestError) {
    if (error.status === 404) return "订单不存在或已被删除。"
    if (error.status === 403) return "无权查看该订单。"
  }
  return messageOfError(error)
}

const SummaryRow = ({
  label,
  value,
  tone
}: {
  readonly label: string
  readonly value: string
  readonly tone?: "discount" | undefined
}) => (
  <div className="flex items-baseline justify-between gap-3">
    <span className="text-muted-foreground">{label}</span>
    <span className={cn("tabular-nums", tone === "discount" ? "text-rose-600" : "text-foreground")}>
      {value}
    </span>
  </div>
)

const InfoCard = ({
  icon,
  title,
  children
}: {
  readonly icon: ReactNode
  readonly title: string
  readonly children: ReactNode
}) => (
  <Card>
    <CardHeader className="flex-row items-center gap-2">
      {icon}
      <CardTitle className="text-base">{title}</CardTitle>
    </CardHeader>
    <CardContent className="pt-2">{children}</CardContent>
  </Card>
)

export const OrderDetailPage = ({ tenantId, orderId }: OrderDetailPageProps) => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [notice, setNotice] = useState<Notice | undefined>(undefined)

  const [refundOpen, setRefundOpen] = useState(false)
  const [refundAmount, setRefundAmount] = useState("")
  const [refundReason, setRefundReason] = useState("")
  const [refundKey, setRefundKey] = useState(() => makeIdempotencyKey("refund-req"))
  const [refundError, setRefundError] = useState<string | undefined>(undefined)

  const [reviewItem, setReviewItem] = useState<CustomerOrderItem | undefined>(undefined)
  const [reviewRating, setReviewRating] = useState(5)
  const [reviewContent, setReviewContent] = useState("")
  const [reviewError, setReviewError] = useState<string | undefined>(undefined)

  const orderQuery = useQuery({
    queryKey: ["storefront", "order", tenantId, orderId],
    queryFn: async () =>
      expectData(
        await api.GET("/storefront/orders/{tenantId}/{orderId}", {
          params: { path: { tenantId, orderId } }
        })
      )
  })

  const refreshOrder = () => {
    void queryClient.invalidateQueries({ queryKey: ["storefront", "order", tenantId, orderId] })
    void queryClient.invalidateQueries({ queryKey: ["storefront", "orders"] })
  }

  const payMutation = useMutation({
    mutationFn: async (input: { readonly idempotencyKey: string }) =>
      expectData(
        await api.POST("/storefront/orders/{tenantId}/{orderId}/pay", {
          params: { path: { tenantId, orderId } },
          body: { idempotencyKey: input.idempotencyKey }
        })
      )
  })

  const cancelMutation = useMutation({
    mutationFn: async () =>
      expectData(
        await api.POST("/storefront/orders/{tenantId}/{orderId}/cancel", {
          params: { path: { tenantId, orderId } }
        })
      ),
    onSuccess: refreshOrder
  })

  const receiveMutation = useMutation({
    mutationFn: async () =>
      expectData(
        await api.POST("/storefront/orders/{tenantId}/{orderId}/confirm-receipt", {
          params: { path: { tenantId, orderId } }
        })
      ),
    onSuccess: refreshOrder
  })

  const refundMutation = useMutation({
    mutationFn: async (input: {
      readonly amountCents: number
      readonly reason: string
      readonly idempotencyKey: string
    }) =>
      expectData(
        await api.POST("/storefront/orders/{tenantId}/{orderId}/refund-requests", {
          params: { path: { tenantId, orderId } },
          body: {
            amountCents: input.amountCents,
            reason: input.reason,
            idempotencyKey: input.idempotencyKey
          }
        })
      ),
    onSuccess: refreshOrder
  })

  const reviewMutation = useMutation({
    mutationFn: async (input: {
      readonly itemId: string
      readonly rating: number
      readonly content: string
    }) =>
      expectData(
        await api.POST("/storefront/orders/{tenantId}/{orderId}/items/{itemId}/review", {
          params: { path: { tenantId, orderId, itemId: input.itemId } },
          body: { rating: input.rating, content: input.content }
        })
      ),
    onSuccess: refreshOrder
  })

  const view = orderQuery.data
  const order = view?.order
  const actionPending = payMutation.isPending || cancelMutation.isPending || receiveMutation.isPending

  const handlePay = () => {
    if (order === undefined || actionPending) return
    setNotice(undefined)
    payMutation.mutate(
      { idempotencyKey: makeIdempotencyKey("pay") },
      {
        onSuccess: (payment) => {
          void navigate({
            to: "/pay/$tenantId/$orderId/$paymentId",
            params: { tenantId, orderId, paymentId: payment.id }
          })
        },
        onError: (error) => setNotice({ tone: "error", message: messageOfError(error) })
      }
    )
  }

  const handleCancel = () => {
    if (order === undefined || actionPending) return
    setNotice(undefined)
    cancelMutation.mutate(undefined, {
      onSuccess: () => setNotice({ tone: "success", message: "订单已取消。" }),
      onError: (error) => setNotice({ tone: "error", message: messageOfError(error) })
    })
  }

  const handleReceive = () => {
    if (order === undefined || actionPending) return
    setNotice(undefined)
    receiveMutation.mutate(undefined, {
      onSuccess: () => setNotice({ tone: "success", message: "已确认收货，感谢你的信任。" }),
      onError: (error) => setNotice({ tone: "error", message: messageOfError(error) })
    })
  }

  const openRefundDialog = () => {
    if (order === undefined || actionPending) return
    setRefundAmount(((order.paidCents - order.refundedCents) / 100).toFixed(2))
    setRefundReason("")
    setRefundError(undefined)
    setRefundKey(makeIdempotencyKey("refund-req"))
    refundMutation.reset()
    setRefundOpen(true)
  }

  const closeRefundDialog = () => {
    if (refundMutation.isPending) return
    setRefundOpen(false)
    setRefundError(undefined)
  }

  const handleRefundSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (refundMutation.isPending) return
    const amountCents = bytesToCents(refundAmount)
    if (amountCents === undefined || amountCents <= 0) {
      setRefundError("请输入有效的退款金额（元，最多两位小数且大于 0）。")
      return
    }
    const reason = refundReason.trim()
    if (reason.length === 0) {
      setRefundError("请填写退款原因。")
      return
    }
    setRefundError(undefined)
    refundMutation.mutate(
      { amountCents, reason, idempotencyKey: refundKey },
      {
        onSuccess: () => {
          setRefundOpen(false)
          setRefundReason("")
          setRefundError(undefined)
          setNotice({ tone: "success", message: "退款申请已提交，等待商户审核。" })
        }
      }
    )
  }

  const openReviewDialog = (item: CustomerOrderItem) => {
    if (actionPending) return
    setReviewItem(item)
    setReviewRating(5)
    setReviewContent("")
    setReviewError(undefined)
    reviewMutation.reset()
  }

  const closeReviewDialog = () => {
    if (reviewMutation.isPending) return
    setReviewItem(undefined)
    setReviewError(undefined)
  }

  const handleReviewSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (reviewMutation.isPending || reviewItem === undefined) return
    if (!Number.isInteger(reviewRating) || reviewRating < 1 || reviewRating > 5) {
      setReviewError("请选择 1–5 星评分。")
      return
    }
    const content = reviewContent.trim()
    if (content.length === 0) {
      setReviewError("请填写评价内容。")
      return
    }
    setReviewError(undefined)
    reviewMutation.mutate(
      { itemId: reviewItem.id, rating: reviewRating, content },
      {
        onSuccess: () => {
          setReviewItem(undefined)
          setReviewContent("")
          setReviewRating(5)
          setReviewError(undefined)
          setNotice({ tone: "success", message: "评价已提交，感谢你的分享。" })
        }
      }
    )
  }

  const refundErrorText =
    refundError ?? (refundMutation.isError ? messageOfError(refundMutation.error) : undefined)
  const reviewErrorText =
    reviewError ?? (reviewMutation.isError ? messageOfError(reviewMutation.error) : undefined)

  return (
    <div data-testid="order-detail-page" className="flex flex-col gap-5">
      <Link
        to="/orders"
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" strokeWidth={1.8} />
        返回我的订单
      </Link>

      {orderQuery.isPending ? (
        <LoadingState label="正在加载订单详情…" />
      ) : orderQuery.isError ? (
        <div className="flex flex-col items-start gap-3">
          <ErrorState
            className="w-full"
            message={describeOrderError(orderQuery.error)}
            onRetry={() => void orderQuery.refetch()}
          />
          <Button asChild variant="outline" size="sm">
            <Link to="/orders">返回我的订单</Link>
          </Button>
        </div>
      ) : view === undefined || order === undefined ? (
        <ErrorState message="未找到订单信息。" />
      ) : (
        <>
          {notice === undefined ? null : (
            <Alert
              tone={notice.tone}
              data-testid={notice.tone === "error" ? "order-detail-error" : "order-detail-notice"}
            >
              {notice.message}
            </Alert>
          )}

          <Card>
            <CardContent className="flex flex-wrap items-start justify-between gap-4 p-5">
              <div className="flex min-w-0 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-lg font-semibold tracking-[-0.01em] text-foreground">
                    订单 {order.orderNo}
                  </h1>
                  <span
                    data-testid="order-detail-status"
                    data-status={order.status}
                    className="inline-flex"
                  >
                    <OrderStatusBadge status={order.status} />
                  </span>
                </div>
                <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                  <div className="flex gap-1">
                    <dt>下单时间</dt>
                    <dd className="tabular-nums text-foreground/80">
                      {formatTime(order.createdAtMs)}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt>支付时间</dt>
                    <dd className="tabular-nums text-foreground/80">
                      {order.paidAtMs === null ? "未支付" : formatTime(order.paidAtMs)}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt>更新时间</dt>
                    <dd className="tabular-nums text-foreground/80">
                      {formatTime(order.updatedAtMs)}
                    </dd>
                  </div>
                </dl>
                {order.cancelReason === null ? null : (
                  <p className="text-xs text-muted-foreground">
                    取消原因：<span className="text-foreground">{order.cancelReason}</span>
                  </p>
                )}
              </div>

              {canPayOrder(order.status) ||
              canCancelOrder(order.status) ||
              canConfirmReceipt(order.status) ||
              canRequestRefund(order.status) ? (
                <div className="flex flex-wrap items-center gap-2">
                  {canCancelOrder(order.status) ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="order-detail-cancel-button"
                      disabled={actionPending}
                      onClick={handleCancel}
                      className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      {cancelMutation.isPending ? (
                        <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
                      ) : (
                        <XCircle className="size-3.5" strokeWidth={1.8} />
                      )}
                      {cancelMutation.isPending ? "取消中…" : "取消订单"}
                    </Button>
                  ) : null}
                  {canRequestRefund(order.status) ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="order-refund-request-button"
                      disabled={actionPending}
                      onClick={openRefundDialog}
                    >
                      <RotateCcw className="size-3.5" strokeWidth={1.8} />
                      申请退款
                    </Button>
                  ) : null}
                  {canConfirmReceipt(order.status) ? (
                    <Button
                      type="button"
                      size="sm"
                      data-testid="order-received-button"
                      disabled={actionPending}
                      onClick={handleReceive}
                      className="bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white shadow-sm hover:opacity-95"
                    >
                      {receiveMutation.isPending ? (
                        <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
                      ) : (
                        <PackageCheck className="size-3.5" strokeWidth={1.8} />
                      )}
                      {receiveMutation.isPending ? "确认中…" : "确认收货"}
                    </Button>
                  ) : null}
                  {canPayOrder(order.status) ? (
                    <Button
                      type="button"
                      size="sm"
                      data-testid="order-detail-pay-button"
                      disabled={actionPending}
                      onClick={handlePay}
                      className="bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white shadow-sm hover:opacity-95"
                    >
                      {payMutation.isPending ? (
                        <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
                      ) : (
                        <CreditCard className="size-3.5" strokeWidth={1.8} />
                      )}
                      {payMutation.isPending ? "正在发起支付…" : "去支付"}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex flex-col gap-5">
              <Card className="overflow-hidden">
                <CardHeader className="flex-row items-center justify-between gap-2 border-b border-border bg-muted/30 pb-4">
                  <CardTitle className="text-base">商品清单</CardTitle>
                  <CardDescription>共 {view.items.length} 种商品</CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  {view.items.length === 0 ? (
                    <p className="px-5 py-6 text-center text-xs text-muted-foreground">暂无商品明细</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {view.items.map((item) => {
                        const review = view.reviews.find((entry) => entry.orderItemId === item.id)
                        const reviewable =
                          review === undefined && view.reviewableItemIds.includes(item.id)
                        return (
                          <li
                            key={item.id}
                            data-testid="order-item"
                            data-item-id={item.id}
                            className="flex flex-wrap items-start gap-4 p-4 sm:p-5"
                          >
                            <ProductImage
                              title={item.productTitle}
                              className="size-16 shrink-0 rounded-lg"
                            />
                            <div className="min-w-0 flex-1 basis-44">
                              <p className="text-sm font-medium text-foreground">
                                {item.productTitle}
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {item.skuName} ·{" "}
                                <span className="tabular-nums">
                                  {formatCents(item.unitPriceCents, order.currency)}
                                </span>{" "}
                                × {item.qty}
                              </p>
                              {review !== undefined ? (
                                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <Badge variant="success">已评价</Badge>
                                  <Rating average={review.rating} />
                                  <span className="min-w-0 text-xs leading-relaxed text-muted-foreground">
                                    {review.content}
                                  </span>
                                </div>
                              ) : reviewable ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  data-testid="order-review-button"
                                  className="mt-2 h-7"
                                  disabled={actionPending}
                                  onClick={() => openReviewDialog(item)}
                                >
                                  <Star className="size-3.5" strokeWidth={1.8} />
                                  评价
                                </Button>
                              ) : null}
                            </div>
                            <div className="ml-auto text-right">
                              <p className="text-sm font-semibold tabular-nums text-foreground">
                                {formatCents(item.unitPriceCents * item.qty, order.currency)}
                              </p>
                              <p className="text-[11px] text-muted-foreground">小计</p>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex-row items-center justify-between gap-2">
                  <CardTitle className="text-base">退款申请记录</CardTitle>
                  <CardDescription>共 {view.refundRequests.length} 条申请</CardDescription>
                </CardHeader>
                <CardContent className="pt-2">
                  {view.refundRequests.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                      暂无退款申请记录
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-3">
                      {view.refundRequests.map((request) => (
                        <li
                          key={request.id}
                          data-testid="refund-request-item"
                          className="rounded-lg border border-border bg-muted/20 p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={refundRequestStatusTone[request.status]}>
                                {refundRequestStatusLabels[request.status]}
                              </Badge>
                              <span className="text-sm font-semibold tabular-nums text-foreground">
                                {formatCents(request.amountCents, order.currency)}
                              </span>
                            </div>
                            <span className="text-xs tabular-nums text-muted-foreground">
                              {formatTime(request.createdAtMs)}
                            </span>
                          </div>
                          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                            退款原因：<span className="text-foreground">{request.reason}</span>
                          </p>
                          {request.decisionNote === null ? null : (
                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                              审核备注：<span className="text-foreground">{request.decisionNote}</span>
                            </p>
                          )}
                          {request.decidedAtMs === null ? null : (
                            <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                              审核时间：{formatTime(request.decidedAtMs)}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex-row items-center justify-between gap-2">
                  <CardTitle className="text-base">退款记录</CardTitle>
                  <CardDescription>共 {view.refunds.length} 条记录</CardDescription>
                </CardHeader>
                <CardContent className="pt-2">
                  {view.refunds.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                      暂无退款记录
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-3">
                      {view.refunds.map((refund) => (
                        <li
                          key={refund.id}
                          data-testid="refund-item"
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 p-3.5"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={refundStatusTone[refund.status]}>
                              {refundStatusLabels[refund.status]}
                            </Badge>
                            <span className="text-sm font-semibold tabular-nums text-foreground">
                              {formatCents(refund.amountCents, order.currency)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {refundReasonLabels[refund.reason]}
                            </span>
                          </div>
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {formatTime(refund.createdAtMs)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="flex flex-col gap-5">
              <Card>
                <CardHeader className="border-b border-border bg-muted/30 pb-4">
                  <CardTitle className="text-base">金额明细</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2.5 pt-4 text-sm">
                  <SummaryRow
                    label="商品金额"
                    value={formatCents(order.subtotalCents, order.currency)}
                  />
                  <SummaryRow
                    label="优惠金额"
                    value={
                      order.discountCents > 0
                        ? `-${formatCents(order.discountCents, order.currency)}`
                        : formatCents(0, order.currency)
                    }
                    tone={order.discountCents > 0 ? "discount" : undefined}
                  />
                  {order.couponCode === null ? null : (
                    <SummaryRow label="优惠券" value={order.couponCode} />
                  )}
                  <div className="my-1 border-t border-border" />
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium text-foreground">应付金额</span>
                    <Price cents={order.payableCents} currency={order.currency} size="lg" />
                  </div>
                  <SummaryRow
                    label="实付金额"
                    value={formatCents(order.paidCents, order.currency)}
                  />
                  <SummaryRow
                    label="已退款金额"
                    value={formatCents(order.refundedCents, order.currency)}
                  />
                </CardContent>
              </Card>

              <InfoCard
                icon={<MapPin className="size-4 text-[#0E9F9B]" strokeWidth={1.8} />}
                title="收货地址"
              >
                {order.shippingAddress === null ? (
                  <p className="text-xs text-muted-foreground">暂无收货地址</p>
                ) : (
                  <p className="text-sm leading-relaxed text-foreground">
                    {formatAddress(order.shippingAddress)}
                  </p>
                )}
              </InfoCard>

              <InfoCard
                icon={<Wallet className="size-4 text-[#0E9F9B]" strokeWidth={1.8} />}
                title="支付信息"
              >
                {view.payment === null ? (
                  <p className="text-xs text-muted-foreground">暂无支付信息</p>
                ) : (
                  <dl className="flex flex-col gap-2 text-sm">
                    <SummaryRow
                      label="支付状态"
                      value={paymentStatusLabel(view.payment.status)}
                    />
                    <SummaryRow label="支付渠道" value={view.payment.provider} />
                    <SummaryRow
                      label="支付金额"
                      value={formatCents(view.payment.amountCents, order.currency)}
                    />
                  </dl>
                )}
              </InfoCard>

              <InfoCard
                icon={<Truck className="size-4 text-[#0E9F9B]" strokeWidth={1.8} />}
                title="物流信息"
              >
                {view.shipment === null ? (
                  <p className="text-xs text-muted-foreground">待发货</p>
                ) : (
                  <dl className="flex flex-col gap-2 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">物流状态</dt>
                      <dd>
                        <Badge variant={shipmentStatusTone[view.shipment.status]}>
                          {shipmentStatusLabels[view.shipment.status]}
                        </Badge>
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">物流公司</dt>
                      <dd
                        data-testid="order-shipment-carrier"
                        className="text-right text-foreground"
                      >
                        {view.shipment.carrier ?? "待分配"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">物流单号</dt>
                      <dd
                        data-testid="order-shipment-tracking"
                        className="break-all text-right font-mono text-xs text-foreground"
                      >
                        {view.shipment.trackingNo ?? "待揽收"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">更新时间</dt>
                      <dd className="tabular-nums text-foreground">
                        {formatTime(view.shipment.updatedAtMs)}
                      </dd>
                    </div>
                  </dl>
                )}
              </InfoCard>
            </div>
          </div>
        </>
      )}

      <Dialog
        open={refundOpen}
        onOpenChange={(open) => {
          if (!open) closeRefundDialog()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>申请退款</DialogTitle>
            <DialogDescription>
              订单 {order?.orderNo ?? ""}，当前可退金额{" "}
              {formatCents(
                order === undefined ? 0 : Math.max(order.paidCents - order.refundedCents, 0),
                order?.currency
              )}
              。提交后由商户审核，审核通过后按原支付渠道退回。
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleRefundSubmit}>
            <Field
              label="退款金额（元）"
              htmlFor="refund-amount"
              hint="最多两位小数，不能超过当前可退金额"
            >
              <Input
                id="refund-amount"
                data-testid="refund-amount-input"
                inputMode="decimal"
                placeholder="0.00"
                value={refundAmount}
                onChange={(event) => {
                  setRefundAmount(event.target.value)
                  setRefundError(undefined)
                  if (refundMutation.isError) refundMutation.reset()
                }}
              />
            </Field>
            <Field label="退款原因" htmlFor="refund-reason">
              <Textarea
                id="refund-reason"
                data-testid="refund-reason-input"
                placeholder="请说明申请退款的原因，例如商品破损、未收到货等"
                value={refundReason}
                onChange={(event) => {
                  setRefundReason(event.target.value)
                  setRefundError(undefined)
                  if (refundMutation.isError) refundMutation.reset()
                }}
              />
            </Field>
            {refundErrorText === undefined ? null : (
              <Alert tone="error" data-testid="refund-dialog-error">
                {refundErrorText}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeRefundDialog}
                disabled={refundMutation.isPending}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="refund-request-submit"
                disabled={refundMutation.isPending}
              >
                {refundMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.8} />
                    提交中…
                  </>
                ) : (
                  "提交申请"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={reviewItem !== undefined}
        onOpenChange={(open) => {
          if (!open) closeReviewDialog()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>评价商品</DialogTitle>
            <DialogDescription>
              {reviewItem === undefined
                ? ""
                : `${reviewItem.productTitle} · ${reviewItem.skuName}`}
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleReviewSubmit}>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium leading-none">商品评分</span>
              <RatingInput
                value={reviewRating}
                onChange={(value) => {
                  setReviewRating(value)
                  setReviewError(undefined)
                  if (reviewMutation.isError) reviewMutation.reset()
                }}
                disabled={reviewMutation.isPending}
              />
            </div>
            <Field label="评价内容" htmlFor="review-content">
              <Textarea
                id="review-content"
                data-testid="review-content-input"
                placeholder="分享你的使用感受，帮助其他买家了解这件商品"
                value={reviewContent}
                onChange={(event) => {
                  setReviewContent(event.target.value)
                  setReviewError(undefined)
                  if (reviewMutation.isError) reviewMutation.reset()
                }}
              />
            </Field>
            {reviewErrorText === undefined ? null : (
              <Alert tone="error" data-testid="review-dialog-error">
                {reviewErrorText}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeReviewDialog}
                disabled={reviewMutation.isPending}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="review-submit-button"
                disabled={reviewMutation.isPending}
              >
                {reviewMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.8} />
                    提交中…
                  </>
                ) : (
                  "提交评价"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
