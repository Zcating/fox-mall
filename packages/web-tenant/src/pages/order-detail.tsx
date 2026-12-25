import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowLeft, Check, Loader2, Printer, Truck, X } from "lucide-react"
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
  bytesToCents,
  cn,
  expectData,
  formatCents,
  makeIdempotencyKey,
  messageOfError,
  useToast,
  type Order,
  type Warehouse
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { localizeTenantError } from "@/lib/error-text"
import {
  orderStatusLabels,
  orderStatusTone,
  refundReasonLabels,
  refundStatusLabels,
  refundStatusTone,
  type RefundReason
} from "@/lib/labels"
import { formatLocalDateTime, maskPhone } from "@/lib/merchant-format"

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

const canShipStatus = (status: Order["status"]): boolean =>
  status === "paid" || status === "fulfilling"

const canCancelStatus = (status: Order["status"]): boolean =>
  status === "created" || status === "pending_payment"

const SHIP_CARRIERS = ["顺丰速运", "京东物流", "同城配送（自送）"] as const

type ShipCarrier = (typeof SHIP_CARRIERS)[number]

type StepState = "done" | "active" | "todo" | "failed"

const ORDER_STEPS = ["下单", "付款", "发货", "完成", "收款核销"] as const

const formatMs = (value: number | string | null | undefined): string => {
  const ms = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN
  return Number.isFinite(ms) ? formatLocalDateTime(ms) : "—"
}

const shipErrorText = (error: unknown): string => {
  const raw = messageOfError(error)
  if (raw.includes("shipment_not_created")) return "该订单尚未生成发货单，暂时无法发货。"
  if (raw.includes("illegal transition")) return "当前订单状态不支持发货，请刷新后重试。"
  return localizeTenantError(error)
}

const refundBaseStates = (base: Order["status"]): ReadonlyArray<StepState> => {
  switch (base) {
    case "created":
    case "pending_payment":
      return ["done", "active", "todo", "todo", "todo"]
    case "paid":
    case "fulfilling":
      return ["done", "done", "active", "todo", "todo"]
    case "shipped":
      return ["done", "done", "done", "active", "todo"]
    case "completed":
      return ["done", "done", "done", "done", "active"]
    case "cancelled":
      return ["done", "failed", "todo", "todo", "todo"]
    default:
      return ["done", "done", "done", "done", "active"]
  }
}

const stepStatesFor = (
  status: Order["status"],
  preRefundStatus: Order["status"] | null
): ReadonlyArray<StepState> => {
  switch (status) {
    case "created":
    case "pending_payment":
      return ["done", "active", "todo", "todo", "todo"]
    case "paid":
    case "fulfilling":
      return ["done", "done", "active", "todo", "todo"]
    case "shipped":
      return ["done", "done", "done", "active", "todo"]
    case "completed":
      return ["done", "done", "done", "done", "active"]
    case "cancelled":
      return ["done", "failed", "todo", "todo", "todo"]
    case "refunding":
      return refundBaseStates(preRefundStatus ?? "paid")
    case "refunded":
      return ["done", "done", "done", "done", "failed"]
  }
}

const stepHintFor = (status: Order["status"]): string => {
  switch (status) {
    case "created":
      return "订单已创建，等待买家发起支付。"
    case "pending_payment":
      return "等待买家完成支付，支付成功后进入待发货。"
    case "paid":
    case "fulfilling":
      return "买家已付款，填写物流信息发货后进入已发货。"
    case "shipped":
      return "已发货，等待买家确认收货。"
    case "completed":
      return "订单已完成，等待财务按账期对账核销收款。"
    case "cancelled":
      return "订单已取消，未进入后续履约环节。"
    case "refunding":
      return "退款处理中，退款完成后将回写订单与库存。"
    case "refunded":
      return "订单已退款，收款核销已冲销。"
  }
}

const OrderSteps = ({ states }: { readonly states: ReadonlyArray<StepState> }) => (
  <ol className="flex items-start" data-testid="order-detail-step-list">
    {ORDER_STEPS.map((label, index) => {
      const state = states[index] ?? "todo"
      const nextState = states[index + 1]
      const hasNext = index < ORDER_STEPS.length - 1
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

const SummaryItem = ({ label, value, testId }: { readonly label: string; readonly value: string; readonly testId?: string }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd data-testid={testId} className="break-words text-sm font-medium tabular-nums text-foreground">{value}</dd>
  </div>
)

export const OrderDetailPage = ({ orderId }: { readonly orderId: string }) => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [refundReason, setRefundReason] = useState<RefundReason>("full")
  const [refundAmount, setRefundAmount] = useState("")
  const [refundFormError, setRefundFormError] = useState<string | undefined>(undefined)
  const [refundKey, setRefundKey] = useState(() => makeIdempotencyKey("refund"))

  const [shipOpen, setShipOpen] = useState(false)
  const [deliverCarrier, setDeliverCarrier] = useState<ShipCarrier>("顺丰速运")
  const [deliverTrackingNo, setDeliverTrackingNo] = useState("")
  const [deliverWarehouseId, setDeliverWarehouseId] = useState("")
  const [deliverFormError, setDeliverFormError] = useState<string | undefined>(undefined)

  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelError, setCancelError] = useState<string | undefined>(undefined)

  const orderQuery = useQuery({
    queryKey: ["merchant", "order", orderId],
    queryFn: async () =>
      expectData(await api.GET("/merchant/orders/{id}", { params: { path: { id: orderId } } }))
  })

  const warehousesQuery = useQuery({
    queryKey: ["merchant", "warehouses"],
    queryFn: async () => expectData(await api.GET("/merchant/warehouses")).warehouses
  })

  const invalidateOrderData = () => {
    void queryClient.invalidateQueries({ queryKey: ["merchant", "order", orderId] })
    void queryClient.invalidateQueries({ queryKey: ["merchant", "orders"] })
    void queryClient.invalidateQueries({ queryKey: ["merchant", "dashboard"] })
    void queryClient.invalidateQueries({ queryKey: ["merchant", "inventory"] })
  }

  const deliverMutation = useMutation({
    mutationFn: async (input: { orderId: string; carrier: string; trackingNo: string }) =>
      expectData(
        await api.POST("/merchant/orders/{id}/deliver", {
          params: { path: { id: input.orderId } },
          body: { carrier: input.carrier, trackingNo: input.trackingNo }
        })
      ),
    onSuccess: () => {
      invalidateOrderData()
    }
  })

  const cancelMutation = useMutation({
    mutationFn: async () =>
      expectData(
        await api.POST("/merchant/orders/{id}/cancel", { params: { path: { id: orderId } } })
      ),
    onSuccess: () => {
      invalidateOrderData()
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
      invalidateOrderData()
      setRefundKey(makeIdempotencyKey("refund"))
      setRefundAmount("")
      setRefundFormError(undefined)
      const message = `退款已提交：${refundReasonLabels[result.refund.reason]} ${formatCents(result.refund.amountCents, result.order.currency)}。`
      setNotice(message)
      toast({ title: "退款已提交", description: message, tone: "success" })
    }
  })

  const view = orderQuery.data
  const order = view?.order
  const warehouses: ReadonlyArray<Warehouse> = warehousesQuery.data ?? []

  const canShip = order !== undefined && canShipStatus(order.status)
  const canCancel = order !== undefined && canCancelStatus(order.status)
  const canRefund = order !== undefined && canRefundStatus(order.status)

  const deliverWarehouseValue =
    deliverWarehouseId !== "" && warehouses.some((warehouse) => warehouse.id === deliverWarehouseId)
      ? deliverWarehouseId
      : (warehouses[0]?.id ?? "")

  const warehouseHint = warehousesQuery.isPending
    ? "正在加载仓库…"
    : warehousesQuery.isError
      ? "仓库加载失败，本次发货无需选择仓库，可直接填写运单号发货。"
      : warehouses.length === 0
        ? "暂无可用仓库，可先在「商品管理 › 库存与流水」中新建仓库"
        : "发货后将自动扣减成品仓库存，并同步物流状态到 C 端商城"

  const deliverErrorText =
    deliverFormError ??
    (deliverMutation.isError ? shipErrorText(deliverMutation.error) : undefined)
  const cancelErrorText =
    cancelError ?? (cancelMutation.isError ? localizeTenantError(cancelMutation.error) : undefined)

  const openShip = () => {
    setDeliverCarrier("顺丰速运")
    setDeliverTrackingNo("")
    setDeliverWarehouseId(warehouses[0]?.id ?? "")
    setDeliverFormError(undefined)
    deliverMutation.reset()
    setShipOpen(true)
  }

  const closeShip = () => {
    if (deliverMutation.isPending) return
    setShipOpen(false)
    setDeliverFormError(undefined)
    deliverMutation.reset()
  }

  const handleCarrierChange = (value: string) => {
    const matched = SHIP_CARRIERS.find((carrier) => carrier === value)
    if (matched !== undefined) setDeliverCarrier(matched)
  }

  const handleDeliver = () => {
    if (order === undefined || deliverMutation.isPending) return
    const trackingNo = deliverTrackingNo.trim()
    setDeliverFormError(undefined)
    if (trackingNo.length === 0) {
      setDeliverFormError("请填写运单号。")
      return
    }
    const carrier = deliverCarrier
    const orderNo = order.orderNo
    deliverMutation.mutate(
      { orderId: order.id, carrier, trackingNo },
      {
        onSuccess: () => {
          setShipOpen(false)
          setDeliverTrackingNo("")
          setDeliverFormError(undefined)
          const message = `订单 ${orderNo} 已通过${carrier}发货，运单号 ${trackingNo}。`
          setNotice(message)
          toast({
            title: "发货成功，库存已扣减，C 端已同步物流",
            description: message,
            tone: "success"
          })
        },
        onError: (error) => {
          const message = shipErrorText(error)
          setDeliverFormError(message)
          toast({ title: "发货失败", description: message, tone: "error" })
        }
      }
    )
  }

  const openCancel = () => {
    setCancelError(undefined)
    cancelMutation.reset()
    setCancelOpen(true)
  }

  const closeCancel = () => {
    if (cancelMutation.isPending) return
    setCancelOpen(false)
    setCancelError(undefined)
    cancelMutation.reset()
  }

  const handleCancelOrder = () => {
    if (order === undefined || cancelMutation.isPending) return
    setCancelError(undefined)
    const orderNo = order.orderNo
    cancelMutation.mutate(undefined, {
      onSuccess: () => {
        setCancelOpen(false)
        const message = `订单 ${orderNo} 已取消。`
        setNotice(message)
        toast({ title: "订单已取消", description: message, tone: "success" })
      },
      onError: (error) => {
        const message = localizeTenantError(error)
        setCancelError(message)
        toast({ title: "取消订单失败", description: message, tone: "error" })
      }
    })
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
    refundFormError ?? (refundMutation.isError ? localizeTenantError(refundMutation.error) : undefined)

  const address = order?.shippingAddress
  const addressLine =
    address === undefined || address === null
      ? "—"
      : [address.province, address.city, address.district, address.detail]
          .filter((part) => part.trim() !== "")
          .join(" ") || "—"

  return (
    <div data-testid="page-order-detail" className="flex flex-col gap-5">
      <div data-testid="order-detail-page" className="flex flex-col gap-5">
        <PageHeader
          title="订单详情"
          description={order === undefined ? `订单 ${orderId}` : `订单号 ${order.orderNo}`}
          actions={
            <>
              <Button asChild variant="outline" data-testid="order-detail-back">
                <Link to="/orders">
                  <ArrowLeft className="size-4" strokeWidth={1.7} />
                  返回订单中心
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                data-testid="print-page"
                onClick={() => window.print()}
              >
                <Printer className="size-4" strokeWidth={1.7} />
                打印
              </Button>
              {canCancel ? (
                <Button
                  type="button"
                  variant="outline"
                  data-testid="order-cancel-button"
                  onClick={openCancel}
                >
                  取消订单
                </Button>
              ) : null}
              {canShip ? (
                <Button
                  type="button"
                  data-testid="order-deliver-button"
                  onClick={openShip}
                >
                  <Truck className="size-4" strokeWidth={1.7} />
                  发货
                </Button>
              ) : null}
            </>
          }
        />

        <p data-testid="order-detail-notice" role="status" className="sr-only">
          {notice ?? ""}
        </p>

        {orderQuery.isPending ? (
          <LoadingState label="正在加载订单详情…" />
        ) : orderQuery.isError ? (
          <ErrorState
            message={localizeTenantError(orderQuery.error)}
            onRetry={() => void orderQuery.refetch()}
          />
        ) : order === undefined || view === undefined ? (
          <EmptyState title="未找到订单" description="订单可能不存在或无权访问。" />
        ) : (
          <>
            <Card data-testid="order-detail-steps">
              <CardContent className="flex flex-col gap-3 px-5 py-5">
                <OrderSteps states={stepStatesFor(order.status, order.preRefundStatus)} />
                <p className="text-center text-xs text-muted-foreground sm:text-left">
                  {stepHintFor(order.status)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">订单信息</CardTitle>
                  <Badge
                    variant={orderStatusTone[order.status]}
                    data-testid="order-detail-status"
                    data-status={order.status}
                  >
                    {orderStatusLabels[order.status]}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 pt-3">
                <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                  <SummaryItem label="订单号" value={order.orderNo} />
                  <SummaryItem
                    label="商品金额"
                    value={formatCents(order.subtotalCents, order.currency)}
                  />
                  <SummaryItem
                    label="优惠金额"
                    value={formatCents(order.discountCents, order.currency)}
                  />
                  <SummaryItem
                    label="应付金额"
                    value={formatCents(order.payableCents, order.currency)}
                  />
                  <SummaryItem
                    label="实付金额"
                    value={formatCents(order.paidCents, order.currency)}
                  />
                  <SummaryItem
                    label="平台佣金"
                    value={formatCents(order.commissionCents, order.currency)}
                  />
                  <SummaryItem
                    label="已退款金额"
                    value={formatCents(order.refundedCents, order.currency)}
                  />
                  <SummaryItem label="优惠券" value={order.couponCode ?? "未使用"} />
                  <SummaryItem label="下单时间" value={formatMs(order.createdAtMs)} />
                  <SummaryItem
                    label="支付时间"
                    value={order.paidAtMs === null ? "—" : formatMs(order.paidAtMs)}
                  />
                </dl>
                {order.cancelReason === null ? null : (
                  <Alert tone="warning">取消原因：{order.cancelReason}</Alert>
                )}
              </CardContent>
            </Card>

            <div className="grid gap-4 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle className="text-base">收货信息</CardTitle>
                </CardHeader>
                <CardContent className="pt-3">
                  {address === undefined || address === null ? (
                    <p className="text-sm text-muted-foreground">暂无收货信息。</p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <p className="text-sm font-medium text-foreground">
                        <span data-testid="order-detail-recipient">
                          {address.recipientName.trim() === "" ? "—" : address.recipientName}
                        </span>
                        <span className="ml-2 font-normal text-muted-foreground tabular-nums">
                          {address.phone.trim() === "" ? "—" : maskPhone(address.phone)}
                        </span>
                      </p>
                      <p
                        className="text-sm leading-relaxed text-muted-foreground"
                        data-testid="order-detail-address"
                      >
                        {addressLine}
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">买家备注</CardTitle>
                </CardHeader>
                <CardContent className="pt-3">
                  <p
                    className="text-sm leading-relaxed text-muted-foreground"
                    data-testid="order-detail-buyer-note"
                  >
                    —
                  </p>
                </CardContent>
              </Card>
            </div>

            <Card className="overflow-hidden">
              <CardHeader>
                <CardTitle className="text-base">商品明细</CardTitle>
                <CardDescription>共 {view.items.length} 个明细</CardDescription>
              </CardHeader>
              <CardContent className="px-0 pt-2 pb-0">
                {view.items.length === 0 ? (
                  <EmptyState className="mx-5 mb-5" title="暂无商品明细" />
                ) : (
                  <Table className="min-w-[640px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead>商品</TableHead>
                        <TableHead>SKU</TableHead>
                        <TableHead className="text-right">数量</TableHead>
                        <TableHead className="text-right">单价</TableHead>
                        <TableHead className="text-right">金额</TableHead>
                        <TableHead>库存回补</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {view.items.map((item) => (
                        <TableRow key={item.id} data-testid="order-detail-item-row">
                          <TableCell className="font-medium text-foreground">
                            {item.productTitle.trim() === "" ? "—" : item.productTitle}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {item.skuName.trim() === "" ? "—" : item.skuName}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{item.qty}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatCents(item.unitPriceCents, order.currency)}
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">
                            {formatCents(item.unitPriceCents * item.qty, order.currency)}
                          </TableCell>
                          <TableCell>
                            <Badge variant={item.restocked ? "success" : "secondary"}>
                              {item.restocked ? "已回补" : "未回补"}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">收款核销</CardTitle>
              </CardHeader>
              <CardContent className="pt-3">
                <p
                  className="text-sm leading-relaxed text-muted-foreground"
                  data-testid="order-detail-writeoff"
                >
                  发货完成后由财务按账期对账核销；订单收款状态与结算对账、应收台账同源，已收款订单不再计入待收。
                </p>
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
                      <SummaryItem
                        label="支付状态"
                        value={paymentStatusLabel(view.payment.status)}
                      />
                      <SummaryItem
                        label="支付金额"
                        value={formatCents(view.payment.amountCents, order.currency)}
                      />
                    </dl>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">物流信息</CardTitle>
                </CardHeader>
                <CardContent className="pt-3">
                  {view.shipment === null ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-sm text-muted-foreground">暂无发货信息。</p>
                      {canShip ? (
                        <p className="text-xs text-muted-foreground">
                          点击右上角「发货」填写物流公司与运单号，发货后自动扣减库存并同步物流状态。
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                      <SummaryItem label="发货单号" value={view.shipment.id} />
                      <SummaryItem
                        label="物流状态"
                        value={shipmentStatusLabel(view.shipment.status)}
                      />
                      <SummaryItem label="物流公司" value={view.shipment.carrier ?? "—"} testId="order-shipment-carrier" />
                      <SummaryItem label="运单号" value={view.shipment.trackingNo ?? "—"} testId="order-shipment-tracking" />
                      <SummaryItem label="创建时间" value={formatMs(view.shipment.createdAtMs)} />
                      <SummaryItem label="更新时间" value={formatMs(view.shipment.updatedAtMs)} />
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
                            {formatCents(refund.amountCents, order.currency)}
                          </TableCell>
                          <TableCell>
                            <Badge variant={refundStatusTone[refund.status]}>
                              {refundStatusLabels[refund.status]}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-muted-foreground tabular-nums">
                            {formatMs(refund.createdAtMs)}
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
                  <CardDescription>
                    支持全额退款、部分退款与超时退款；部分退款需填写退款金额。
                  </CardDescription>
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
                        <Field
                          label="退款金额（元）"
                          htmlFor="refund-amount"
                          hint="最多两位小数，金额需大于 0"
                        >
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
                    {refundErrorText === undefined ? null : (
                      <Alert tone="error">{refundErrorText}</Alert>
                    )}
                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        data-testid="refund-submit-button"
                        disabled={refundMutation.isPending}
                      >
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

      <Dialog
        open={shipOpen}
        onOpenChange={(open) => {
          if (!open) closeShip()
        }}
      >
        <DialogContent
          data-testid="order-deliver-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle>发货{order === undefined ? "" : ` · ${order.orderNo}`}</DialogTitle>
            <DialogDescription>
              填写物流公司、运单号与发货仓库，发货后将自动扣减成品仓库存，并同步物流状态到 C 端商城。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="物流公司" htmlFor="order-deliver-carrier">
              <Select
                id="order-deliver-carrier"
                data-testid="order-deliver-carrier-input"
                value={deliverCarrier}
                disabled={deliverMutation.isPending}
                onChange={(event) => handleCarrierChange(event.target.value)}
              >
                {SHIP_CARRIERS.map((carrier) => (
                  <option key={carrier} value={carrier}>
                    {carrier}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="发货仓库" htmlFor="order-deliver-warehouse" hint={warehouseHint}>
              <Select
                id="order-deliver-warehouse"
                data-testid="order-deliver-warehouse-select"
                value={deliverWarehouseValue}
                disabled={deliverMutation.isPending || warehouses.length === 0}
                onChange={(event) => setDeliverWarehouseId(event.target.value)}
              >
                {warehouses.length === 0 ? (
                  <option value="">{warehousesQuery.isPending ? "正在加载仓库…" : "暂无仓库"}</option>
                ) : (
                  warehouses.map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}
                    </option>
                  ))
                )}
              </Select>
            </Field>
          </div>
          <Field
            label="运单号"
            htmlFor="order-deliver-tracking-no"
            hint={order === undefined ? undefined : `订单 ${order.orderNo} · 应付 ${formatCents(order.payableCents, order.currency)}`}
          >
            <Input
              id="order-deliver-tracking-no"
              data-testid="order-deliver-tracking-input"
              placeholder="请输入运单号"
              autoComplete="off"
              value={deliverTrackingNo}
              disabled={deliverMutation.isPending}
              onChange={(event) => {
                setDeliverTrackingNo(event.target.value)
                if (deliverFormError !== undefined) setDeliverFormError(undefined)
                if (deliverMutation.isError) deliverMutation.reset()
              }}
            />
          </Field>
          {deliverErrorText === undefined ? null : (
            <Alert tone="error" data-testid="order-deliver-error">
              {deliverErrorText}
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              data-testid="order-deliver-cancel"
              disabled={deliverMutation.isPending}
              onClick={closeShip}
            >
              取消
            </Button>
            <Button
              type="button"
              data-testid="order-deliver-confirm"
              disabled={deliverMutation.isPending}
              onClick={handleDeliver}
            >
              {deliverMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                  发货中…
                </>
              ) : (
                "确认发货"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={cancelOpen}
        onOpenChange={(open) => {
          if (!open) closeCancel()
        }}
      >
        <DialogContent data-testid="order-cancel-dialog" className="max-w-md">
          <DialogHeader>
            <DialogTitle>取消订单</DialogTitle>
            <DialogDescription>
              {order === undefined
                ? "取消后订单将关闭，不会进入付款与履约流程。"
                : `确认取消订单 ${order.orderNo}？取消后订单将关闭，不会进入付款与履约流程。`}
            </DialogDescription>
          </DialogHeader>
          {cancelErrorText === undefined ? null : (
            <Alert tone="error" data-testid="order-cancel-error">
              {cancelErrorText}
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              data-testid="order-cancel-dismiss"
              disabled={cancelMutation.isPending}
              onClick={closeCancel}
            >
              再想想
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="order-cancel-confirm"
              disabled={cancelMutation.isPending}
              onClick={handleCancelOrder}
            >
              {cancelMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                  取消中…
                </>
              ) : (
                "确认取消"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
